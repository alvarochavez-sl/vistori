"""Captura y seguimiento de solicitudes (Fase 2)."""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from psycopg import Connection

from app.auth import CurrentUser
from app.core.db import get_conn
from app.modules.solicitudes import service
from app.modules.solicitudes.schema import CancelarIn, NuevaSolicitudIn, SolicitudIn

router = APIRouter(prefix="/api/solicitudes", tags=["solicitudes"])
Conn = Annotated[Connection, Depends(get_conn, scope="function")]


@router.get("/opciones")
def opciones(conn: Conn, user: CurrentUser):
    """Casos que se pueden capturar, sus campos y rutas, y los catálogos del formulario."""
    return service.opciones(conn, user)


@router.get("")
def listar(conn: Conn, user: CurrentUser, alcance: Annotated[Literal["mias", "todas"], Query()] = "mias"):
    return service.listar(conn, user, alcance)


@router.post("", status_code=201)
def crear(body: NuevaSolicitudIn, conn: Conn, user: CurrentUser):
    """Crea un borrador."""
    return service.crear(conn, body, user)


@router.get("/{solicitud_id}")
def detalle(solicitud_id: int, conn: Conn, user: CurrentUser):
    return service.detalle(conn, solicitud_id, user)


@router.patch("/{solicitud_id}")
def guardar(solicitud_id: int, body: SolicitudIn, conn: Conn, user: CurrentUser):
    """Guarda el borrador (o la devuelta) sin enviarla."""
    return service.guardar(conn, solicitud_id, body, user)


@router.post("/{solicitud_id}/enviar")
def enviar(solicitud_id: int, conn: Conn, user: CurrentUser):
    return service.enviar(conn, solicitud_id, user)


@router.post("/{solicitud_id}/cancelar")
def cancelar(solicitud_id: int, body: CancelarIn, conn: Conn, user: CurrentUser):
    return service.cancelar(conn, solicitud_id, body.comentario, user)


@router.post("/{solicitud_id}/archivos")
def subir_archivo(
    solicitud_id: int,
    conn: Conn,
    user: CurrentUser,
    tipo: Annotated[str, Form()],
    archivo: Annotated[UploadFile, File()],
):
    return service.subir_archivo(conn, solicitud_id, tipo, archivo, user)


@router.get("/{solicitud_id}/archivos/{archivo_id}")
def descargar(solicitud_id: int, archivo_id: int, conn: Conn, user: CurrentUser):
    return service.descargar(conn, solicitud_id, archivo_id, user)


@router.delete("/{solicitud_id}/archivos/{archivo_id}")
def borrar_archivo(solicitud_id: int, archivo_id: int, conn: Conn, user: CurrentUser):
    return service.borrar_archivo(conn, solicitud_id, archivo_id, user)
