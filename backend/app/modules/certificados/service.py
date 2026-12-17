"""Certificados Mazda Care (Fase 4).

- Lo emite quien tiene el paso de cumplimiento "Pedido y certificado" de una solicitud
  de Cortesía · Mazda Care aprobada (fn_emitir_certificado valida todo).
- El PDF se genera al emitir y se guarda como adjunto 'certificado_pdf' de la solicitud;
  reimprimir entrega el mismo archivo.
- Consulta: administradores de la marca y quien atiende pasos (bandeja).
"""

from fastapi import HTTPException
from fastapi.responses import FileResponse, Response
from psycopg import Connection

from app.auth import SessionUser
from app.modules.catalogos.service import marca_alcance
from app.modules.certificados import pdf
from app.modules.certificados import repository as repo
from app.modules.certificados.schema import EmitirIn
from app.modules.solicitudes import archivos as almacen
from app.modules.solicitudes import service as solicitudes


def _puede_consultar(user: SessionUser) -> bool:
    return user.es_admin or user.aprueba


def _visible(conn: Connection, certificado_id: int, user: SessionUser) -> dict:
    c = repo.datos(conn, certificado_id)
    if not c:
        raise HTTPException(404, "Certificado no encontrado.")
    if _puede_consultar(user) and (user.es_superadmin or c["marca_id"] == user.marca_id):
        return c
    # Quien ve la solicitud (su solicitante, quien está en su ruta) también ve su certificado
    solicitudes._visible(conn, c["solicitud_id"], user)
    return c


def listar(conn: Connection, user: SessionUser, q: str | None) -> list[dict]:
    if not _puede_consultar(user):
        raise HTTPException(403, "No tienes acceso a los certificados.")
    q = (q or "").strip() or None
    return repo.listar(conn, marca_alcance(user), q.upper() if q and len(q) == 17 else q)


def detalle(conn: Connection, certificado_id: int, user: SessionUser) -> dict:
    return _visible(conn, certificado_id, user)


def _guardar_pdf(conn: Connection, c: dict, usuario_id: int) -> None:
    contenido = pdf.generar(c)
    ruta = almacen.guardar_bytes(c["solicitud_id"], contenido)
    try:
        conn.execute(
            """
            INSERT INTO solicitud_archivo (solicitud_id, tipo, nombre, ruta, mime, bytes, subido_por)
            VALUES (%s, 'certificado_pdf', %s, %s, 'application/pdf', %s, %s)
            """,
            (c["solicitud_id"], f"Certificado Mazda Care {c['folio']}.pdf", ruta, len(contenido), usuario_id),
        )
    except BaseException:
        almacen.borrar(ruta)
        raise


def emitir(conn: Connection, data: EmitirIn, user: SessionUser) -> dict:
    solicitudes._visible(conn, data.solicitud_id, user)
    v = data.model_dump(exclude={"solicitud_id"})
    certificado_id = repo.emitir(conn, data.solicitud_id, user.id, v)  # sus reglas responden 400
    c = repo.datos(conn, certificado_id)
    assert c
    _guardar_pdf(conn, c, user.id)
    return c


def pdf_de(conn: Connection, certificado_id: int, user: SessionUser) -> Response:
    c = _visible(conn, certificado_id, user)
    nombre = f"Certificado Mazda Care {c['folio']}.pdf"
    guardado = repo.pdf_guardado(conn, c["solicitud_id"])
    if guardado:
        ruta = almacen.ruta_absoluta(guardado["ruta"])
        if ruta.exists():
            return FileResponse(ruta, media_type="application/pdf", filename=nombre, content_disposition_type="inline")
    # Si el archivo se perdió, se vuelve a generar con los mismos datos
    return Response(pdf.generar(c), media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="certificado-{c["folio"]}.pdf"'})
