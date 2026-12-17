"""SQL de los reportes (Fase 5). Todo se calcula desde `solicitud`, incluido el histórico de Jotform.

Cada consulta recibe el mismo WHERE (`filtro`) armado por `armar_filtro`; los montos cuentan por
defecto sólo En cumplimiento y Cerradas (regla de reporte 2).
"""

from dataclasses import dataclass, field
from datetime import date

from psycopg import Connection, sql

from app.core.db import fetch_all, fetch_one

CONTADOS = ("en_cumplimiento", "cerrada")
ABIERTOS = ("en_aprobacion", "en_cumplimiento")

_BASE = sql.SQL("""
  FROM solicitud s
  JOIN caso_solicitud c ON c.id = s.caso_id
  JOIN tipo_solicitud t ON t.id = c.tipo_id
  JOIN usuario u        ON u.id = s.solicitante_id
  LEFT JOIN agencia a   ON a.id = s.agencia_id
  LEFT JOIN departamento d ON d.id = s.departamento_id
""")


@dataclass
class Filtro:
    desde: date | None = None
    hasta: date | None = None
    tipo: str | None = None              # clave de tipo_solicitud
    caso_id: int | None = None
    departamento_id: int | None = None
    solicitante_id: int | None = None
    agencia_id: int | None = None
    estados: list[str] = field(default_factory=list)
    marca_id: int | None = None          # alcance del usuario (None = todas)


def armar_filtro(f: Filtro, estados: tuple[str, ...] | list[str] | None) -> tuple[sql.Composable, dict]:
    """WHERE sin el estado cuando `estados` es None; con él cuando se pasa una lista."""
    cond = [sql.SQL("s.estado <> 'borrador'")]
    p: dict = {}
    def add(expr: str, nombre: str, valor) -> None:
        if valor is not None:
            cond.append(sql.SQL(expr))
            p[nombre] = valor
    add("s.marca_id = %(marca)s", "marca", f.marca_id)
    add("(s.creado_en AT TIME ZONE 'America/Tijuana')::date >= %(desde)s", "desde", f.desde)
    add("(s.creado_en AT TIME ZONE 'America/Tijuana')::date <= %(hasta)s", "hasta", f.hasta)
    add("t.clave = %(tipo)s", "tipo", f.tipo)
    add("s.caso_id = %(caso)s", "caso", f.caso_id)
    add("s.departamento_id = %(depto)s", "depto", f.departamento_id)
    add("s.solicitante_id = %(solicitante)s", "solicitante", f.solicitante_id)
    add("s.agencia_id = %(agencia)s", "agencia", f.agencia_id)
    if estados is not None:
        cond.append(sql.SQL("s.estado = ANY(%(estados)s::estado_solicitud[])"))
        p["estados"] = list(estados)
    return sql.SQL(" WHERE ") + sql.SQL(" AND ").join(cond), p


def _q(conn: Connection, select: str, f: Filtro, estados, resto: str = "") -> list[dict]:
    where, p = armar_filtro(f, estados)
    return fetch_all(conn, sql.SQL(select) + _BASE + where + sql.SQL(resto), p)


def _mes() -> str:
    return "to_char(date_trunc('month', s.creado_en AT TIME ZONE 'America/Tijuana'), 'YYYY-MM')"


def indicadores(conn: Connection, f: Filtro, estados) -> dict:
    rows = _q(conn, """
        SELECT count(*) AS solicitudes, COALESCE(sum(s.costo_total), 0) AS costo_total,
               round(avg(s.costo_total), 2) AS promedio, count(DISTINCT s.solicitante_id) AS solicitantes,
               count(*) FILTER (WHERE s.origen_dato = 'jotform') AS historicas,
               min(s.creado_en) AS primera, max(s.creado_en) AS ultima
    """, f, estados)
    return rows[0]


def por_estado(conn: Connection, f: Filtro) -> list[dict]:
    return _q(conn, "SELECT s.estado, count(*) AS solicitudes, COALESCE(sum(s.costo_total), 0) AS monto",
              f, None, " GROUP BY s.estado")


def por_mes(conn: Connection, f: Filtro, estados) -> list[dict]:
    return _q(conn, f"SELECT {_mes()} AS mes, count(*) AS solicitudes, COALESCE(sum(s.costo_total), 0) AS monto",
              f, estados, " GROUP BY 1 ORDER BY 1")


def por_agencia(conn: Connection, f: Filtro, estados) -> list[dict]:
    return _q(conn, """SELECT COALESCE(a.nombre, 'Sin agencia') AS agencia, count(*) AS solicitudes,
                              COALESCE(sum(s.costo_total), 0) AS monto""",
              f, estados, " GROUP BY 1 ORDER BY solicitudes DESC, 1")


def cortesias(conn: Connection, f: Filtro, estados) -> list[dict]:
    return _q(conn, f"""SELECT c.subtipo, {_mes()} AS mes, count(*) AS cantidad, COALESCE(sum(s.costo_total), 0) AS monto""",
              f, estados, " AND t.clave = 'CORTESIA' GROUP BY 1, 2 ORDER BY 2, 1")


def internas(conn: Connection, f: Filtro, estados) -> list[dict]:
    return _q(conn, """SELECT c.subtipo, COALESCE(d.nombre, 'Sin departamento') AS departamento,
                              count(*) AS cantidad, COALESCE(sum(s.costo_total), 0) AS monto""",
              f, estados, " AND t.clave = 'FACT_OI' GROUP BY 1, 2 ORDER BY monto DESC, 1, 2")


def abiertas(conn: Connection, f: Filtro) -> list[dict]:
    """Tabla de control: lo que sigue abierto, con días hábiles desde que se envió y el paso actual."""
    return _q(conn, """
        SELECT s.id, s.folio, s.estado, s.cliente_nombre, s.costo_total, s.enviado_en,
               t.nombre AS tipo, c.subtipo, u.nombre AS solicitante, a.nombre AS agencia,
               fn_dias_habiles(s.enviado_en, now()) AS dias,
               (SELECT p.nombre FROM solicitud_paso p
                 WHERE p.solicitud_id = s.id AND p.estado = 'pendiente' ORDER BY p.orden LIMIT 1) AS paso
    """, f, ABIERTOS, " ORDER BY s.enviado_en NULLS LAST LIMIT 200")


def exportar(conn: Connection, f: Filtro, estados) -> list[dict]:
    """Columnas de la pestaña Datos: Fecha, Solicitante, Cliente, Tipo, Costo, Agencia, Estatus (+ folio y departamento)."""
    return _q(conn, """
        SELECT (s.creado_en AT TIME ZONE 'America/Tijuana')::date AS fecha, s.folio, u.nombre AS solicitante,
               s.cliente_nombre AS cliente, t.nombre || COALESCE(' · ' || c.subtipo, '') AS tipo,
               s.costo_total AS costo, a.nombre AS agencia, d.nombre AS departamento, s.estado,
               s.origen_dato
    """, f, estados, " ORDER BY s.creado_en DESC, s.id DESC")


def opciones(conn: Connection, marca: int | None) -> dict:
    return {
        "tipos": fetch_all(conn, "SELECT clave AS id, nombre FROM tipo_solicitud ORDER BY nombre"),
        "casos": fetch_all(conn, """
            SELECT c.id, t.clave AS tipo, COALESCE(c.subtipo, t.nombre) AS nombre, c.activo
              FROM caso_solicitud c JOIN tipo_solicitud t ON t.id = c.tipo_id
             ORDER BY t.nombre, c.subtipo NULLS FIRST"""),
        "departamentos": fetch_all(conn, "SELECT id, nombre FROM departamento ORDER BY nombre"),
        "agencias": fetch_all(conn, "SELECT id, nombre FROM agencia ORDER BY nombre"),
        "solicitantes": fetch_all(conn, """
            SELECT DISTINCT u.id, u.nombre, u.activo
              FROM solicitud s JOIN usuario u ON u.id = s.solicitante_id
             WHERE s.estado <> 'borrador' AND (%(m)s::smallint IS NULL OR s.marca_id = %(m)s)
             ORDER BY u.nombre""", {"m": marca}),
        "semaforo": fetch_one(conn, """
            SELECT max(valor::int) FILTER (WHERE clave = 'semaforo_amarillo_dias') AS amarillo,
                   max(valor::int) FILTER (WHERE clave = 'semaforo_rojo_dias') AS rojo
              FROM parametro WHERE clave LIKE 'semaforo_%'"""),
    }
