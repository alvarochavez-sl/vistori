-- Fuente: base_conocimiento/Mazda Vistori base de datos PostgreSQL.md (sin cambios)
SET search_path TO vistori;

-- Q1. Formulario: casos activos de un tipo y los campos que pide cada uno
SELECT c.clave, c.subtipo, c.pide_departamento, c.requiere_vin,
       array_agg(cc.campo ORDER BY cc.orden) FILTER (WHERE cc.campo IS NOT NULL) AS campos
  FROM caso_solicitud c
  JOIN tipo_solicitud t ON t.id = c.tipo_id
  LEFT JOIN caso_campo cc ON cc.caso_id = c.id
 WHERE t.clave = 'CORTESIA' AND c.activo
 GROUP BY c.id
 ORDER BY c.subtipo;

-- Q2. Aviso de posible duplicado (mismo VIN y caso en los últimos N días)
SELECT s.folio, s.estado, s.creado_en, u.nombre AS solicitante
  FROM solicitud s
  JOIN usuario u ON u.id = s.solicitante_id
 WHERE s.vin = '3MDDJBTV9SMS25014'
   AND s.caso_id = (SELECT id FROM caso_solicitud WHERE clave = 'CORT_DESCUENTO')
   AND s.estado NOT IN ('cancelada','rechazada')
   AND s.creado_en >= now() - make_interval(days => (SELECT valor::int FROM parametro WHERE clave = 'dias_duplicado'));

-- Q3. Bandeja de un aprobador: pasos pendientes de sus roles (o de quien suple),
--     nunca sus propias solicitudes
SELECT p.id AS paso_id, s.folio, t.nombre AS tipo, c.subtipo, s.cliente_nombre,
       s.costo_total, p.nombre AS paso, p.asignado_en,
       now() - p.asignado_en AS esperando
  FROM solicitud_paso p
  JOIN solicitud s      ON s.id = p.solicitud_id
  JOIN caso_solicitud c ON c.id = s.caso_id
  JOIN tipo_solicitud t ON t.id = c.tipo_id
 WHERE p.estado = 'pendiente'
   AND s.solicitante_id <> 2                       -- :usuario_id
   AND EXISTS (SELECT 1 FROM usuario_rol ur
                WHERE ur.rol_id = p.rol_id
                  AND (ur.usuario_id = 2 OR ur.suplente_id = 2)
                  AND (ur.agencia_id IS NULL OR ur.agencia_id = s.agencia_id))
 ORDER BY p.asignado_en;

-- Q4. "Mis solicitudes": estado y paso actual
SELECT s.folio, t.nombre AS tipo, c.subtipo, s.estado, s.costo_total, s.creado_en,
       (SELECT p.nombre FROM solicitud_paso p
         WHERE p.solicitud_id = s.id AND p.estado = 'pendiente') AS paso_actual
  FROM solicitud s
  JOIN caso_solicitud c ON c.id = s.caso_id
  JOIN tipo_solicitud t ON t.id = c.tipo_id
 WHERE s.solicitante_id = 1                        -- :usuario_id
 ORDER BY s.creado_en DESC;

-- Q5. Bitácora completa de una solicitud
SELECT h.creado_en, u.nombre, h.accion, h.estado_anterior, h.estado_nuevo, p.nombre AS paso, h.comentario
  FROM solicitud_historial h
  LEFT JOIN usuario u       ON u.id = h.usuario_id
  LEFT JOIN solicitud_paso p ON p.id = h.paso_id
 WHERE h.solicitud_id = 1                          -- :solicitud_id
 ORDER BY h.creado_en, h.id;

-- Q6. Recordatorios y escalamiento (lo corre un job diario; días hábiles = lun-vie)
WITH pend AS (
  SELECT p.*, s.folio, s.agencia_id,
         (SELECT count(*) FROM generate_series(p.asignado_en::date + 1, current_date, '1 day') d
           WHERE extract(isodow FROM d) < 6) AS dias_habiles
    FROM solicitud_paso p
    JOIN solicitud s ON s.id = p.solicitud_id
   WHERE p.estado = 'pendiente'
)
SELECT pend.folio, pend.nombre AS paso, pend.dias_habiles,
       CASE WHEN pend.dias_habiles >= (SELECT valor::int FROM parametro WHERE clave = 'dias_escalamiento') THEN 'escalar'
            WHEN pend.dias_habiles >= (SELECT valor::int FROM parametro WHERE clave = 'dias_recordatorio')  THEN 'recordar'
       END AS accion
  FROM pend
 WHERE pend.dias_habiles >= (SELECT valor::int FROM parametro WHERE clave = 'dias_recordatorio');

-- Q7. Dashboard: indicadores (solicitudes, costo total, promedio, solicitantes)
--     por defecto cuenta sólo en_cumplimiento y cerradas
SELECT count(*)                          AS solicitudes,
       COALESCE(sum(costo_total), 0)     AS costo_total,
       round(avg(costo_total), 2)        AS promedio,
       count(DISTINCT solicitante_id)    AS solicitantes
  FROM solicitud
 WHERE estado IN ('en_cumplimiento','cerrada')
   AND creado_en >= date '2026-01-01' AND creado_en < date '2027-01-01';

-- Q8. Tendencia y monto por mes
SELECT date_trunc('month', creado_en)::date AS mes,
       count(*) AS solicitudes,
       sum(costo_total) AS monto
  FROM solicitud
 WHERE estado IN ('en_cumplimiento','cerrada')
 GROUP BY 1 ORDER BY 1;

-- Q9. Cortesías por subtipo y mes (equivale a la pestaña "Cortesías Vistori")
SELECT c.subtipo,
       to_char(s.creado_en, 'YYYY-MM') AS mes,
       count(*) AS cantidad,
       sum(s.costo_total) AS monto
  FROM solicitud s
  JOIN caso_solicitud c ON c.id = s.caso_id
  JOIN tipo_solicitud t ON t.id = c.tipo_id AND t.clave = 'CORTESIA'
 WHERE s.estado IN ('en_cumplimiento','cerrada')
 GROUP BY c.subtipo, mes
 ORDER BY mes, c.subtipo;

-- Q10. Órdenes internas por subtipo y departamento de cargo
SELECT c.subtipo, d.nombre AS departamento, count(*) AS cantidad, sum(s.costo_total) AS monto
  FROM solicitud s
  JOIN caso_solicitud c ON c.id = s.caso_id
  JOIN tipo_solicitud t ON t.id = c.tipo_id AND t.clave = 'FACT_OI'
  LEFT JOIN departamento d ON d.id = s.departamento_id
 WHERE s.estado IN ('en_cumplimiento','cerrada')
 GROUP BY c.subtipo, d.nombre
 ORDER BY monto DESC NULLS LAST;

-- Q11. Solicitudes por agencia
SELECT a.nombre AS agencia, count(*) AS solicitudes, sum(s.costo_total) AS monto
  FROM solicitud s
  LEFT JOIN agencia a ON a.id = s.agencia_id
 GROUP BY a.nombre ORDER BY solicitudes DESC;

-- Q12. Semáforo: tiempo en aprobación de lo que sigue abierto
SELECT s.folio, s.estado, now() - s.enviado_en AS abierta_hace,
       CASE WHEN now() - s.enviado_en <= interval '2 days' THEN 'verde'
            WHEN now() - s.enviado_en <= interval '5 days' THEN 'amarillo'
            ELSE 'rojo' END AS semaforo
  FROM solicitud s
 WHERE s.estado IN ('en_aprobacion','en_cumplimiento')
 ORDER BY abierta_hace DESC;

-- Q13. Exportación (columnas de la pestaña "Datos")
SELECT s.creado_en::date AS "Fecha", u.nombre AS "Solicitante", s.cliente_nombre AS "Cliente",
       t.nombre || COALESCE(' · ' || c.subtipo, '') AS "Tipo",
       s.costo_total AS "Costo", a.nombre AS "Agencia", s.estado AS "Estatus"
  FROM solicitud s
  JOIN usuario u        ON u.id = s.solicitante_id
  JOIN caso_solicitud c ON c.id = s.caso_id
  JOIN tipo_solicitud t ON t.id = c.tipo_id
  LEFT JOIN agencia a   ON a.id = s.agencia_id
 ORDER BY s.creado_en DESC;

-- Q14. Validar folio Mazda Care al facturar un servicio:
--      el folio existe, es del mismo VIN, incluye el km y no se ha consumido
SELECT cs.certificado_id, cs.km, cs.consumido_por IS NULL AS disponible
  FROM certificado_mazda_care cm
  JOIN certificado_servicio cs ON cs.certificado_id = cm.id
  JOIN solicitud s  ON s.id = 3                    -- :solicitud OI_MAZDA_CARE
  JOIN servicio_km k ON k.id = s.servicio_km_id
 WHERE cm.activo
   AND cm.folio = s.folio_mazda_care
   AND cm.vin = s.vin
   AND cs.km = k.km;

-- Q15. Consumir el servicio (en la misma transacción que cierra la orden interna)
UPDATE certificado_servicio cs
   SET consumido_por = s.id, consumido_en = now()
  FROM solicitud s, certificado_mazda_care cm, servicio_km k
 WHERE s.id = 3                                    -- :solicitud
   AND cm.id = cs.certificado_id AND cm.folio = s.folio_mazda_care AND cm.vin = s.vin AND cm.activo
   AND k.id = s.servicio_km_id AND cs.km = k.km
   AND cs.consumido_por IS NULL
RETURNING cs.certificado_id, cs.km;
