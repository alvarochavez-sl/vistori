"""Acceso a datos de catálogos. Tablas y columnas salen de la declaración
en schema.py (lista blanca), nunca de la entrada del usuario."""

from psycopg import Connection, sql

from app.core.db import fetch_all, fetch_one
from app.modules.catalogos.schema import CATALOGOS, Catalogo


def _ref_labels(cat: Catalogo) -> list[sql.Composable]:
    parts = []
    for campo in cat.campos:
        if campo.tipo == "ref" and campo.ref:
            ref = CATALOGOS[campo.ref]
            parts.append(
                sql.SQL("(SELECT r.nombre FROM {} r WHERE r.id = c.{}) AS {}").format(
                    sql.Identifier(ref.tabla), sql.Identifier(campo.nombre), sql.Identifier(f"{campo.nombre}_nombre")
                )
            )
    return parts


def listar(conn: Connection, cat: Catalogo, marca_id: int | None) -> list[dict]:
    cols = [sql.SQL("c.*"), sql.SQL(cat.uso_sql + " AS uso"), *_ref_labels(cat)]
    where = sql.SQL("WHERE c.marca_id = %(marca)s") if (cat.por_marca and marca_id) else sql.SQL("")
    query = sql.SQL("SELECT {cols} FROM {tabla} c {where} ORDER BY c.activo DESC, {orden}").format(
        cols=sql.SQL(", ").join(cols),
        tabla=sql.Identifier(cat.tabla),
        where=where,
        orden=sql.SQL(cat.orden),
    )
    return fetch_all(conn, query, {"marca": marca_id})


def opciones(conn: Connection, cat: Catalogo, marca_id: int | None) -> list[dict]:
    where = sql.SQL("AND c.marca_id = %(marca)s") if (cat.por_marca and marca_id) else sql.SQL("")
    query = sql.SQL("SELECT c.id, {etiqueta} AS nombre FROM {tabla} c WHERE c.activo {where} ORDER BY {orden}").format(
        etiqueta=sql.SQL(cat.etiqueta_sql),
        tabla=sql.Identifier(cat.tabla),
        where=where,
        orden=sql.SQL(cat.orden),
    )
    return fetch_all(conn, query, {"marca": marca_id})


def resumen(conn: Connection, cat: Catalogo, marca_id: int | None) -> dict:
    where = sql.SQL("WHERE c.marca_id = %(marca)s") if (cat.por_marca and marca_id) else sql.SQL("")
    query = sql.SQL("SELECT count(*) AS total, count(*) FILTER (WHERE c.activo) AS activos FROM {} c {}").format(
        sql.Identifier(cat.tabla), where
    )
    row = fetch_one(conn, query, {"marca": marca_id})
    assert row
    return row


def obtener(conn: Connection, cat: Catalogo, item_id: int) -> dict | None:
    query = sql.SQL("SELECT * FROM {} WHERE id = %s").format(sql.Identifier(cat.tabla))
    return fetch_one(conn, query, (item_id,))


def crear(conn: Connection, cat: Catalogo, valores: dict) -> int:
    cols = list(valores)
    query = sql.SQL("INSERT INTO {tabla} ({cols}) VALUES ({vals}) RETURNING id").format(
        tabla=sql.Identifier(cat.tabla),
        cols=sql.SQL(", ").join(map(sql.Identifier, cols)),
        vals=sql.SQL(", ").join(sql.Placeholder(c) for c in cols),
    )
    row = fetch_one(conn, query, valores)
    assert row
    return row["id"]


def actualizar(conn: Connection, cat: Catalogo, item_id: int, valores: dict) -> None:
    if not valores:
        return
    query = sql.SQL("UPDATE {tabla} SET {sets} WHERE id = %(__id)s").format(
        tabla=sql.Identifier(cat.tabla),
        sets=sql.SQL(", ").join(
            sql.SQL("{} = {}").format(sql.Identifier(c), sql.Placeholder(c)) for c in valores
        ),
    )
    conn.execute(query, {**valores, "__id": item_id})
