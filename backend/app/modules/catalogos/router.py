from typing import Annotated

from fastapi import APIRouter, Depends
from psycopg import Connection

from app.auth import AdminUser, CurrentUser
from app.core.db import get_conn
from app.modules.catalogos import service
from app.modules.catalogos.schema import ActivoIn, CatalogoValoresIn

router = APIRouter(prefix="/api/catalogos", tags=["catálogos"])
Conn = Annotated[Connection, Depends(get_conn, scope="function")]


@router.get("")
def definiciones(conn: Conn, user: AdminUser):
    return service.listar_definiciones(conn, user)


@router.get("/{clave}")
def listar(clave: str, conn: Conn, user: AdminUser):
    return service.listar(conn, clave, user)


@router.get("/{clave}/opciones")
def opciones(clave: str, conn: Conn, user: CurrentUser):
    """Valores activos para llenar un select (cualquier usuario con sesión)."""
    return service.opciones(conn, clave, user)


@router.post("/{clave}", status_code=201)
def crear(clave: str, body: CatalogoValoresIn, conn: Conn, user: AdminUser):
    return service.crear(conn, clave, body.valores, user)


@router.patch("/{clave}/{item_id}")
def actualizar(clave: str, item_id: int, body: CatalogoValoresIn, conn: Conn, user: AdminUser):
    return service.actualizar(conn, clave, item_id, body.valores, user)


@router.put("/{clave}/{item_id}/activo")
def cambiar_activo(clave: str, item_id: int, body: ActivoIn, conn: Conn, user: AdminUser):
    return service.cambiar_activo(conn, clave, item_id, body.activo, user)
