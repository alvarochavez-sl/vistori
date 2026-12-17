"""Reportes y exportación (Fase 5)."""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from psycopg import Connection

from app.auth import CurrentUser
from app.core.db import get_conn
from app.modules.reportes import service

router = APIRouter(prefix="/api/reportes", tags=["reportes"])
Conn = Annotated[Connection, Depends(get_conn, scope="function")]


def filtros(
    desde: date | None = None,
    hasta: date | None = None,
    tipo: str | None = None,
    caso_id: int | None = None,
    departamento_id: int | None = None,
    solicitante_id: int | None = None,
    agencia_id: int | None = None,
    estado: Annotated[list[str] | None, Query()] = None,
) -> dict:
    return {
        "desde": desde, "hasta": hasta, "tipo": tipo, "caso_id": caso_id, "departamento_id": departamento_id,
        "solicitante_id": solicitante_id, "agencia_id": agencia_id, "estados": estado,
    }


Filtros = Annotated[dict, Depends(filtros)]


@router.get("/opciones")
def opciones(conn: Conn, user: CurrentUser):
    return service.opciones(conn, user)


@router.get("")
def tablero(conn: Conn, user: CurrentUser, f: Filtros):
    return service.tablero(conn, user, **f)


@router.get("/exportar")
def exportar(conn: Conn, user: CurrentUser, f: Filtros):
    return service.exportar(conn, user, **f)
