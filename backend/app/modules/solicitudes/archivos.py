"""Guardado de adjuntos en disco (volumen /srv/archivos).

El tipo se decide por los primeros bytes del archivo, no por su extensión ni
por lo que diga el navegador: sólo PDF, JPG, PNG o WEBP.
"""

import os
import secrets
from pathlib import Path

from fastapi import HTTPException, UploadFile

from app.core.config import get_settings

EXTENSION = {"application/pdf": ".pdf", "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}
_BLOQUE = 1024 * 1024


def tipo_real(cabecera: bytes) -> str | None:
    if cabecera.startswith(b"%PDF-"):
        return "application/pdf"
    if cabecera.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if cabecera.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if cabecera[:4] == b"RIFF" and cabecera[8:12] == b"WEBP":
        return "image/webp"
    return None


def raiz() -> Path:
    return Path(get_settings().archivos_dir)


def nombre_seguro(nombre: str | None) -> str:
    base = os.path.basename(nombre or "archivo").strip().replace("\x00", "")
    return base[:160] or "archivo"


def guardar(solicitud_id: int, upload: UploadFile, max_mb: int) -> dict:
    """Escribe el archivo y devuelve ruta, mime y bytes. Lo borra si no es válido."""
    limite = max_mb * 1024 * 1024
    origen = upload.file
    cabecera = origen.read(16)
    mime = tipo_real(cabecera)
    if mime is None:
        raise HTTPException(422, "Sólo se aceptan PDF o imágenes (JPG, PNG, WEBP).")

    carpeta = raiz() / str(solicitud_id)
    carpeta.mkdir(parents=True, exist_ok=True)
    relativa = f"{solicitud_id}/{secrets.token_hex(12)}{EXTENSION[mime]}"
    destino = raiz() / relativa
    total = len(cabecera)
    try:
        with destino.open("wb") as f:
            f.write(cabecera)
            while chunk := origen.read(_BLOQUE):
                total += len(chunk)
                if total > limite:
                    raise HTTPException(422, f"El archivo pasa de {max_mb} MB.")
                f.write(chunk)
    except BaseException:
        destino.unlink(missing_ok=True)
        raise
    return {"ruta": relativa, "mime": mime, "bytes": total}


def ruta_absoluta(relativa: str) -> Path:
    destino = (raiz() / relativa).resolve()
    if raiz().resolve() not in destino.parents:
        raise HTTPException(404, "Archivo no encontrado.")
    return destino


def borrar(relativa: str) -> None:
    try:
        ruta_absoluta(relativa).unlink(missing_ok=True)
    except HTTPException:
        pass


def guardar_bytes(solicitud_id: int, contenido: bytes, extension: str = ".pdf") -> str:
    """Guarda un archivo que genera el sistema (p. ej. el PDF del certificado); regresa la ruta relativa."""
    carpeta = raiz() / str(solicitud_id)
    carpeta.mkdir(parents=True, exist_ok=True)
    relativa = f"{solicitud_id}/{secrets.token_hex(12)}{extension}"
    (raiz() / relativa).write_bytes(contenido)
    return relativa
