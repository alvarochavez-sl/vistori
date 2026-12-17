"""SQL de solicitudes. Sin reglas de negocio: eso vive en service.py y en las fn_* de la BD."""

from psycopg import Connection, sql

from app.core.db import fetch_all, fetch_one
from app.modules.solicitudes.schema import COLUMNAS


def caso(conn: Connection, caso_id: int) -> dict | None:
    return fetch_one(
        conn,
        """
        SELECT c.*, t.clave AS tipo_clave, t.nombre AS tipo,
               COALESCE((SELECT json_agg(json_build_object('campo', cc.campo, 'obligatorio', cc.obligatorio)
                                         ORDER BY cc.orden)
                           FROM caso_campo cc WHERE cc.caso_id = c.id), '[]'::json) AS campos
          FROM caso_solicitud c JOIN tipo_solicitud t ON t.id = c.tipo_id
         WHERE c.id = %s
        """,
        (caso_id,),
    )


def parametro(conn: Connection, clave: str) -> str | None:
    row = fetch_one(conn, "SELECT valor FROM parametro WHERE clave = %s", (clave,))
    return row["valor"] if row else None


def crear(conn: Connection, valores: dict) -> int:
    cols = list(valores)
    query = sql.SQL("INSERT INTO solicitud ({}) VALUES ({}) RETURNING id").format(
        sql.SQL(", ").join(map(sql.Identifier, cols)),
        sql.SQL(", ").join(sql.Placeholder(c) for c in cols),
    )
    row = fetch_one(conn, query, valores)
    assert row
    return row["id"]


def actualizar(conn: Connection, solicitud_id: int, valores: dict) -> None:
    if not valores:
        return
    assert set(valores) <= set(COLUMNAS)
    query = sql.SQL("UPDATE solicitud SET {} WHERE id = {}").format(
        sql.SQL(", ").join(sql.SQL("{} = {}").format(sql.Identifier(k), sql.Placeholder(k)) for k in valores),
        sql.Placeholder("_id"),
    )
    conn.execute(query, {**valores, "_id": solicitud_id})


def reemplazar_accesorios(conn: Connection, solicitud_id: int, accesorios: list[dict]) -> None:
    conn.execute("DELETE FROM solicitud_accesorio WHERE solicitud_id = %s", (solicitud_id,))
    for i, a in enumerate(accesorios, start=1):
        conn.execute(
            "INSERT INTO solicitud_accesorio (solicitud_id, renglon, accesorio, costo) VALUES (%s, %s, %s, %s)",
            (solicitud_id, i, a["accesorio"], a["costo"]),
        )
    # El trigger recalcula el total al insertar; si quedó vacío, el total vuelve a nulo
    if not accesorios:
        conn.execute(
            """
            UPDATE solicitud s SET costo_total = NULL
             WHERE s.id = %s AND EXISTS (SELECT 1 FROM caso_solicitud c WHERE c.id = s.caso_id AND c.calcula_total)
            """,
            (solicitud_id,),
        )


def historial(conn: Connection, solicitud_id: int, usuario_id: int, accion: str, anterior=None, nuevo=None, comentario=None) -> None:
    conn.execute(
        """
        INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, accion, comentario)
        VALUES (%s, %s, %s, %s, %s, %s)
        """,
        (solicitud_id, usuario_id, anterior, nuevo, accion, comentario),
    )


def base(conn: Connection, solicitud_id: int) -> dict | None:
    """La fila con lo necesario para decidir permisos."""
    return fetch_one(
        conn,
        """
        SELECT s.id, s.folio, s.estado, s.solicitante_id, s.marca_id, s.agencia_id, s.caso_id, s.creado_en,
               s.origen_id, s.destino_id, s.costo_total, c.valida_certificado
          FROM solicitud s JOIN caso_solicitud c ON c.id = s.caso_id WHERE s.id = %s
        """,
        (solicitud_id,),
    )


def participa(conn: Connection, solicitud_id: int, usuario_id: int) -> bool:
    """¿Tiene (o cubre como suplente) un rol de la ruta, o recibe el aviso de GMC de este caso?"""
    row = fetch_one(
        conn,
        """
        SELECT EXISTS (
          SELECT 1 FROM solicitud_paso p
            JOIN solicitud s ON s.id = p.solicitud_id
            JOIN usuario_rol ur ON ur.rol_id = p.rol_id
           WHERE p.solicitud_id = %(s)s
             AND (ur.usuario_id = %(u)s OR ur.suplente_id = %(u)s)
             AND (ur.agencia_id IS NULL OR ur.agencia_id = s.agencia_id)
        ) OR EXISTS (
          SELECT 1 FROM solicitud s
            JOIN caso_solicitud c ON c.id = s.caso_id AND c.avisa_gmc
            JOIN usuario_rol ur ON ur.usuario_id = %(u)s
            JOIN rol r ON r.id = ur.rol_id AND r.clave = 'AVISO_GMC'
           WHERE s.id = %(s)s AND s.estado IN ('en_cumplimiento', 'cerrada')
        ) AS ok
        """,
        {"s": solicitud_id, "u": usuario_id},
    )
    return bool(row and row["ok"])


# Paso vigente: el pendiente de la última ronda, con quién lo tiene
_PASO_ACTUAL = """
(SELECT json_build_object(
          'nombre', p.nombre, 'tipo', p.tipo, 'rol', r.nombre, 'desde', p.asignado_en,
          'personas', COALESCE((SELECT json_agg(DISTINCT u.nombre)
                                  FROM fn_responsables_paso(p.id) x JOIN usuario u ON u.id = x.usuario_id), '[]'::json))
   FROM solicitud_paso p JOIN rol r ON r.id = p.rol_id
  WHERE p.solicitud_id = s.id AND p.estado = 'pendiente'
  ORDER BY p.ronda DESC, p.orden LIMIT 1)
"""

_RONDA = "(SELECT max(ronda) FROM solicitud_paso WHERE solicitud_id = s.id)"


def listar(conn: Connection, *, solicitante: int | None, marca: int | None, limite: int = 500) -> list[dict]:
    return fetch_all(
        conn,
        f"""
        SELECT s.id, s.folio, s.estado, s.cliente_nombre, s.vin, s.costo_total,
               s.creado_en, s.enviado_en, s.actualizado_en, s.cerrado_en,
               c.clave AS caso_clave, c.subtipo, t.clave AS tipo_clave, t.nombre AS tipo,
               u.nombre AS solicitante, a.nombre AS agencia,
               {_PASO_ACTUAL} AS paso_actual,
               (SELECT count(*) FROM solicitud_paso p WHERE p.solicitud_id = s.id AND p.ronda = {_RONDA}
                   AND p.estado <> 'omitido') AS pasos_total,
               (SELECT count(*) FROM solicitud_paso p WHERE p.solicitud_id = s.id AND p.ronda = {_RONDA}
                   AND p.estado IN ('aprobado', 'hecho')) AS pasos_hechos,
               (SELECT json_build_object('accion', h.accion, 'usuario', hu.nombre, 'en', h.creado_en, 'comentario', h.comentario)
                  FROM solicitud_historial h LEFT JOIN usuario hu ON hu.id = h.usuario_id
                 WHERE h.solicitud_id = s.id ORDER BY h.creado_en DESC, h.id DESC LIMIT 1) AS ultima_accion
          FROM solicitud s
          JOIN caso_solicitud c ON c.id = s.caso_id
          JOIN tipo_solicitud t ON t.id = c.tipo_id
          JOIN usuario u ON u.id = s.solicitante_id
          LEFT JOIN agencia a ON a.id = s.agencia_id
         WHERE (%(sol)s::int IS NULL OR s.solicitante_id = %(sol)s)
           AND (%(marca)s::smallint IS NULL OR s.marca_id = %(marca)s)
           AND s.origen_dato = 'sistema'
         ORDER BY s.actualizado_en DESC
         LIMIT %(lim)s
        """,
        {"sol": solicitante, "marca": marca, "lim": limite},
    )


def detalle(conn: Connection, solicitud_id: int) -> dict | None:
    return fetch_one(
        conn,
        f"""
        SELECT s.*, c.clave AS caso_clave, c.subtipo, c.requiere_vin, c.pide_departamento, c.valida_certificado,
               c.permite_costo_cero, c.calcula_total, c.activo AS caso_activo,
               t.clave AS tipo_clave, t.nombre AS tipo,
               u.nombre AS solicitante, u.correo AS solicitante_correo,
               a.nombre AS agencia, mc.nombre AS marca,
               d.nombre AS departamento, mo.nombre AS modelo, v.nombre AS version,
               sk.nombre AS servicio_km, g.nombre AS garantia_tipo, td.nombre AS tipo_descuento,
               ao.nombre AS origen, ad.nombre AS destino,
               {_PASO_ACTUAL} AS paso_actual
          FROM solicitud s
          JOIN caso_solicitud c ON c.id = s.caso_id
          JOIN tipo_solicitud t ON t.id = c.tipo_id
          JOIN usuario u ON u.id = s.solicitante_id
          LEFT JOIN agencia a ON a.id = s.agencia_id
          LEFT JOIN marca mc ON mc.id = s.marca_id
          LEFT JOIN departamento d ON d.id = s.departamento_id
          LEFT JOIN modelo mo ON mo.id = s.modelo_id
          LEFT JOIN version_unidad v ON v.id = s.version_id
          LEFT JOIN servicio_km sk ON sk.id = s.servicio_km_id
          LEFT JOIN garantia_tipo g ON g.id = s.garantia_tipo_id
          LEFT JOIN tipo_descuento td ON td.id = s.tipo_descuento_id
          LEFT JOIN agencia ao ON ao.id = s.origen_id
          LEFT JOIN agencia ad ON ad.id = s.destino_id
         WHERE s.id = %s
        """,
        (solicitud_id,),
    )


def campos_caso(conn: Connection, caso_id: int) -> list[dict]:
    return fetch_all(
        conn, "SELECT campo, obligatorio FROM caso_campo WHERE caso_id = %s ORDER BY orden", (caso_id,)
    )


def accesorios(conn: Connection, solicitud_id: int) -> list[dict]:
    return fetch_all(
        conn,
        "SELECT renglon, accesorio, costo FROM solicitud_accesorio WHERE solicitud_id = %s ORDER BY renglon",
        (solicitud_id,),
    )


def archivos(conn: Connection, solicitud_id: int) -> list[dict]:
    return fetch_all(
        conn,
        """
        SELECT f.id, f.tipo, f.nombre, f.mime, f.bytes, f.subido_en, u.nombre AS subido_por
          FROM solicitud_archivo f JOIN usuario u ON u.id = f.subido_por
         WHERE f.solicitud_id = %s ORDER BY f.subido_en
        """,
        (solicitud_id,),
    )


def archivo(conn: Connection, archivo_id: int) -> dict | None:
    return fetch_one(conn, "SELECT * FROM solicitud_archivo WHERE id = %s", (archivo_id,))


def crear_archivo(conn: Connection, valores: dict) -> int:
    row = fetch_one(
        conn,
        """
        INSERT INTO solicitud_archivo (solicitud_id, tipo, nombre, ruta, mime, bytes, subido_por)
        VALUES (%(solicitud_id)s, %(tipo)s, %(nombre)s, %(ruta)s, %(mime)s, %(bytes)s, %(subido_por)s)
        RETURNING id
        """,
        valores,
    )
    assert row
    return row["id"]


def pasos(conn: Connection, solicitud_id: int) -> list[dict]:
    """Los pasos de la última ronda, con quién los resolvió, quién los tiene y sus firmas."""
    return fetch_all(
        conn,
        f"""
        SELECT p.id, p.ronda, p.orden, p.tipo, p.nombre, p.estado, p.asignado_en, p.resuelto_en, p.comentario,
               p.recordado_en, p.escalado_en, p.referencia, rp.referencia_etiqueta, rp.emite_certificado,
               r.clave AS rol, r.nombre AS rol_nombre, ru.nombre AS resuelto_por,
               rp.usa_limite_monto, rp.requiere_todos,
               COALESCE((SELECT json_agg(DISTINCT u.nombre)
                           FROM fn_responsables_paso(p.id) x JOIN usuario u ON u.id = x.usuario_id), '[]'::json) AS personas,
               COALESCE((SELECT json_agg(json_build_object(
                                  'titular', ut.nombre, 'firmo', uf.nombre, 'en', f.firmado_en, 'comentario', f.comentario)
                                  ORDER BY f.firmado_en)
                           FROM solicitud_paso_firma f
                           JOIN usuario ut ON ut.id = f.en_nombre_de
                           JOIN usuario uf ON uf.id = f.usuario_id
                          WHERE f.paso_id = p.id), '[]'::json) AS firmas,
               -- Firmas que faltan: el titular, o "suplente (por titular)" cuando el titular no puede firmar
               CASE WHEN rp.requiere_todos AND p.estado = 'pendiente' THEN
                 COALESCE((SELECT json_agg(q.txt ORDER BY q.txt) FROM (
                             SELECT CASE WHEN bool_or(x.via = 'titular') THEN ut.nombre
                                         ELSE string_agg(u.nombre, ' o ' ORDER BY u.nombre) || ' (por ' || ut.nombre || ')'
                                    END AS txt
                               FROM fn_responsables_paso(p.id) x
                               JOIN usuario ut ON ut.id = x.en_nombre_de
                               JOIN usuario u ON u.id = x.usuario_id
                              WHERE NOT EXISTS (SELECT 1 FROM solicitud_paso_firma f
                                                 WHERE f.paso_id = p.id AND f.en_nombre_de = x.en_nombre_de)
                              GROUP BY ut.nombre) q), '[]'::json)
               END AS faltan_firmas,
               CASE WHEN p.estado = 'pendiente' AND p.asignado_en IS NOT NULL
                    THEN fn_dias_habiles(p.asignado_en) END AS dias_habiles
          FROM solicitud_paso p
          JOIN solicitud s ON s.id = p.solicitud_id
          JOIN rol r ON r.id = p.rol_id
          JOIN regla_paso rp ON rp.id = p.regla_paso_id
          LEFT JOIN usuario ru ON ru.id = p.resuelto_por
         WHERE p.solicitud_id = %s AND p.ronda = {_RONDA}
         ORDER BY p.orden
        """,
        (solicitud_id,),
    )


def mi_paso(conn: Connection, solicitud_id: int, usuario_id: int) -> dict | None:
    """El paso pendiente que este usuario puede resolver ahora (y en nombre de quién)."""
    return fetch_one(
        conn,
        """
        SELECT p.id, p.nombre, p.tipo, rp.requiere_todos, rp.referencia_etiqueta, rp.emite_certificado,
               x.via, ut.nombre AS en_nombre_de
          FROM solicitud_paso p
          JOIN regla_paso rp ON rp.id = p.regla_paso_id
          JOIN solicitud s ON s.id = p.solicitud_id
          CROSS JOIN LATERAL (
            SELECT r.en_nombre_de, r.via FROM fn_responsables_paso(p.id) r
             WHERE r.usuario_id = %(u)s
               AND NOT EXISTS (SELECT 1 FROM solicitud_paso_firma f
                                WHERE f.paso_id = p.id AND f.en_nombre_de = r.en_nombre_de)
             ORDER BY (r.via = 'titular') DESC LIMIT 1) x
          JOIN usuario ut ON ut.id = x.en_nombre_de
         WHERE p.solicitud_id = %(s)s AND p.estado = 'pendiente'
           AND s.solicitante_id <> %(u)s
         LIMIT 1
        """,
        {"s": solicitud_id, "u": usuario_id},
    )


def ruta_prevista(conn: Connection, caso_id: int, agencia_id: int | None, solicitante_id: int) -> list[dict]:
    """La ruta que tomaría al enviarse hoy (para borradores y devueltas)."""
    return fetch_all(
        conn,
        """
        SELECT rp.orden, rp.tipo, rp.nombre, r.clave AS rol, r.nombre AS rol_nombre,
               rp.usa_limite_monto, rp.requiere_todos,
               COALESCE((SELECT json_agg(DISTINCT u.nombre)
                           FROM usuario_rol ur
                           JOIN usuario t ON t.id = ur.usuario_id
                           JOIN usuario u ON u.id = CASE WHEN ur.usuario_id = %(sol)s OR NOT t.activo
                                                         THEN ur.suplente_id ELSE ur.usuario_id END
                          WHERE ur.rol_id = rp.rol_id AND u.activo AND u.id <> %(sol)s
                            AND (ur.agencia_id IS NULL OR %(ag)s::smallint IS NULL OR ur.agencia_id = %(ag)s)
                            AND (t.marca_id IS NULL OR t.marca_id = (SELECT marca_id FROM usuario WHERE id = %(sol)s))
                        ), '[]'::json) AS personas
          FROM regla_paso rp JOIN rol r ON r.id = rp.rol_id
         WHERE rp.caso_id = %(caso)s AND rp.activo
         ORDER BY rp.orden
        """,
        {"caso": caso_id, "ag": agencia_id, "sol": solicitante_id},
    )


def historial_de(conn: Connection, solicitud_id: int) -> list[dict]:
    return fetch_all(
        conn,
        """
        SELECT h.id, h.accion, h.estado_anterior, h.estado_nuevo, h.comentario, h.creado_en,
               u.nombre AS usuario, p.nombre AS paso
          FROM solicitud_historial h
          LEFT JOIN usuario u ON u.id = h.usuario_id
          LEFT JOIN solicitud_paso p ON p.id = h.paso_id
         WHERE h.solicitud_id = %s
         ORDER BY h.creado_en, h.id
        """,
        (solicitud_id,),
    )


def faltantes(conn: Connection, solicitud_id: int) -> list[str]:
    row = fetch_one(conn, "SELECT fn_campos_faltantes(%s) AS f", (solicitud_id,))
    return list(row["f"] or []) if row else []


def duplicados(conn: Connection, solicitud_id: int) -> list[dict]:
    return fetch_all(conn, "SELECT * FROM fn_posibles_duplicados(%s)", (solicitud_id,))


def pertenece_a_marca(conn: Connection, tabla: str, registro_id: int, marca_id: int | None) -> bool:
    """¿El modelo (o lo que tenga marca_id) es de la marca de la solicitud?"""
    if marca_id is None:
        return True
    row = fetch_one(
        conn,
        sql.SQL("SELECT marca_id FROM {} WHERE id = %s").format(sql.Identifier(tabla)),
        (registro_id,),
    )
    return bool(row) and row["marca_id"] == marca_id


def activo(conn: Connection, tabla: str, registro_id: int) -> bool:
    row = fetch_one(
        conn, sql.SQL("SELECT activo FROM {} WHERE id = %s").format(sql.Identifier(tabla)), (registro_id,)
    )
    return bool(row and row["activo"])


def opciones(conn: Connection, marca: int | None) -> dict:
    def q(query: str, params=None):
        return fetch_all(conn, query, params)

    return {
        "modelos": q(
            """
            SELECT m.id, m.nombre, m.marca_id, ma.nombre AS marca FROM modelo m JOIN marca ma ON ma.id = m.marca_id
             WHERE m.activo AND (%(marca)s::smallint IS NULL OR m.marca_id = %(marca)s)
             ORDER BY ma.nombre, m.nombre
            """,
            {"marca": marca},
        ),
        "versiones": q("SELECT id, nombre FROM version_unidad WHERE activo ORDER BY id"),
        "servicios_km": q("SELECT id, nombre, km FROM servicio_km WHERE activo ORDER BY km"),
        "tipos_descuento": q("SELECT id, nombre FROM tipo_descuento WHERE activo ORDER BY nombre"),
        "garantias": q("SELECT id, nombre FROM garantia_tipo WHERE activo ORDER BY nombre"),
        "departamentos": q("SELECT id, nombre FROM departamento WHERE activo ORDER BY nombre"),
        "agencias": q("SELECT id, nombre FROM agencia WHERE activo ORDER BY nombre"),
        "marcas": q("SELECT id, nombre FROM marca WHERE activo ORDER BY nombre"),
    }


def validar_folio_mc(conn: Connection, solicitud_id: int) -> dict | None:
    return fetch_one(conn, "SELECT * FROM fn_validar_folio_mc(%s)", (solicitud_id,))


def certificado_de(conn: Connection, solicitud_id: int) -> dict | None:
    """El certificado que emitió esta solicitud (Cortesía · Mazda Care), si ya existe."""
    return fetch_one(
        conn,
        """
        SELECT c.id, c.folio, c.fecha_emision, c.activo,
               COALESCE((SELECT json_agg(json_build_object('km', cs.km, 'consumido_folio', so.folio) ORDER BY cs.km)
                           FROM certificado_servicio cs LEFT JOIN solicitud so ON so.id = cs.consumido_por
                          WHERE cs.certificado_id = c.id), '[]'::json) AS servicios
          FROM certificado_mazda_care c WHERE c.solicitud_id = %s
        """,
        (solicitud_id,),
    )
