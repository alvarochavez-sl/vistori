"""SQL de la bandeja. Quién responde cada paso lo decide fn_responsables_paso (09_motor.sql)."""

from psycopg import Connection

from app.core.db import fetch_all, fetch_one


def pendientes(conn: Connection, usuario_id: int) -> list[dict]:
    """Pasos pendientes (aprobación y cumplimiento) que este usuario puede resolver, y en nombre de quién."""
    return fetch_all(
        conn,
        """
        SELECT p.id AS paso_id, p.nombre AS paso, p.tipo AS paso_tipo, p.ronda, p.asignado_en, p.recordado_en, p.escalado_en,
               rp.referencia_etiqueta, rp.emite_certificado,
               fn_dias_habiles(p.asignado_en) AS dias_habiles,
               rp.requiere_todos, x.via, ut.nombre AS en_nombre_de,
               (SELECT count(*) FROM solicitud_paso_firma f WHERE f.paso_id = p.id) AS firmas,
               (SELECT count(DISTINCT r.en_nombre_de) FROM fn_responsables_paso(p.id) r) AS firmas_total,
               (SELECT count(*) FROM solicitud_paso q WHERE q.solicitud_id = s.id AND q.ronda = p.ronda
                   AND q.tipo = 'aprobacion' AND q.estado <> 'omitido') AS niveles,
               (SELECT count(*) FROM solicitud_paso q WHERE q.solicitud_id = s.id AND q.ronda = p.ronda
                   AND q.tipo = 'aprobacion' AND q.estado <> 'omitido' AND q.orden <= p.orden) AS nivel,
               s.id, s.folio, s.estado, s.cliente_nombre, s.vin, s.costo_total, s.enviado_en, s.motivo,
               c.subtipo, t.nombre AS tipo, t.clave AS tipo_clave,
               u.nombre AS solicitante, a.nombre AS agencia
          FROM solicitud_paso p
          JOIN solicitud s ON s.id = p.solicitud_id AND s.estado IN ('en_aprobacion', 'en_cumplimiento')
          JOIN regla_paso rp ON rp.id = p.regla_paso_id
          CROSS JOIN LATERAL (
            SELECT r.en_nombre_de, r.via FROM fn_responsables_paso(p.id) r
             WHERE r.usuario_id = %(u)s
               AND NOT EXISTS (SELECT 1 FROM solicitud_paso_firma f
                                WHERE f.paso_id = p.id AND f.en_nombre_de = r.en_nombre_de)
             ORDER BY (r.via = 'titular') DESC LIMIT 1) x
          JOIN usuario ut ON ut.id = x.en_nombre_de
          JOIN caso_solicitud c ON c.id = s.caso_id
          JOIN tipo_solicitud t ON t.id = c.tipo_id
          JOIN usuario u ON u.id = s.solicitante_id
          LEFT JOIN agencia a ON a.id = s.agencia_id
         WHERE p.estado = 'pendiente' AND s.solicitante_id <> %(u)s
         ORDER BY p.asignado_en
        """,
        {"u": usuario_id},
    )


def resueltas(conn: Connection, usuario_id: int, dias: int = 60) -> list[dict]:
    """Lo que este usuario aprobó, firmó, devolvió o rechazó, con el estado actual de la solicitud."""
    return fetch_all(
        conn,
        """
        SELECT h.id AS historial_id, h.accion, h.comentario, h.creado_en AS resuelto_en, p.nombre AS paso,
               s.id, s.folio, s.estado, s.cliente_nombre, s.costo_total,
               c.subtipo, t.nombre AS tipo, t.clave AS tipo_clave, u.nombre AS solicitante
          FROM solicitud_historial h
          JOIN solicitud s ON s.id = h.solicitud_id
          JOIN caso_solicitud c ON c.id = s.caso_id
          JOIN tipo_solicitud t ON t.id = c.tipo_id
          JOIN usuario u ON u.id = s.solicitante_id
          LEFT JOIN solicitud_paso p ON p.id = h.paso_id
         WHERE h.usuario_id = %(u)s AND h.accion IN ('aprobar', 'firmar', 'devolver', 'rechazar', 'hecho', 'certificar')
           AND h.creado_en > now() - make_interval(days => %(d)s)
         ORDER BY h.creado_en DESC
         LIMIT 200
        """,
        {"u": usuario_id, "d": dias},
    )


def paso(conn: Connection, paso_id: int) -> dict | None:
    return fetch_one(conn, "SELECT id, solicitud_id, estado, tipo FROM solicitud_paso WHERE id = %s", (paso_id,))


def aprueba(conn: Connection, usuario_id: int) -> bool:
    """¿Tiene un rol con pasos en alguna ruta (aprobación o cumplimiento), o suple a quien lo tiene?"""
    row = fetch_one(
        conn,
        """
        SELECT EXISTS (
          SELECT 1 FROM usuario_rol ur
           WHERE (ur.usuario_id = %(u)s OR ur.suplente_id = %(u)s)
             AND EXISTS (SELECT 1 FROM regla_paso rp WHERE rp.rol_id = ur.rol_id AND rp.activo)
        ) AS ok
        """,
        {"u": usuario_id},
    )
    return bool(row and row["ok"])


def revisar_vencidos(conn: Connection) -> dict:
    row = fetch_one(conn, "SELECT * FROM fn_revisar_vencidos()")
    return row or {"recordatorios": 0, "escalados": 0}
