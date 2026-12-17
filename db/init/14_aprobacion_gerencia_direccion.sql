-- =====================================================================
-- 14 · Nueva ruta de aprobación para solicitudes futuras
-- Todas las solicitudes pasan por Gerencia General y luego Dirección
-- General de Marca. Los pasos de cumplimiento conservan su orden y rol.
-- Las reglas anteriores quedan inactivas y sus pasos ya copiados a
-- solicitudes en curso conservan su ruta.
-- =====================================================================
SET search_path TO vistori;

UPDATE parametro
   SET nombre = 'Límite histórico de aprobación',
       descripcion = 'Se conserva por compatibilidad; las solicitudes nuevas pasan por Gerencia General y Dirección General de Marca sin depender del monto.',
       confirmado = true
 WHERE clave = 'monto_limite_gg';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM rol WHERE clave = 'GG')
     OR NOT EXISTS (SELECT 1 FROM rol WHERE clave = 'DIRECCION') THEN
    RAISE EXCEPTION 'Faltan los roles GG o DIRECCION para construir la nueva ruta.';
  END IF;
END $$;

CREATE TEMP TABLE ruta_cumplimiento_fase13 ON COMMIT DROP AS
SELECT rp.caso_id, rp.orden, rp.tipo, rp.nombre, rp.rol_id, rp.monto_minimo,
       rp.requiere_todos, rp.usa_limite_monto, rp.referencia_etiqueta, rp.emite_certificado
  FROM regla_paso rp
 WHERE rp.activo AND rp.tipo = 'cumplimiento';

UPDATE regla_paso rp
   SET activo = false,
       orden = rp.orden + 1000
  FROM caso_solicitud c
 WHERE rp.caso_id = c.id;

INSERT INTO regla_paso
  (caso_id, orden, tipo, nombre, rol_id, monto_minimo, requiere_todos, activo, usa_limite_monto)
SELECT c.id, v.desplazamiento::smallint,
       'aprobacion'::tipo_paso, v.nombre, r.id, NULL, false, true, false
  FROM caso_solicitud c
 CROSS JOIN (VALUES
   (1, 'Aprobación Gerencia General', 'GG'),
   (2, 'Aprobación Dirección General de Marca', 'DIRECCION')
 ) AS v(desplazamiento, nombre, rol_clave)
  JOIN rol r ON r.clave = v.rol_clave;

WITH cumplimiento AS (
  SELECT p.*,
         row_number() OVER (PARTITION BY p.caso_id ORDER BY p.orden, p.nombre)::integer AS secuencia
    FROM ruta_cumplimiento_fase13 p
)
INSERT INTO regla_paso
  (caso_id, orden, tipo, nombre, rol_id, monto_minimo, requiere_todos, activo,
   usa_limite_monto, referencia_etiqueta, emite_certificado)
SELECT p.caso_id, (2 + p.secuencia)::smallint, p.tipo, p.nombre, p.rol_id,
       p.monto_minimo, p.requiere_todos, true, p.usa_limite_monto,
       p.referencia_etiqueta, p.emite_certificado
  FROM cumplimiento p
  JOIN caso_solicitud c ON c.id = p.caso_id;

DO $$
BEGIN
  IF EXISTS (
    SELECT c.id
      FROM caso_solicitud c
     WHERE (SELECT count(*) FROM regla_paso rp
             WHERE rp.caso_id = c.id AND rp.activo AND rp.tipo = 'aprobacion') <> 2
  ) THEN
    RAISE EXCEPTION 'No se pudo asignar exactamente dos aprobaciones a cada caso.';
  END IF;

  IF EXISTS (
    SELECT c.id
      FROM caso_solicitud c
     WHERE (SELECT array_agg(r.clave ORDER BY rp.orden)
              FROM regla_paso rp JOIN rol r ON r.id = rp.rol_id
             WHERE rp.caso_id = c.id AND rp.activo AND rp.tipo = 'aprobacion')
           IS DISTINCT FROM ARRAY['GG', 'DIRECCION']::text[]
  ) THEN
    RAISE EXCEPTION 'La secuencia de aprobación no es Gerencia General seguida por Dirección.';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM regla_paso rp
     WHERE rp.activo AND rp.tipo = 'cumplimiento'
       AND rp.orden <= 2
  ) THEN
    RAISE EXCEPTION 'Los pasos de cumplimiento deben quedar después de las dos aprobaciones.';
  END IF;
END $$;
