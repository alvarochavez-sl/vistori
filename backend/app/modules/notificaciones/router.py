"""Avisos dentro de la app (la campana de la barra superior)."""

from typing import Annotated

from fastapi import APIRouter, Depends
from psycopg import Connection
from pydantic import BaseModel, Field

from app.auth import CurrentUser
from app.core.db import get_conn
from app.modules.notificaciones import repository as repo

router = APIRouter(prefix="/api/notificaciones", tags=["notificaciones"])
Conn = Annotated[Connection, Depends(get_conn, scope="function")]


class LeerIn(BaseModel):
    ids: list[int] | None = Field(default=None, max_length=200)
    solicitud_id: int | None = None


@router.get("")
def listar(conn: Conn, user: CurrentUser):
    return {"avisos": repo.listar(conn, user.id), "no_leidas": repo.no_leidas(conn, user.id)}


@router.post("/leer")
def leer(body: LeerIn, conn: Conn, user: CurrentUser):
    """Marca como leídos: los ids dados, los de una solicitud, o todos si no se da nada."""
    repo.marcar_leidas(conn, user.id, body.ids, body.solicitud_id)
    return {"no_leidas": repo.no_leidas(conn, user.id)}
