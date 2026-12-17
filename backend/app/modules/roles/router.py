"""Roles, sus titulares y suplentes.

Un aprobador se resuelve por rol (y agencia) al enrutar, nunca por correo
fijo. Cada titular tiene un suplente para ausencias, que define Gerencia
General o el administrador.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from psycopg import Connection
from pydantic import BaseModel

from app.auth import CurrentUser, SuplentesUser
from app.core import auditoria
from app.core.db import fetch_all, fetch_one, get_conn
from app.modules.catalogos.service import marca_alcance

router = APIRouter(prefix="/api/roles", tags=["roles"])
Conn = Annotated[Connection, Depends(get_conn, scope="function")]

# "Qué hace", tomado de la tabla Actores y roles del documento de reglas
QUE_HACE = {
    "SOLICITANTE": "Crea solicitudes, adjunta archivos y ve el estado de las suyas.",
    "GG": "Aprueba casi todas las rutas y firma los certificados Mazda Care. Define los suplentes.",
    "DIRECCION": "Segundo nivel en órdenes internas, traslados, accesorios y descuentos.",
    "REFACCIONES": "Aprueba accesorios para venta y genera el pedido. Firman los dos titulares.",
    "ACC_INSTALADO": "Confirma que el accesorio quedó instalado.",
    "CAJA": "Recibe el cierre: cobro, cargo interno o descuento aplicado. Es siempre el último paso.",
    "SERVICIO_AN": "Primer nivel en órdenes internas de Servicio Autos Nuevos.",
    "POSTVENTA": "Primer nivel en órdenes internas de Servicios Postventa.",
    "AVISO_GMC": "Reciben el aviso cuando se aprueba una Garantía Extendida o un Mazda Care.",
    "ADMIN": "Mantiene catálogos, usuarios, roles y parámetros.",
}


@router.get("")
def listar(conn: Conn, user: CurrentUser):
    marca = marca_alcance(user)
    roles = fetch_all(
        conn,
        """
        SELECT r.id, r.clave, r.nombre,
               COALESCE((SELECT json_agg(json_build_object('caso', c.clave, 'paso', rp.nombre, 'tipo', rp.tipo)
                                         ORDER BY c.id, rp.orden)
                           FROM regla_paso rp JOIN caso_solicitud c ON c.id = rp.caso_id AND c.activo
                          WHERE rp.rol_id = r.id AND rp.activo), '[]'::json) AS pasos,
               COALESCE((SELECT json_agg(json_build_object(
                                  'usuario_id', u.id, 'nombre', u.nombre, 'correo', u.correo,
                                  'agencia_id', ur.agencia_id, 'agencia', a.nombre,
                                  'suplente_id', ur.suplente_id, 'suplente', s.nombre)
                                ORDER BY u.nombre)
                           FROM usuario_rol ur
                           JOIN usuario u ON u.id = ur.usuario_id AND u.activo
                           LEFT JOIN agencia a ON a.id = ur.agencia_id
                           LEFT JOIN usuario s ON s.id = ur.suplente_id
                          WHERE ur.rol_id = r.id
                            AND (%(marca)s::smallint IS NULL OR u.marca_id = %(marca)s OR u.es_superadmin)),
                        '[]'::json) AS titulares
          FROM rol r
         ORDER BY r.id
        """,
        {"marca": marca},
    )
    for r in roles:
        r["que_hace"] = QUE_HACE.get(r["clave"], "")
        r["casos"] = len({p["caso"] for p in r["pasos"]})
    return roles


@router.get("/candidatos")
def candidatos(conn: Conn, user: SuplentesUser):
    """Personas activas que pueden cubrir una ausencia (para elegir suplente)."""
    return fetch_all(
        conn,
        """
        SELECT id, nombre FROM usuario
         WHERE activo AND (%(marca)s::smallint IS NULL OR marca_id = %(marca)s)
         ORDER BY nombre
        """,
        {"marca": marca_alcance(user)},
    )


class SuplenteIn(BaseModel):
    suplente_id: int | None


@router.put("/{rol_id}/titulares/{usuario_id}/suplente")
def asignar_suplente(rol_id: int, usuario_id: int, body: SuplenteIn, conn: Conn, user: SuplentesUser):
    titular = fetch_one(
        conn,
        """
        SELECT ur.usuario_id, u.marca_id FROM usuario_rol ur JOIN usuario u ON u.id = ur.usuario_id
         WHERE ur.rol_id = %s AND ur.usuario_id = %s
        """,
        (rol_id, usuario_id),
    )
    if not titular or (not user.es_superadmin and titular["marca_id"] != user.marca_id):
        raise HTTPException(404, "Esa persona no tiene el rol.")
    if body.suplente_id is not None:
        if body.suplente_id == usuario_id:
            raise HTTPException(422, "El suplente debe ser otra persona.")
        sup = fetch_one(conn, "SELECT id, marca_id, activo FROM usuario WHERE id = %s", (body.suplente_id,))
        if not sup or not sup["activo"]:
            raise HTTPException(422, "El suplente debe ser un usuario activo.")
        if not user.es_superadmin and sup["marca_id"] != user.marca_id:
            raise HTTPException(422, "El suplente debe ser de la misma marca.")
    conn.execute(
        "UPDATE usuario_rol SET suplente_id = %s WHERE rol_id = %s AND usuario_id = %s",
        (body.suplente_id, rol_id, usuario_id),
    )
    auditoria.registrar(conn, user.id, "usuario_rol", f"{usuario_id}:{rol_id}", "asignar_suplente",
                        {"suplente_id": body.suplente_id})
    return {"ok": True}
