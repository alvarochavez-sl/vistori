"""SQL de certificados Mazda Care. La emisión y la validación viven en fn_emitir_certificado y
fn_validar_folio_mc (11_cumplimiento.sql)."""

from psycopg import Connection

from app.core.db import fetch_all, fetch_one

_SERVICIOS = """
COALESCE((SELECT json_agg(json_build_object(
                  'km', cs.km, 'consumido_por', cs.consumido_por, 'consumido_folio', so.folio,
                  'consumido_en', cs.consumido_en) ORDER BY cs.km)
            FROM certificado_servicio cs LEFT JOIN solicitud so ON so.id = cs.consumido_por
           WHERE cs.certificado_id = c.id), '[]'::json)
"""


def datos(conn: Connection, certificado_id: int) -> dict | None:
    """Todo lo que imprime el certificado y lo que muestra la app."""
    return fetch_one(
        conn,
        f"""
        SELECT c.id, c.folio, c.fecha_emision, c.creado_en, c.activo,
               c.cliente_nombres, c.cliente_ap_paterno, c.cliente_ap_materno,
               c.vin, c.numero_inventario, c.anio, c.km_inicio, c.tipo_aceite,
               m.nombre AS modelo, c.modelo_id,
               k.nombre AS concesionario_nombre, k.razon_social, k.rfc, k.direccion,
               u.nombre AS emitido_por,
               s.id AS solicitud_id, s.folio AS solicitud_folio, s.marca_id, s.agencia_id,
               a.nombre AS agencia,
               (SELECT ug.nombre FROM usuario_rol ur
                  JOIN rol r ON r.id = ur.rol_id AND r.clave = 'GG'
                  JOIN usuario ug ON ug.id = ur.usuario_id AND ug.activo
                 WHERE (ur.agencia_id IS NULL OR ur.agencia_id = s.agencia_id)
                   AND (ug.marca_id IS NULL OR ug.marca_id = s.marca_id)
                 ORDER BY ur.agencia_id NULLS LAST LIMIT 1) AS gerente_general,
               {_SERVICIOS} AS servicios
          FROM certificado_mazda_care c
          JOIN solicitud s ON s.id = c.solicitud_id
          JOIN modelo m ON m.id = c.modelo_id
          LEFT JOIN concesionario k ON k.id = c.concesionario_id
          LEFT JOIN agencia a ON a.id = s.agencia_id
          JOIN usuario u ON u.id = c.emitido_por
         WHERE c.id = %s
        """,
        (certificado_id,),
    )


def de_solicitud(conn: Connection, solicitud_id: int) -> int | None:
    row = fetch_one(conn, "SELECT id FROM certificado_mazda_care WHERE solicitud_id = %s", (solicitud_id,))
    return row["id"] if row else None


def listar(conn: Connection, marca: int | None, q: str | None, limite: int = 300) -> list[dict]:
    return fetch_all(
        conn,
        f"""
        SELECT c.id, c.folio, c.fecha_emision, c.activo, c.vin, c.anio,
               concat_ws(' ', c.cliente_nombres, c.cliente_ap_paterno, c.cliente_ap_materno) AS cliente,
               m.nombre AS modelo, a.nombre AS agencia, s.id AS solicitud_id, s.folio AS solicitud_folio,
               {_SERVICIOS} AS servicios
          FROM certificado_mazda_care c
          JOIN solicitud s ON s.id = c.solicitud_id
          JOIN modelo m ON m.id = c.modelo_id
          LEFT JOIN agencia a ON a.id = s.agencia_id
         WHERE (%(marca)s::smallint IS NULL OR s.marca_id = %(marca)s)
           AND (%(q)s::text IS NULL
                OR c.folio LIKE '%%' || %(q)s || '%%'
                OR c.vin ILIKE '%%' || %(q)s || '%%'
                OR concat_ws(' ', c.cliente_nombres, c.cliente_ap_paterno, c.cliente_ap_materno) ILIKE '%%' || %(q)s || '%%')
         ORDER BY c.folio DESC
         LIMIT %(lim)s
        """,
        {"marca": marca, "q": q, "lim": limite},
    )


def emitir(conn: Connection, solicitud_id: int, usuario_id: int, v: dict) -> int:
    row = fetch_one(
        conn,
        """
        SELECT fn_emitir_certificado(%(s)s, %(u)s, %(nombres)s, %(ap_paterno)s, %(ap_materno)s,
                                     %(modelo_id)s::smallint, %(anio)s::smallint, %(kms)s::int[],
                                     %(tipo_aceite)s::tipo_aceite, %(numero_inventario)s, %(km_inicio)s) AS id
        """,
        {"s": solicitud_id, "u": usuario_id, **v},
    )
    assert row
    return row["id"]


def pdf_guardado(conn: Connection, solicitud_id: int) -> dict | None:
    return fetch_one(
        conn,
        """
        SELECT id, ruta, nombre FROM solicitud_archivo
         WHERE solicitud_id = %s AND tipo = 'certificado_pdf'
         ORDER BY subido_en DESC LIMIT 1
        """,
        (solicitud_id,),
    )
