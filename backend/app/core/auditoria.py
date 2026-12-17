"""Bitácora de cambios administrativos."""

from typing import Any

from psycopg import Connection
from psycopg.types.json import Jsonb


def registrar(
    conn: Connection,
    usuario_id: int,
    entidad: str,
    entidad_id: Any,
    accion: str,
    detalle: dict | None = None,
) -> None:
    conn.execute(
        """
        INSERT INTO auditoria (usuario_id, entidad, entidad_id, accion, detalle)
        VALUES (%s, %s, %s, %s, %s)
        """,
        (usuario_id, entidad, None if entidad_id is None else str(entidad_id), accion, Jsonb(detalle) if detalle else None),
    )
