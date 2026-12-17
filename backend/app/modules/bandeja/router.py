"""Bandeja de aprobación (Fase 3)."""

from typing import Annotated

from fastapi import APIRouter, Depends
from psycopg import Connection

from app.auth import AdminUser, CurrentUser
from app.core.db import get_conn
from app.modules.bandeja import service
from app.modules.bandeja.schema import ResolverIn

router = APIRouter(prefix="/api/bandeja", tags=["bandeja"])
Conn = Annotated[Connection, Depends(get_conn, scope="function")]


@router.get("")
def listar(conn: Conn, user: CurrentUser):
    """Lo que me toca aprobar y lo que resolví en los últimos 60 días."""
    return service.listar(conn, user)


@router.get("/resumen")
def resumen(conn: Conn, user: CurrentUser):
    """Cuántas me tocan y cuántas ya pasaron del recordatorio (para el menú)."""
    return service.resumen(conn, user)


@router.post("/pasos/{paso_id}/resolver")
def resolver(paso_id: int, body: ResolverIn, conn: Conn, user: CurrentUser):
    """Aprobar, devolver para corrección o rechazar. Devuelve la solicitud actualizada."""
    return service.resolver(conn, paso_id, body, user)


@router.post("/revisar")
def revisar(conn: Conn, _: AdminUser):
    """Corre ahora los recordatorios y el escalamiento (sólo administrador)."""
    return service.revisar(conn)
