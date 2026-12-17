"""Reglas de los catálogos: validación por campo, alcance por marca y bitácora."""

import re
from datetime import date

from fastapi import HTTPException, status
from psycopg import Connection

from app.auth import SessionUser
from app.core import auditoria
from app.modules.catalogos import repository as repo
from app.modules.catalogos.schema import CATALOGOS, Catalogo


def get_catalogo(clave: str) -> Catalogo:
    cat = CATALOGOS.get(clave)
    if not cat:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ese catálogo no existe.")
    return cat


def marca_alcance(user: SessionUser) -> int | None:
    """Marca con la que se filtra: la del usuario, salvo el superusuario (todas)."""
    return None if user.es_superadmin else user.marca_id


def _validar(cat: Catalogo, entrada: dict, parcial: bool) -> dict:
    limpios: dict = {}
    for campo in cat.campos:
        if campo.nombre not in entrada:
            if not parcial and campo.requerido:
                raise HTTPException(422, f"{campo.etiqueta} es obligatorio.")
            continue
        valor = entrada[campo.nombre]
        if valor is None or (isinstance(valor, str) and not valor.strip()):
            if campo.requerido:
                raise HTTPException(422, f"{campo.etiqueta} es obligatorio.")
            limpios[campo.nombre] = None
            continue

        if campo.tipo in ("entero", "ref"):
            try:
                numero = int(valor)
            except (TypeError, ValueError):
                raise HTTPException(422, f"{campo.etiqueta} debe ser un número entero.") from None
            if numero <= 0:
                raise HTTPException(422, f"{campo.etiqueta} debe ser mayor que cero.")
            if cat.clave == "servicios-km" and campo.nombre == "km" and numero % 1000:
                raise HTTPException(422, "Los kilómetros van en múltiplos de 1,000.")
            limpios[campo.nombre] = numero
            continue

        if campo.tipo == "fecha":
            try:
                fecha = date.fromisoformat(str(valor)[:10])
            except ValueError:
                raise HTTPException(422, f"{campo.etiqueta}: escribe una fecha válida.") from None
            if not 2000 <= fecha.year <= 2100:
                raise HTTPException(422, f"{campo.etiqueta}: la fecha está fuera de rango.")
            limpios[campo.nombre] = fecha.isoformat()  # texto: también va a la bitácora en JSON
            continue

        texto = " ".join(str(valor).split())
        if campo.mayusculas:
            texto = texto.upper()
        if campo.max_len and len(texto) > campo.max_len:
            raise HTTPException(422, f"{campo.etiqueta} admite hasta {campo.max_len} caracteres.")
        if campo.patron and not re.fullmatch(campo.patron, texto):
            raise HTTPException(422, f"{campo.etiqueta} no tiene el formato esperado ({campo.ayuda or campo.patron}).")
        limpios[campo.nombre] = texto
    return limpios


def _forzar_marca(cat: Catalogo, user: SessionUser, valores: dict) -> None:
    if cat.por_marca and not user.es_superadmin:
        if valores.get("marca_id") not in (None, user.marca_id):
            raise HTTPException(403, "Sólo puedes registrar valores de tu marca.")
        valores["marca_id"] = user.marca_id


def _revisar_alcance(cat: Catalogo, user: SessionUser, item: dict) -> None:
    if cat.por_marca and not user.es_superadmin and item.get("marca_id") != user.marca_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No encontrado.")


def listar_definiciones(conn: Connection, user: SessionUser) -> list[dict]:
    marca = marca_alcance(user)
    return [{**cat.publico(), **repo.resumen(conn, cat, marca)} for cat in CATALOGOS.values()]


def listar(conn: Connection, clave: str, user: SessionUser) -> dict:
    cat = get_catalogo(clave)
    return {"catalogo": cat.publico(), "items": repo.listar(conn, cat, marca_alcance(user))}


def opciones(conn: Connection, clave: str, user: SessionUser) -> list[dict]:
    cat = get_catalogo(clave)
    return repo.opciones(conn, cat, marca_alcance(user))


def crear(conn: Connection, clave: str, entrada: dict, user: SessionUser) -> dict:
    cat = get_catalogo(clave)
    valores = _validar(cat, entrada, parcial=False)
    _forzar_marca(cat, user, valores)
    item_id = repo.crear(conn, cat, valores)
    auditoria.registrar(conn, user.id, f"catalogo:{cat.tabla}", item_id, "crear", valores)
    return {"id": item_id}


def actualizar(conn: Connection, clave: str, item_id: int, entrada: dict, user: SessionUser) -> dict:
    cat = get_catalogo(clave)
    item = repo.obtener(conn, cat, item_id)
    if not item:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No encontrado.")
    _revisar_alcance(cat, user, item)
    valores = _validar(cat, entrada, parcial=True)
    if "marca_id" in valores:
        _forzar_marca(cat, user, valores)
    repo.actualizar(conn, cat, item_id, valores)
    auditoria.registrar(conn, user.id, f"catalogo:{cat.tabla}", item_id, "editar", valores)
    return {"id": item_id}


def cambiar_activo(conn: Connection, clave: str, item_id: int, activo: bool, user: SessionUser) -> dict:
    cat = get_catalogo(clave)
    item = repo.obtener(conn, cat, item_id)
    if not item:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No encontrado.")
    _revisar_alcance(cat, user, item)
    repo.actualizar(conn, cat, item_id, {"activo": activo})
    auditoria.registrar(conn, user.id, f"catalogo:{cat.tabla}", item_id, "activar" if activo else "desactivar")
    return {"id": item_id, "activo": activo}
