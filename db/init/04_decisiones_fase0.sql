-- =====================================================================
-- 04 · Decisiones de la Fase 0
-- Aplica las respuestas escritas en "Mazda Vistori: reglas de negocio y plan
-- de acción" (sección Inconsistencias y decisiones pendientes) sobre la
-- semilla 03, que traía la versión propuesta.
-- =====================================================================
SET search_path TO vistori;

-- ---------------------------------------------------------------------
-- Límite de monto: lo define el negocio en el módulo administrativo.
-- Antes la regla copiaba el valor del parámetro al cargar la semilla; ahora
-- la regla solo dice "usa el límite" y el envío lee el parámetro vigente.
-- ---------------------------------------------------------------------
ALTER TABLE regla_paso ADD COLUMN usa_limite_monto boolean NOT NULL DEFAULT false;

UPDATE regla_paso SET usa_limite_monto = true, monto_minimo = NULL
 WHERE monto_minimo IS NOT NULL;

CREATE OR REPLACE FUNCTION fn_enviar_solicitud(p_solicitud bigint, p_usuario integer) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  s        solicitud;
  faltan   text[];
  v_ronda  smallint;
  v_limite numeric(12,2);
BEGIN
  SELECT * INTO s FROM solicitud WHERE id = p_solicitud FOR UPDATE;
  IF s.solicitante_id <> p_usuario THEN RAISE EXCEPTION 'Sólo el solicitante puede enviar'; END IF;
  IF s.estado NOT IN ('borrador','devuelta') THEN
    RAISE EXCEPTION 'No se puede enviar una solicitud en estado %', s.estado;
  END IF;

  faltan := fn_campos_faltantes(p_solicitud);
  IF cardinality(faltan) > 0 THEN
    RAISE EXCEPTION 'Faltan campos obligatorios: %', array_to_string(faltan, ', ');
  END IF;

  SELECT valor::numeric INTO v_limite FROM parametro WHERE clave = 'monto_limite_gg';
  SELECT COALESCE(max(ronda), 0) + 1 INTO v_ronda FROM solicitud_paso WHERE solicitud_id = p_solicitud;

  -- copia la matriz vigente; un paso por monto aplica sólo si el costo rebasa el límite
  INSERT INTO solicitud_paso (solicitud_id, regla_paso_id, ronda, orden, tipo, nombre, rol_id, estado)
  SELECT p_solicitud, rp.id, v_ronda, rp.orden, rp.tipo, rp.nombre, rp.rol_id,
         CASE WHEN (rp.usa_limite_monto AND s.costo_total <= v_limite)
                OR (rp.monto_minimo IS NOT NULL AND s.costo_total <= rp.monto_minimo)
              THEN 'omitido'::estado_paso ELSE 'en_espera'::estado_paso END
    FROM regla_paso rp
   WHERE rp.caso_id = s.caso_id AND rp.activo
   ORDER BY rp.orden;

  IF NOT FOUND THEN RAISE EXCEPTION 'El caso % no tiene reglas de flujo', s.caso_id; END IF;

  UPDATE solicitud SET estado = 'en_aprobacion', enviado_en = now() WHERE id = p_solicitud;
  INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, accion)
  VALUES (p_solicitud, p_usuario, s.estado, 'en_aprobacion', 'enviar');

  PERFORM fn_avanzar(p_solicitud, p_usuario);
END $$;

-- ---------------------------------------------------------------------
-- Refacciones con 2 aprobadores: firman ambos.
-- (fn_resolver_paso aprende a esperar todas las firmas en la Fase 3.)
-- ---------------------------------------------------------------------
UPDATE regla_paso SET requiere_todos = true
 WHERE caso_id = (SELECT id FROM caso_solicitud WHERE clave = 'ACC_VENTA')
   AND tipo = 'aprobacion'
   AND rol_id = (SELECT id FROM rol WHERE clave = 'REFACCIONES');

-- ---------------------------------------------------------------------
-- Servicios Postventa nivel 2: respuesta "gerente general".
-- ---------------------------------------------------------------------
UPDATE regla_paso
   SET rol_id = (SELECT id FROM rol WHERE clave = 'GG'), nombre = 'Aprobación GG'
 WHERE caso_id = (SELECT id FROM caso_solicitud WHERE clave = 'OI_POSTVENTA')
   AND orden = 2;

-- ---------------------------------------------------------------------
-- Servicio AN nivel 2: "es dirección general de marca".
-- ---------------------------------------------------------------------
UPDATE rol SET nombre = 'Dirección General de Marca' WHERE clave = 'DIRECCION';

-- ---------------------------------------------------------------------
-- Lista de 4 destinatarios de Garantía Extendida y Mazda Care: por confirmar.
-- Se modela como rol para que el administrador la llene sin tocar código.
-- ---------------------------------------------------------------------
INSERT INTO rol (clave, nombre) VALUES ('AVISO_GMC', 'Avisos de Garantía Extendida y Mazda Care');

-- ---------------------------------------------------------------------
-- Parámetros: saber cuáles siguen con el valor de ejemplo.
-- ---------------------------------------------------------------------
ALTER TABLE parametro
  ADD COLUMN nombre         text,
  ADD COLUMN unidad         text,
  ADD COLUMN minimo         numeric,
  ADD COLUMN maximo         numeric,
  ADD COLUMN confirmado     boolean NOT NULL DEFAULT false,
  ADD COLUMN actualizado_en timestamptz,
  ADD COLUMN actualizado_por integer REFERENCES usuario(id);

UPDATE parametro SET nombre = 'Límite de monto para GG', unidad = 'MXN', minimo = 1, maximo = 10000000,
       descripcion = 'Cortesías y descuentos con costo total mayor a este monto suman la aprobación de Dirección.'
 WHERE clave = 'monto_limite_gg';
UPDATE parametro SET nombre = 'Recordatorio', unidad = 'días hábiles', minimo = 1, maximo = 30,
       descripcion = 'Días hábiles sin respuesta antes de recordar al aprobador.'
 WHERE clave = 'dias_recordatorio';
UPDATE parametro SET nombre = 'Escalamiento al suplente', unidad = 'días hábiles', minimo = 1, maximo = 60,
       descripcion = 'Días hábiles sin respuesta antes de pasar el paso al suplente.'
 WHERE clave = 'dias_escalamiento';
UPDATE parametro SET nombre = 'Largo mínimo del motivo', unidad = 'caracteres', minimo = 3, maximo = 200,
       descripcion = 'Evita motivos como "n/a" o "ok".'
 WHERE clave = 'motivo_min_caracteres';
UPDATE parametro SET nombre = 'Ventana de posibles duplicados', unidad = 'días', minimo = 1, maximo = 365,
       descripcion = 'Avisa (sin bloquear) si el mismo VIN ya tiene una solicitud del mismo caso en este periodo.',
       confirmado = true          -- 30 días lo fija el documento de reglas
 WHERE clave = 'dias_duplicado';

ALTER TABLE parametro ALTER COLUMN nombre SET NOT NULL;
