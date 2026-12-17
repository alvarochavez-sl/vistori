from psycopg import Connection

from app.core.db import fetch_all, fetch_one

_SELECT = """
SELECT u.id, u.nombre, u.correo, u.activo, u.es_superadmin, u.avatar_url, u.ultimo_acceso, u.creado_en,
       u.agencia_id, a.nombre AS agencia, u.marca_id, m.nombre AS marca,
       COALESCE(
         (SELECT json_agg(json_build_object(
                    'rol_id', r.id, 'clave', r.clave, 'nombre', r.nombre,
                    'agencia_id', ur.agencia_id, 'agencia', ra.nombre,
                    'suplente_id', ur.suplente_id, 'suplente', su.nombre)
                  ORDER BY r.id)
            FROM usuario_rol ur
            JOIN rol r ON r.id = ur.rol_id
            LEFT JOIN agencia ra ON ra.id = ur.agencia_id
            LEFT JOIN usuario su ON su.id = ur.suplente_id
           WHERE ur.usuario_id = u.id),
         '[]'::json) AS roles
  FROM usuario u
  LEFT JOIN agencia a ON a.id = u.agencia_id
  LEFT JOIN marca m   ON m.id = u.marca_id
"""


def listar(conn: Connection, marca_id: int | None) -> list[dict]:
    if marca_id is None:
        return fetch_all(conn, _SELECT + " ORDER BY u.activo DESC, u.nombre")
    return fetch_all(conn, _SELECT + " WHERE u.marca_id = %s ORDER BY u.activo DESC, u.nombre", (marca_id,))


def obtener(conn: Connection, user_id: int) -> dict | None:
    return fetch_one(conn, _SELECT + " WHERE u.id = %s", (user_id,))


def crear(conn: Connection, datos: dict) -> int:
    row = fetch_one(
        conn,
        """
        INSERT INTO usuario (nombre, correo, agencia_id, marca_id, es_superadmin)
        VALUES (%(nombre)s, lower(%(correo)s), %(agencia_id)s, %(marca_id)s, %(es_superadmin)s)
        RETURNING id
        """,
        datos,
    )
    assert row
    return row["id"]


def actualizar(conn: Connection, user_id: int, cambios: dict) -> None:
    permitidos = {"nombre", "agencia_id", "marca_id", "activo", "es_superadmin"}
    sets = [f"{k} = %({k})s" for k in cambios if k in permitidos]
    if sets:
        conn.execute(f"UPDATE usuario SET {', '.join(sets)} WHERE id = %(id)s", {**cambios, "id": user_id})


def reemplazar_roles(conn: Connection, user_id: int, roles: list[dict]) -> None:
    """Reemplaza los roles conservando el suplente de los que se mantienen."""
    previos = {
        r["rol_id"]: r["suplente_id"]
        for r in fetch_all(conn, "SELECT rol_id, suplente_id FROM usuario_rol WHERE usuario_id = %s", (user_id,))
    }
    conn.execute("DELETE FROM usuario_rol WHERE usuario_id = %s", (user_id,))
    for r in roles:
        conn.execute(
            "INSERT INTO usuario_rol (usuario_id, rol_id, agencia_id, suplente_id) VALUES (%s, %s, %s, %s)",
            (user_id, r["rol_id"], r["agencia_id"], previos.get(r["rol_id"])),
        )


def roles_validos(conn: Connection) -> dict[int, str]:
    return {r["id"]: r["clave"] for r in fetch_all(conn, "SELECT id, clave FROM rol")}
