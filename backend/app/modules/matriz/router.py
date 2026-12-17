"""Matriz de aprobación (lectura) y preparación para operar.

La matriz es una tabla (regla_paso): Tipo + Subtipo -> niveles -> pasos de
cumplimiento. Aquí se lee, junto con cuántas personas cubren cada rol, para
saber qué casos pueden operar ya. Su edición llega con el motor (Fase 3).
"""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from psycopg import Connection

from app.auth import AdminUser, CurrentUser, SessionUser
from app.core import auditoria
from app.core.db import fetch_all, get_conn
from app.modules.catalogos.schema import ActivoIn
from app.modules.catalogos.service import marca_alcance

router = APIRouter(prefix="/api/matriz", tags=["matriz"])
Conn = Annotated[Connection, Depends(get_conn, scope="function")]


def _titulares_por_rol(conn: Connection, marca: int | None) -> dict[int, dict]:
    rows = fetch_all(
        conn,
        """
        SELECT r.id, r.clave, r.nombre,
               count(u.id) AS titulares,
               count(u.id) FILTER (WHERE ur.suplente_id IS NULL) AS sin_suplente
          FROM rol r
          LEFT JOIN usuario_rol ur ON ur.rol_id = r.id
          LEFT JOIN usuario u ON u.id = ur.usuario_id AND u.activo
                             AND (%(marca)s::smallint IS NULL OR u.marca_id = %(marca)s OR u.es_superadmin)
         GROUP BY r.id
        """,
        {"marca": marca},
    )
    return {r["id"]: r for r in rows}


def _matriz(conn: Connection, user: SessionUser) -> list[dict]:
    roles = _titulares_por_rol(conn, marca_alcance(user))
    casos = fetch_all(
        conn,
        """
        SELECT c.id, c.clave, c.subtipo, c.activo, c.pide_departamento, c.requiere_vin,
               c.permite_costo_cero, c.calcula_total, c.hist_solicitudes, c.hist_monto,
               t.clave AS tipo_clave, t.nombre AS tipo,
               COALESCE((SELECT json_agg(cc.campo ORDER BY cc.orden) FROM caso_campo cc
                          WHERE cc.caso_id = c.id AND cc.obligatorio), '[]'::json) AS campos,
               COALESCE((SELECT json_agg(json_build_object(
                                  'orden', rp.orden, 'tipo', rp.tipo, 'nombre', rp.nombre, 'rol_id', rp.rol_id,
                                  'usa_limite_monto', rp.usa_limite_monto, 'requiere_todos', rp.requiere_todos)
                                ORDER BY rp.orden)
                           FROM regla_paso rp WHERE rp.caso_id = c.id AND rp.activo), '[]'::json) AS pasos
          FROM caso_solicitud c
          JOIN tipo_solicitud t ON t.id = c.tipo_id
         ORDER BY t.id, c.activo DESC, c.subtipo NULLS FIRST
        """,
    )
    for caso in casos:
        faltan: list[str] = []
        for paso in caso["pasos"]:
            rol = roles[paso.pop("rol_id")]
            paso["rol"] = rol["clave"]
            paso["rol_nombre"] = rol["nombre"]
            paso["titulares"] = rol["titulares"]
            necesarios = 2 if paso["requiere_todos"] else 1
            paso["cubierto"] = rol["titulares"] >= necesarios
            if not paso["cubierto"] and rol["nombre"] not in faltan:
                faltan.append(rol["nombre"])
        caso["faltan"] = faltan
        caso["listo"] = caso["activo"] and not faltan
    return casos


@router.get("")
def matriz(conn: Conn, user: CurrentUser):
    return _matriz(conn, user)


@router.put("/casos/{caso_id}/activo")
def cambiar_activo_caso(caso_id: int, body: ActivoIn, conn: Conn, user: AdminUser):
    cur = conn.execute("UPDATE caso_solicitud SET activo = %s WHERE id = %s", (body.activo, caso_id))
    if cur.rowcount == 0:
        raise HTTPException(404, "Ese caso no existe.")
    auditoria.registrar(conn, user.id, "caso_solicitud", caso_id, "activar" if body.activo else "desactivar")
    return {"id": caso_id, "activo": body.activo}


@router.get("/preparacion")
def preparacion(conn: Conn, user: CurrentUser):
    """¿Qué falta para empezar a capturar solicitudes?"""
    marca = marca_alcance(user)
    casos = [c for c in _matriz(conn, user) if c["activo"]]
    roles = _titulares_por_rol(conn, marca)

    usados: dict[str, dict] = {}
    for caso in casos:
        for paso in caso["pasos"]:
            info = usados.setdefault(paso["rol"], {"casos": set(), "requiere_todos": False})
            info["casos"].add(caso["clave"])
            info["requiere_todos"] |= paso["requiere_todos"]

    hist = {c["clave"]: c["hist_solicitudes"] or 0 for c in casos}
    pendientes: list[dict] = []
    por_clave = {r["clave"]: r for r in roles.values()}
    for clave, info in usados.items():
        rol = por_clave[clave]
        necesarios = 2 if info["requiere_todos"] else 1
        if rol["titulares"] < necesarios:
            pendientes.append({
                "tipo": "rol_sin_titular", "rol": clave, "rol_nombre": rol["nombre"],
                "casos": len(info["casos"]), "titulares": rol["titulares"], "necesarios": necesarios,
                "solicitudes_hist": sum(hist[c] for c in info["casos"]),
            })
        elif rol["sin_suplente"]:
            pendientes.append({
                "tipo": "sin_suplente", "rol": clave, "rol_nombre": rol["nombre"],
                "casos": len(info["casos"]), "titulares": rol["titulares"], "sin_suplente": rol["sin_suplente"],
            })

    aviso = por_clave.get("AVISO_GMC")
    if aviso and aviso["titulares"] == 0:
        pendientes.append({"tipo": "avisos_sin_destinatarios", "rol": "AVISO_GMC", "rol_nombre": aviso["nombre"],
                           "casos": 2, "titulares": 0})

    parametros = fetch_all(conn, "SELECT clave, nombre, valor, unidad FROM parametro WHERE NOT confirmado ORDER BY clave")
    for p in parametros:
        pendientes.append({"tipo": "parametro", "clave": p["clave"], "nombre": p["nombre"],
                           "valor": p["valor"], "unidad": p["unidad"]})

    usuarios = fetch_all(
        conn,
        """
        SELECT u.id, u.nombre, NOT EXISTS (SELECT 1 FROM usuario_rol ur WHERE ur.usuario_id = u.id) AS sin_rol
          FROM usuario u
         WHERE u.activo AND (%(marca)s::smallint IS NULL OR u.marca_id = %(marca)s)
        """,
        {"marca": marca},
    )
    sin_rol = [u["nombre"] for u in usuarios if u["sin_rol"]]
    if sin_rol:
        pendientes.append({"tipo": "usuarios_sin_rol", "usuarios": sin_rol})

    orden = {"rol_sin_titular": 0, "avisos_sin_destinatarios": 1, "parametro": 2, "sin_suplente": 3, "usuarios_sin_rol": 4}
    pendientes.sort(key=lambda p: (orden[p["tipo"]], -p.get("casos", 0)))

    roles_usados = [por_clave[c] for c in usados]
    return {
        "usuarios_activos": len(usuarios),
        "casos_total": len(casos),
        "casos_listos": sum(1 for c in casos if c["listo"]),
        "solicitudes_hist_total": sum(hist.values()),
        "solicitudes_hist_listas": sum(hist[c["clave"]] for c in casos if c["listo"]),
        "roles_total": len(roles_usados),
        "roles_cubiertos": sum(1 for c, info in usados.items()
                               if por_clave[c]["titulares"] >= (2 if info["requiere_todos"] else 1)),
        "parametros_por_confirmar": len(parametros),
        "pendientes": pendientes,
    }
