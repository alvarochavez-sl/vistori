"""Bandeja de aprobación (Fase 3): lo que le toca resolver a cada aprobador y la acción de resolver.

Las reglas del motor viven en la base (fn_resolver_paso, fn_responsables_paso, fn_revisar_vencidos);
aquí se decide qué se puede ver y se traducen los errores.
"""

from fastapi import HTTPException
from psycopg import Connection

from app.auth import SessionUser, firma_clave_valida
from app.modules.bandeja import repository as repo
from app.modules.bandeja.schema import ResolverIn
from app.modules.solicitudes import repository as solicitudes_repo
from app.modules.solicitudes import service as solicitudes


def _parametros(conn: Connection) -> dict:
    return {
        "dias_recordatorio": int(solicitudes_repo.parametro(conn, "dias_recordatorio") or 2),
        "dias_escalamiento": int(solicitudes_repo.parametro(conn, "dias_escalamiento") or 4),
    }


def listar(conn: Connection, user: SessionUser) -> dict:
    return {
        "pendientes": repo.pendientes(conn, user.id),
        "resueltas": repo.resueltas(conn, user.id),
        "parametros": _parametros(conn),
    }


def resumen(conn: Connection, user: SessionUser) -> dict:
    p = repo.pendientes(conn, user.id)
    params = _parametros(conn)
    return {
        "pendientes": len(p),
        "vencidas": sum(1 for x in p if x["dias_habiles"] >= params["dias_recordatorio"]),
    }


def resolver(conn: Connection, paso_id: int, body: ResolverIn, user: SessionUser) -> dict:
    paso = repo.paso(conn, paso_id)
    if not paso:
        raise HTTPException(404, "Paso no encontrado.")
    # Sólo quien puede ver la solicitud sabe que el paso existe
    solicitudes._visible(conn, paso["solicitud_id"], user)
    if body.accion in ("devolver", "rechazar") and not body.comentario:
        raise HTTPException(
            422,
            {"mensaje": "Escribe el motivo: quien capturó la solicitud lo verá.", "campos": {"comentario": "Falta el motivo."}},
        )
    # Firma: aprobar y marcar como hecho confirman identidad con la contraseña (simulación temporal)
    if body.accion in ("aprobar", "hecho") and not firma_clave_valida(body.clave):
        raise HTTPException(
            401,
            {"mensaje": "Contraseña de firma incorrecta.", "campos": {"clave": "Contraseña incorrecta."}},
        )
    conn.execute(
        "SELECT fn_resolver_paso(%s, %s, %s, %s, %s)", (paso_id, user.id, body.accion, body.comentario, body.referencia)
    )
    return solicitudes.detalle(conn, paso["solicitud_id"], user)


def revisar(conn: Connection) -> dict:
    """Corre ya los recordatorios y el escalamiento (lo mismo que hace la tarea periódica)."""
    return repo.revisar_vencidos(conn)
