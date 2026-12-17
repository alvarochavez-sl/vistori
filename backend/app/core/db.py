"""Conexión a PostgreSQL con psycopg 3 y un pool compartido.

Las consultas son SQL directo; cada request toma una conexión del pool en una
transacción que se confirma al terminar sin error.
"""

from collections.abc import Iterator
from typing import Any

from psycopg import Connection
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from app.core.config import get_settings

_pool: ConnectionPool | None = None


def _configure(conn: Connection) -> None:
    conn.execute("SET search_path TO vistori, public")
    conn.commit()


def open_pool() -> None:
    global _pool
    if _pool is None:
        _pool = ConnectionPool(
            get_settings().database_url,
            min_size=1,
            max_size=10,
            kwargs={"row_factory": dict_row},
            configure=_configure,
            open=True,
        )


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


def get_conn() -> Iterator[Connection]:
    """Dependencia de FastAPI: una conexión en transacción por request.

    Úsese con Depends(get_conn, scope="function"): así la transacción se confirma ANTES de
    responder. Con el alcance por defecto ("request") el commit ocurre después de enviar la
    respuesta, y una petición que llega enseguida (guardar y luego enviar) lee datos viejos.
    """
    if _pool is None:
        open_pool()
    assert _pool is not None
    with _pool.connection() as conn:
        yield conn


def fetch_all(conn: Connection, query: Any, params: Any = None) -> list[dict]:
    with conn.cursor() as cur:
        cur.execute(query, params)
        return list(cur.fetchall())


def fetch_one(conn: Connection, query: Any, params: Any = None) -> dict | None:
    with conn.cursor() as cur:
        cur.execute(query, params)
        return cur.fetchone()
