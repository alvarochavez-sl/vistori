"""SQL de la migración del histórico de Jotform."""

from psycopg import Connection
from psycopg.types.json import Jsonb

from app.core.db import fetch_all, fetch_one


def crear_lote(conn: Connection, archivo: str, marca_id: int, agencia_id: int, columnas: dict, usuario_id: int) -> int:
    row = fetch_one(
        conn,
        """INSERT INTO jotform_lote (archivo, marca_id, agencia_id, columnas, cargado_por)
           VALUES (%s, %s, %s, %s, %s) RETURNING id""",
        (archivo, marca_id, agencia_id, Jsonb([[h, c] for h, c in columnas.items()]), usuario_id),
    )
    assert row
    return row["id"]


def guardar_filas(conn: Connection, lote_id: int, filas: list[tuple[int, dict]]) -> None:
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO jotform_fila (lote_id, fila, datos) VALUES (%s, %s, %s)",
            [(lote_id, n, Jsonb(d)) for n, d in filas],
        )


def lotes(conn: Connection) -> list[dict]:
    return fetch_all(conn, """
        SELECT l.id, l.archivo, l.cargado_en, l.importado_en, cu.nombre AS cargado_por, iu.nombre AS importado_por,
               m.nombre AS marca, a.nombre AS agencia,
               (SELECT count(*) FROM jotform_fila f WHERE f.lote_id = l.id) AS filas,
               (SELECT count(*) FROM solicitud s WHERE s.jotform_lote_id = l.id) AS importadas
          FROM jotform_lote l
          JOIN usuario cu ON cu.id = l.cargado_por
          LEFT JOIN usuario iu ON iu.id = l.importado_por
          JOIN marca m ON m.id = l.marca_id
          JOIN agencia a ON a.id = l.agencia_id
         ORDER BY l.id DESC""")


def lote(conn: Connection, lote_id: int) -> dict | None:
    return fetch_one(conn, """
        SELECT l.*, m.nombre AS marca, a.nombre AS agencia,
               (SELECT count(*) FROM solicitud s WHERE s.jotform_lote_id = l.id) AS importadas
          FROM jotform_lote l JOIN marca m ON m.id = l.marca_id JOIN agencia a ON a.id = l.agencia_id
         WHERE l.id = %s""", (lote_id,))


def filas(conn: Connection, lote_id: int) -> list[dict]:
    return fetch_all(conn, "SELECT fila, datos, solicitud_id FROM jotform_fila WHERE lote_id = %s ORDER BY fila", (lote_id,))


def casos(conn: Connection) -> list[dict]:
    return fetch_all(conn, """
        SELECT c.id, c.clave, c.subtipo, c.activo, t.clave AS tipo_clave, t.nombre AS tipo
          FROM caso_solicitud c JOIN tipo_solicitud t ON t.id = c.tipo_id ORDER BY t.nombre, c.subtipo NULLS FIRST""")


def alias(conn: Connection) -> dict[str, int]:
    return {r["texto"]: r["caso_id"] for r in fetch_all(conn, "SELECT texto, caso_id FROM jotform_alias")}


def guardar_alias(conn: Connection, texto: str, caso_id: int, usuario_id: int) -> None:
    conn.execute(
        """INSERT INTO jotform_alias (texto, caso_id, creado_por) VALUES (%s, %s, %s)
           ON CONFLICT (texto) DO UPDATE SET caso_id = EXCLUDED.caso_id, creado_por = EXCLUDED.creado_por, creado_en = now()""",
        (texto, caso_id, usuario_id),
    )


def usuarios(conn: Connection) -> list[dict]:
    return fetch_all(conn, "SELECT id, nombre, lower(correo) AS correo, activo FROM usuario")


def catalogo(conn: Connection, tabla: str) -> list[dict]:
    assert tabla in ("agencia", "departamento")
    return fetch_all(conn, f"SELECT id, clave, nombre FROM {tabla}")


def ya_importados(conn: Connection, ids: list[str]) -> set[str]:
    if not ids:
        return set()
    rows = fetch_all(conn, "SELECT jotform_submission_id FROM solicitud WHERE jotform_submission_id = ANY(%s)", (ids,))
    return {r["jotform_submission_id"] for r in rows}


def crear_usuario(conn: Connection, nombre: str, correo: str, agencia_id: int, marca_id: int) -> int:
    row = fetch_one(conn, """
        INSERT INTO usuario (nombre, correo, agencia_id, marca_id, activo, origen_dato)
        VALUES (%s, %s, %s, %s, false, 'jotform') RETURNING id""", (nombre, correo, agencia_id, marca_id))
    assert row
    return row["id"]


def insertar_solicitud(conn: Connection, v: dict) -> tuple[int, str]:
    row = fetch_one(conn, """
        INSERT INTO solicitud
          (folio, caso_id, solicitante_id, agencia_id, marca_id, departamento_id, estado, cliente_nombre, vin,
           costo_total, motivo, numero_orden, creado_en, enviado_en, cerrado_en, actualizado_en,
           origen_dato, jotform_submission_id, jotform_lote_id, jotform_status)
        VALUES ('JF-' || lpad(fn_siguiente_folio('JOTFORM')::text, 5, '0'), %(caso_id)s, %(solicitante_id)s,
                %(agencia_id)s, %(marca_id)s, %(departamento_id)s, %(estado)s, %(cliente)s, %(vin)s, %(costo)s,
                %(motivo)s, %(numero_orden)s, %(fecha)s, %(fecha)s, %(fecha)s, %(fecha)s,
                'jotform', %(jotform_id)s, %(lote_id)s, %(status)s)
        RETURNING id, folio""", v)
    assert row
    conn.execute("""
        INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, accion, comentario, creado_en)
        VALUES (%s, %s, NULL, %s, 'migrar', %s, %s)""",
        (row["id"], v["importado_por"], v["estado"],
         "Importada de Jotform" + (f" · Status: {v['status']}" if v["status"] else ""), v["fecha"]))
    return row["id"], row["folio"]


def marcar_fila(conn: Connection, lote_id: int, fila: int, solicitud_id: int) -> None:
    conn.execute("UPDATE jotform_fila SET solicitud_id = %s WHERE lote_id = %s AND fila = %s", (solicitud_id, lote_id, fila))


def cerrar_lote(conn: Connection, lote_id: int, usuario_id: int | None) -> None:
    conn.execute("UPDATE jotform_lote SET importado_en = CASE WHEN %(u)s::int IS NULL THEN NULL ELSE now() END, "
                 "importado_por = %(u)s WHERE id = %(l)s", {"u": usuario_id, "l": lote_id})


def deshacer(conn: Connection, lote_id: int) -> int:
    """Borra lo importado por el lote y los usuarios del histórico que se quedan sin solicitudes."""
    row = fetch_one(conn, """
        WITH borradas AS (DELETE FROM solicitud WHERE jotform_lote_id = %s RETURNING solicitante_id)
        SELECT count(*) AS n, array_agg(DISTINCT solicitante_id) AS usuarios FROM borradas""", (lote_id,))
    assert row
    if row["usuarios"]:
        conn.execute("""
            DELETE FROM usuario u WHERE u.id = ANY(%s) AND u.origen_dato = 'jotform'
               AND NOT EXISTS (SELECT 1 FROM solicitud s WHERE s.solicitante_id = u.id)
               AND NOT EXISTS (SELECT 1 FROM solicitud_historial h WHERE h.usuario_id = u.id)""", (row["usuarios"],))
    return row["n"]


def borrar_lote(conn: Connection, lote_id: int) -> None:
    conn.execute("DELETE FROM jotform_lote WHERE id = %s", (lote_id,))
