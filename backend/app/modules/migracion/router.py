"""Migración del histórico de Jotform (Fase 5). Sólo administrador."""

from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, UploadFile
from psycopg import Connection
from pydantic import BaseModel, Field

from app.auth import AdminUser
from app.core.db import get_conn
from app.modules.migracion import service

router = APIRouter(prefix="/api/migracion", tags=["migracion"])
Conn = Annotated[Connection, Depends(get_conn, scope="function")]


class AliasIn(BaseModel):
    texto: str = Field(min_length=1, max_length=300)
    caso_id: int


@router.get("/lotes")
def listar(conn: Conn, user: AdminUser):
    return service.listar(conn, user)


@router.post("/lotes", status_code=201)
async def cargar(
    conn: Conn,
    user: AdminUser,
    archivo: Annotated[UploadFile, File()],
    marca_id: Annotated[int | None, Form()] = None,
    agencia_id: Annotated[int | None, Form()] = None,
):
    """Carga el export de Jotform (Excel o CSV) y devuelve la revisión; todavía no importa nada."""
    return await service.cargar(conn, archivo, marca_id, agencia_id, user)


@router.get("/lotes/{lote_id}")
def resumen(lote_id: int, conn: Conn, user: AdminUser):
    return service.resumen(conn, lote_id, user)


@router.post("/alias", status_code=204)
def asignar(body: AliasIn, conn: Conn, user: AdminUser):
    """Recuerda a qué caso corresponde un Tipo · Subtipo del histórico."""
    service.asignar(conn, body.texto, body.caso_id, user)


@router.post("/lotes/{lote_id}/importar")
def importar(lote_id: int, conn: Conn, user: AdminUser):
    return service.importar(conn, lote_id, user)


@router.post("/lotes/{lote_id}/deshacer")
def deshacer(lote_id: int, conn: Conn, user: AdminUser):
    return service.deshacer(conn, lote_id, user)


@router.delete("/lotes/{lote_id}", status_code=204)
def borrar(lote_id: int, conn: Conn, user: AdminUser):
    service.borrar(conn, lote_id, user)
