"""SQL de los avisos de cada usuario (la campana) y de la cola de correo."""

from psycopg import Connection

from app.core.db import fetch_all, fetch_one

_DATOS = """
       n.id, n.evento, n.comentario, n.creado_en, n.leido_en,
       ua.nombre AS actor, p.nombre AS paso,
       s.id AS solicitud_id, s.folio, s.estado, s.cliente_nombre, s.costo_total,
       c.subtipo, t.nombre AS tipo
  FROM notificacion n
  JOIN solicitud s ON s.id = n.solicitud_id
  JOIN caso_solicitud c ON c.id = s.caso_id
  JOIN tipo_solicitud t ON t.id = c.tipo_id
  LEFT JOIN usuario ua ON ua.id = n.actor_id
  LEFT JOIN solicitud_paso p ON p.id = n.paso_id
"""


def listar(conn: Connection, usuario_id: int, limite: int = 40) -> list[dict]:
    return fetch_all(
        conn,
        f"SELECT {_DATOS} WHERE n.usuario_id = %s ORDER BY n.creado_en DESC, n.id DESC LIMIT %s",
        (usuario_id, limite),
    )


def no_leidas(conn: Connection, usuario_id: int) -> int:
    row = fetch_one(
        conn, "SELECT count(*) AS n FROM notificacion WHERE usuario_id = %s AND leido_en IS NULL", (usuario_id,)
    )
    return int(row["n"]) if row else 0


def marcar_leidas(conn: Connection, usuario_id: int, ids: list[int] | None, solicitud_id: int | None) -> None:
    conn.execute(
        """
        UPDATE notificacion SET leido_en = now()
         WHERE usuario_id = %(u)s AND leido_en IS NULL
           AND (%(ids)s::bigint[] IS NULL OR id = ANY(%(ids)s))
           AND (%(sol)s::bigint IS NULL OR solicitud_id = %(sol)s)
        """,
        {"u": usuario_id, "ids": ids, "sol": solicitud_id},
    )


def por_enviar(conn: Connection, limite: int = 50) -> list[dict]:
    """Correos pendientes (bloquea las filas para que dos procesos no manden el mismo)."""
    return fetch_all(
        conn,
        f"""
        SELECT {_DATOS.replace("n.id, n.evento", "n.id, n.intentos, u.correo, u.nombre AS destinatario, n.evento")}
          JOIN usuario u ON u.id = n.usuario_id AND u.activo
         WHERE n.enviado_en IS NULL AND n.intentos < 3 AND n.creado_en > now() - interval '2 days'
         ORDER BY n.id
         LIMIT %s
         FOR UPDATE OF n SKIP LOCKED
        """,
        (limite,),
    )


def marcar_enviado(conn: Connection, notificacion_id: int, error: str | None) -> None:
    if error:
        conn.execute(
            "UPDATE notificacion SET intentos = intentos + 1, error = %s WHERE id = %s", (error[:500], notificacion_id)
        )
    else:
        conn.execute("UPDATE notificacion SET enviado_en = now(), error = NULL WHERE id = %s", (notificacion_id,))
