from typing import Annotated

from fastapi import APIRouter, Depends
from psycopg import Connection

from app.auth import AdminUser
from app.core.db import get_conn
from app.modules.usuarios import service
from app.modules.usuarios.schema import RolesIn, UsuarioIn, UsuarioPatch

router = APIRouter(prefix="/api/usuarios", tags=["usuarios"])
Conn = Annotated[Connection, Depends(get_conn, scope="function")]


@router.get("")
def listar(conn: Conn, user: AdminUser):
    return service.listar(conn, user)


@router.post("", status_code=201)
def crear(body: UsuarioIn, conn: Conn, user: AdminUser):
    return service.crear(conn, body, user)


@router.patch("/{user_id}")
def actualizar(user_id: int, body: UsuarioPatch, conn: Conn, user: AdminUser):
    return service.actualizar(conn, user_id, body, user)


@router.put("/{user_id}/roles")
def asignar_roles(user_id: int, body: RolesIn, conn: Conn, user: AdminUser):
    return service.asignar_roles(conn, user_id, body, user)
