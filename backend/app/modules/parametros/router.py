"""Parámetros del flujo: límite de monto, recordatorio, escalamiento, etc."""

from decimal import Decimal, InvalidOperation
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from psycopg import Connection
from pydantic import BaseModel

from app.auth import AdminUser, CurrentUser
from app.core import auditoria
from app.core.db import fetch_all, fetch_one, get_conn

router = APIRouter(prefix="/api/parametros", tags=["parámetros"])
Conn = Annotated[Connection, Depends(get_conn, scope="function")]

_SELECT = """
SELECT p.clave, p.nombre, p.valor, p.unidad, p.descripcion, p.minimo, p.maximo, p.confirmado,
       p.actualizado_en, u.nombre AS actualizado_por
  FROM parametro p
  LEFT JOIN usuario u ON u.id = p.actualizado_por
"""

ORDEN = ["monto_limite_gg", "dias_recordatorio", "dias_escalamiento", "motivo_min_caracteres", "dias_duplicado", "archivo_max_mb"]


@router.get("")
def listar(conn: Conn, user: CurrentUser):
    rows = fetch_all(conn, _SELECT)
    return sorted(rows, key=lambda r: ORDEN.index(r["clave"]) if r["clave"] in ORDEN else 99)


class ValorIn(BaseModel):
    valor: str


@router.put("/{clave}")
def actualizar(clave: str, body: ValorIn, conn: Conn, user: AdminUser):
    p = fetch_one(conn, "SELECT * FROM parametro WHERE clave = %s", (clave,))
    if not p:
        raise HTTPException(404, "Ese parámetro no existe.")

    texto = body.valor.replace(",", "").replace("$", "").strip()
    try:
        numero = Decimal(texto)
    except InvalidOperation:
        raise HTTPException(422, f"{p['nombre']}: escribe un número.") from None
    if p["unidad"] != "MXN" and numero != numero.to_integral_value():
        raise HTTPException(422, f"{p['nombre']}: debe ser un número entero.")
    if p["minimo"] is not None and numero < p["minimo"]:
        raise HTTPException(422, f"{p['nombre']}: el mínimo es {p['minimo']:,}.")
    if p["maximo"] is not None and numero > p["maximo"]:
        raise HTTPException(422, f"{p['nombre']}: el máximo es {p['maximo']:,}.")

    valor = f"{numero:.2f}" if p["unidad"] == "MXN" else str(int(numero))

    # El escalamiento ocurre después del recordatorio
    if clave in ("dias_recordatorio", "dias_escalamiento"):
        otros = {r["clave"]: int(r["valor"]) for r in fetch_all(
            conn, "SELECT clave, valor FROM parametro WHERE clave IN ('dias_recordatorio','dias_escalamiento')")}
        otros[clave] = int(valor)
        if otros["dias_escalamiento"] <= otros["dias_recordatorio"]:
            raise HTTPException(422, "El escalamiento debe ocurrir después del recordatorio.")

    conn.execute(
        """
        UPDATE parametro SET valor = %s, confirmado = true, actualizado_en = now(), actualizado_por = %s
         WHERE clave = %s
        """,
        (valor, user.id, clave),
    )
    auditoria.registrar(conn, user.id, "parametro", clave, "editar", {"antes": p["valor"], "despues": valor})
    return fetch_one(conn, _SELECT + " WHERE p.clave = %s", (clave,))
