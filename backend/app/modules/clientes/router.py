"""Búsqueda de clientes y sus VIN en QBI, para la captura de solicitudes."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from psycopg import Connection

from app.auth import CurrentUser
from app.core.db import get_conn
from app.modules.clientes import service

router = APIRouter(prefix="/api/clientes", tags=["clientes"])
Conn = Annotated[Connection, Depends(get_conn, scope="function")]


@router.get("")
async def buscar(
    user: CurrentUser,
    conn: Conn,
    q: Annotated[str, Query(max_length=80)],
    marca_id: int | None = None,
):
    """Clientes con al menos un vehículo de la marca (la del usuario; el superusuario puede elegir)."""
    marca = service.marca_de(conn, user, marca_id)
    return await service.buscar(q, marca, service.mapa_modelos(conn, marca))


@router.get("/{cuenta}/vehiculos")
async def vehiculos(cuenta: str, user: CurrentUser, conn: Conn, marca_id: int | None = None):
    marca = service.marca_de(conn, user, marca_id)
    return await service.vehiculos(cuenta, marca, service.mapa_modelos(conn, marca))
