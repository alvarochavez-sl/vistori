"""Certificados Mazda Care (Fase 4)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from psycopg import Connection

from app.auth import CurrentUser
from app.core.db import get_conn
from app.modules.certificados import service
from app.modules.certificados.schema import EmitirIn

router = APIRouter(prefix="/api/certificados", tags=["certificados"])
Conn = Annotated[Connection, Depends(get_conn, scope="function")]


@router.get("")
def listar(conn: Conn, user: CurrentUser, q: Annotated[str | None, Query(max_length=60)] = None):
    """Busca por folio, VIN o cliente."""
    return service.listar(conn, user, q)


@router.post("", status_code=201)
def emitir(body: EmitirIn, conn: Conn, user: CurrentUser):
    return service.emitir(conn, body, user)


@router.get("/{certificado_id}")
def detalle(certificado_id: int, conn: Conn, user: CurrentUser):
    return service.detalle(conn, certificado_id, user)


@router.get("/{certificado_id}/pdf")
def pdf(certificado_id: int, conn: Conn, user: CurrentUser):
    return service.pdf_de(conn, certificado_id, user)
