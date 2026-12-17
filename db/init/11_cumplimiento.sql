-- =====================================================================
-- 11 · Cumplimiento y certificado Mazda Care (Fase 4)
--   · días hábiles de lunes a sábado, sin los días festivos del catálogo;
--   · los pasos de cumplimiento se marcan como hechos con una referencia
--     opcional (número de pedido, folio de factura...);
--   · el certificado Mazda Care se emite desde su paso de cumplimiento,
--     con folio consecutivo de 4 dígitos sin huecos;
--   · Facturación · Mazda Care valida el folio contra el certificado y
--     consume el servicio una sola vez (reglas del certificado 1–6).
-- =====================================================================
SET search_path TO vistori;

-- ---------------------------------------------------------------------
-- Días festivos (no cuentan como hábiles). Se administran en Catálogos.
-- Semilla: los obligatorios de la Ley Federal del Trabajo (art. 74).
-- ---------------------------------------------------------------------
CREATE TABLE dia_festivo (
  id      smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  fecha   date NOT NULL UNIQUE,
  nombre  text NOT NULL CHECK (char_length(nombre) BETWEEN 2 AND 80),
  activo  boolean NOT NULL DEFAULT true
);

INSERT INTO dia_festivo (fecha, nombre) VALUES
  ('2026-01-01', 'Año Nuevo'),
  ('2026-02-02', 'Día de la Constitución'),
  ('2026-03-16', 'Natalicio de Benito Juárez'),
  ('2026-05-01', 'Día del Trabajo'),
  ('2026-09-16', 'Día de la Independencia'),
  ('2026-11-16', 'Día de la Revolución'),
  ('2026-12-25', 'Navidad'),
  ('2027-01-01', 'Año Nuevo'),
  ('2027-02-01', 'Día de la Constitución'),
  ('2027-03-15', 'Natalicio de Benito Juárez'),
  ('2027-05-01', 'Día del Trabajo'),
  ('2027-09-16', 'Día de la Independencia'),
  ('2027-11-15', 'Día de la Revolución'),
  ('2027-12-25', 'Navidad'),
  ('2028-01-01', 'Año Nuevo'),
  ('2028-02-07', 'Día de la Constitución'),
  ('2028-03-20', 'Natalicio de Benito Juárez'),
  ('2028-05-01', 'Día del Trabajo'),
  ('2028-09-16', 'Día de la Independencia'),
  ('2028-11-20', 'Día de la Revolución'),
  ('2028-12-25', 'Navidad');

-- Días hábiles: lunes a sábado, menos los festivos activos. Sin contar el día de inicio.
CREATE OR REPLACE FUNCTION fn_dias_habiles(p_desde timestamptz, p_hasta timestamptz DEFAULT now())
RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT count(*)::int
    FROM generate_series((p_desde AT TIME ZONE 'America/Tijuana')::date + 1,
                         (p_hasta AT TIME ZONE 'America/Tijuana')::date, interval '1 day') d
   WHERE extract(isodow FROM d) < 7
     AND NOT EXISTS (SELECT 1 FROM dia_festivo f WHERE f.fecha = d::date AND f.activo)
$$;

UPDATE parametro SET descripcion = replace(descripcion, 'Días hábiles', 'Días hábiles (lunes a sábado, sin festivos)')
 WHERE clave IN ('dias_recordatorio', 'dias_escalamiento');

-- ---------------------------------------------------------------------
-- Cumplimiento: qué referencia pide cada paso y cuál emite el certificado
-- ---------------------------------------------------------------------
ALTER TABLE regla_paso
  ADD COLUMN referencia_etiqueta text,
  ADD COLUMN emite_certificado boolean NOT NULL DEFAULT false;

UPDATE regla_paso
   SET referencia_etiqueta = CASE
         WHEN nombre IN ('Pedido generado', 'Pedido Refacciones', 'Pedido y certificado') THEN 'Número de pedido'
         WHEN nombre = 'Accesorio instalado' THEN 'Orden de servicio'
         WHEN nombre IN ('Caja', 'Descuento aplicado') THEN 'Folio de factura'
       END
 WHERE tipo = 'cumplimiento';

UPDATE regla_paso SET emite_certificado = true
 WHERE tipo = 'cumplimiento'
   AND caso_id = (SELECT id FROM caso_solicitud WHERE clave = 'CORT_MAZDA_CARE');

ALTER TABLE solicitud_paso ADD COLUMN referencia text CHECK (char_length(referencia) <= 60);

-- Facturación · Mazda Care consume un servicio de un certificado
ALTER TABLE caso_solicitud ADD COLUMN valida_certificado boolean NOT NULL DEFAULT false;
UPDATE caso_solicitud SET valida_certificado = true WHERE clave = 'OI_MAZDA_CARE';

-- ---------------------------------------------------------------------
-- Resolver un paso: igual que en 09, más la referencia del cumplimiento
-- y el candado del certificado.
-- ---------------------------------------------------------------------
DROP FUNCTION fn_resolver_paso(bigint, integer, text, text);

CREATE FUNCTION fn_resolver_paso(p_paso bigint, p_usuario integer, p_accion text,
                                 p_comentario text DEFAULT NULL, p_referencia text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  p          solicitud_paso;
  s          solicitud;
  rp         regla_paso;
  v_nombre   integer;
  v_faltan   integer;
  v_estado   estado_solicitud;
BEGIN
  SELECT * INTO p FROM solicitud_paso WHERE id = p_paso FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El paso no existe.'; END IF;
  SELECT * INTO s FROM solicitud WHERE id = p.solicitud_id FOR UPDATE;
  SELECT * INTO rp FROM regla_paso WHERE id = p.regla_paso_id;
  p_comentario := NULLIF(trim(p_comentario), '');
  p_referencia := NULLIF(trim(p_referencia), '');

  IF p.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'Este paso ya no está pendiente: alguien más lo resolvió.';
  END IF;
  IF s.solicitante_id = p_usuario THEN
    RAISE EXCEPTION 'No puedes resolver un paso de tu propia solicitud.';
  END IF;

  SELECT r.en_nombre_de INTO v_nombre
    FROM fn_responsables_paso(p_paso) r
   WHERE r.usuario_id = p_usuario
     AND NOT EXISTS (SELECT 1 FROM solicitud_paso_firma f WHERE f.paso_id = p_paso AND f.en_nombre_de = r.en_nombre_de)
   ORDER BY (r.via = 'titular') DESC
   LIMIT 1;
  IF v_nombre IS NULL THEN
    IF EXISTS (SELECT 1 FROM fn_responsables_paso(p_paso) r WHERE r.usuario_id = p_usuario) THEN
      RAISE EXCEPTION 'Ya firmaste este paso; falta la firma de los demás titulares.';
    END IF;
    RAISE EXCEPTION 'Este paso no te toca.';
  END IF;

  IF p_accion IN ('rechazar','devolver') AND p_comentario IS NULL THEN
    RAISE EXCEPTION 'Escribe el motivo: quien capturó la solicitud lo verá.';
  END IF;
  IF p.tipo = 'cumplimiento' AND p_accion NOT IN ('hecho','rechazar') THEN
    RAISE EXCEPTION 'Un paso de cumplimiento sólo se marca como hecho o se rechaza.';
  END IF;
  IF p.tipo = 'aprobacion' AND p_accion NOT IN ('aprobar','rechazar','devolver') THEN
    RAISE EXCEPTION 'Acción % no válida para una aprobación.', p_accion;
  END IF;
  IF p_accion = 'hecho' AND rp.emite_certificado
     AND NOT EXISTS (SELECT 1 FROM certificado_mazda_care c WHERE c.solicitud_id = s.id AND c.activo) THEN
    RAISE EXCEPTION 'Emite el certificado Mazda Care antes de marcar este paso como hecho.';
  END IF;

  IF p_accion = 'aprobar' AND rp.requiere_todos THEN
    INSERT INTO solicitud_paso_firma (paso_id, en_nombre_de, usuario_id, comentario)
    VALUES (p_paso, v_nombre, p_usuario, p_comentario);

    SELECT count(*) INTO v_faltan
      FROM (SELECT DISTINCT r.en_nombre_de FROM fn_responsables_paso(p_paso) r) t
     WHERE NOT EXISTS (SELECT 1 FROM solicitud_paso_firma f WHERE f.paso_id = p_paso AND f.en_nombre_de = t.en_nombre_de);

    IF v_faltan > 0 THEN
      INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, paso_id, accion, comentario)
      VALUES (s.id, p_usuario, s.estado, s.estado, p.id, 'firmar', p_comentario);
      RETURN;
    END IF;
  END IF;

  UPDATE solicitud_paso
     SET estado = CASE p_accion WHEN 'aprobar' THEN 'aprobado' WHEN 'hecho' THEN 'hecho'
                                WHEN 'rechazar' THEN 'rechazado' ELSE 'devuelto' END::estado_paso,
         resuelto_por = p_usuario, resuelto_en = now(), comentario = p_comentario,
         referencia = CASE WHEN p_accion = 'hecho' THEN p_referencia END
   WHERE id = p_paso;

  IF p_accion IN ('rechazar','devolver') THEN
    UPDATE solicitud_paso SET estado = 'omitido'
     WHERE solicitud_id = s.id AND ronda = p.ronda AND estado = 'en_espera';

    v_estado := CASE p_accion WHEN 'rechazar' THEN 'rechazada' ELSE 'devuelta' END::estado_solicitud;
    UPDATE solicitud
       SET estado = v_estado, cerrado_en = CASE WHEN p_accion = 'rechazar' THEN now() END
     WHERE id = s.id;

    INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, paso_id, accion, comentario)
    VALUES (s.id, p_usuario, s.estado, v_estado, p.id, p_accion, p_comentario);
    PERFORM fn_notificar(s.id, s.solicitante_id, p_accion, p_usuario, p.id, p_comentario);
    RETURN;
  END IF;

  INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, paso_id, accion, comentario)
  VALUES (s.id, p_usuario, s.estado, s.estado, p.id, p_accion,
          CASE WHEN p_referencia IS NOT NULL
               THEN COALESCE(rp.referencia_etiqueta, 'Referencia') || ': ' || p_referencia
                    || COALESCE(' · ' || p_comentario, '')
               ELSE p_comentario END);
  IF p_accion = 'hecho' OR EXISTS (
       SELECT 1 FROM solicitud_paso
        WHERE solicitud_id = s.id AND ronda = p.ronda AND estado = 'en_espera' AND tipo = 'aprobacion') THEN
    PERFORM fn_notificar(s.id, s.solicitante_id, p_accion, p_usuario, p.id, p_comentario);
  END IF;

  PERFORM fn_avanzar(s.id, p_usuario);
END $$;

-- ---------------------------------------------------------------------
-- Recordatorio y escalamiento también para los pasos de cumplimiento
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_revisar_vencidos()
RETURNS TABLE (recordatorios integer, escalados integer) LANGUAGE plpgsql AS $$
DECLARE
  v_x   integer;
  v_y   integer;
  r     record;
  v_rec integer := 0;
  v_esc integer := 0;
BEGIN
  SELECT valor::int INTO v_x FROM parametro WHERE clave = 'dias_recordatorio';
  SELECT valor::int INTO v_y FROM parametro WHERE clave = 'dias_escalamiento';

  FOR r IN
    SELECT p.id, p.solicitud_id, p.recordado_en, p.escalado_en, s.estado,
           fn_dias_habiles(p.asignado_en) AS dias
      FROM solicitud_paso p JOIN solicitud s ON s.id = p.solicitud_id
     WHERE p.estado = 'pendiente' AND s.estado IN ('en_aprobacion', 'en_cumplimiento')
       AND p.asignado_en IS NOT NULL
       FOR UPDATE OF p SKIP LOCKED
  LOOP
    IF r.escalado_en IS NULL AND r.dias >= v_y THEN
      UPDATE solicitud_paso SET escalado_en = now() WHERE id = r.id;
      INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, paso_id, accion, comentario)
      VALUES (r.solicitud_id, NULL, r.estado, r.estado, r.id, 'escalar', r.dias || ' días hábiles sin respuesta');
      PERFORM fn_notificar(r.solicitud_id, x.usuario_id, 'escalado', NULL, r.id)
         FROM (SELECT DISTINCT f.usuario_id FROM fn_responsables_paso(r.id) f WHERE f.via = 'escalado') x;
      v_esc := v_esc + 1;
    ELSIF r.recordado_en IS NULL AND r.escalado_en IS NULL AND r.dias >= v_x THEN
      UPDATE solicitud_paso SET recordado_en = now() WHERE id = r.id;
      INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, paso_id, accion, comentario)
      VALUES (r.solicitud_id, NULL, r.estado, r.estado, r.id, 'recordar', r.dias || ' días hábiles sin respuesta');
      PERFORM fn_notificar(r.solicitud_id, x.usuario_id, 'recordatorio', NULL, r.id)
         FROM (SELECT DISTINCT f.usuario_id FROM fn_responsables_paso(r.id) f) x;
      v_rec := v_rec + 1;
    END IF;
  END LOOP;

  RETURN QUERY SELECT v_rec, v_esc;
END $$;

-- ---------------------------------------------------------------------
-- Certificado Mazda Care
-- ---------------------------------------------------------------------
ALTER TABLE certificado_mazda_care
  ADD COLUMN creado_en timestamptz NOT NULL DEFAULT now(),
  ADD CONSTRAINT chk_certificado_textos CHECK (
        char_length(cliente_nombres) BETWEEN 1 AND 80
    AND char_length(cliente_ap_paterno) BETWEEN 1 AND 60
    AND coalesce(char_length(cliente_ap_materno), 0) <= 60
    AND coalesce(char_length(numero_inventario), 0) <= 30
    AND char_length(km_inicio) BETWEEN 1 AND 20);

DROP FUNCTION fn_emitir_certificado(bigint, integer, text, text, text, smallint, smallint, integer[], tipo_aceite, text);

-- Sólo lo emite quien tiene el paso de cumplimiento que emite el certificado (regla 1),
-- con al menos un servicio (regla 2) y un VIN sin otro certificado activo (regla 3).
CREATE FUNCTION fn_emitir_certificado(
  p_solicitud bigint, p_usuario integer,
  p_nombres text, p_ap_paterno text, p_ap_materno text,
  p_modelo smallint, p_anio smallint, p_kms integer[], p_aceite tipo_aceite,
  p_inventario text DEFAULT NULL, p_km_inicio text DEFAULT 'Nuevo')
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  s       solicitud;
  v_paso  bigint;
  v_conc  smallint;
  v_otro  text;
  v_id    bigint;
  v_folio text;
BEGIN
  SELECT * INTO s FROM solicitud WHERE id = p_solicitud FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La solicitud no existe.'; END IF;

  SELECT sp.id INTO v_paso
    FROM solicitud_paso sp JOIN regla_paso rp ON rp.id = sp.regla_paso_id AND rp.emite_certificado
   WHERE sp.solicitud_id = s.id AND sp.estado = 'pendiente';
  IF v_paso IS NULL THEN
    RAISE EXCEPTION 'El certificado se emite cuando la solicitud de Mazda Care está aprobada y en su paso de pedido.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM fn_responsables_paso(v_paso) r WHERE r.usuario_id = p_usuario) THEN
    RAISE EXCEPTION 'Este paso no te toca.';
  END IF;
  IF EXISTS (SELECT 1 FROM certificado_mazda_care WHERE solicitud_id = s.id) THEN
    RAISE EXCEPTION 'Esta solicitud ya tiene su certificado.';
  END IF;

  IF s.vin IS NULL OR s.vin !~ '^[A-HJ-NPR-Z0-9]{17}$' THEN
    RAISE EXCEPTION 'El VIN de la solicitud no es válido.';
  END IF;
  SELECT folio INTO v_otro FROM certificado_mazda_care WHERE vin = s.vin AND activo;
  IF v_otro IS NOT NULL THEN
    RAISE EXCEPTION 'Este VIN ya tiene el certificado % activo.', v_otro;
  END IF;

  IF p_kms IS NULL OR cardinality(p_kms) = 0 THEN RAISE EXCEPTION 'Marca al menos un servicio.'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_kms) k WHERE k NOT IN (10000,20000,30000,40000,50000,60000,70000,80000)) THEN
    RAISE EXCEPTION 'Los servicios van de 10,000 a 80,000 km, de 10,000 en 10,000.';
  END IF;

  SELECT c.id INTO v_conc FROM concesionario c
   WHERE c.agencia_id = s.agencia_id AND c.marca_id = s.marca_id AND c.activo;
  IF v_conc IS NULL THEN
    RAISE EXCEPTION 'Falta registrar el concesionario de esta agencia y marca en Catálogos.';
  END IF;

  -- El contador queda bloqueado hasta el final de la transacción: sin huecos ni duplicados
  v_folio := lpad(fn_siguiente_folio('MAZDA_CARE')::text, 4, '0');

  INSERT INTO certificado_mazda_care
    (folio, solicitud_id, cliente_nombres, cliente_ap_paterno, cliente_ap_materno,
     vin, numero_inventario, modelo_id, anio, km_inicio, tipo_aceite, emitido_por, concesionario_id)
  VALUES (v_folio, s.id, trim(p_nombres), trim(p_ap_paterno), NULLIF(trim(p_ap_materno), ''),
          s.vin, NULLIF(trim(p_inventario), ''), p_modelo, p_anio, COALESCE(NULLIF(trim(p_km_inicio), ''), 'Nuevo'),
          p_aceite, p_usuario, v_conc)
  RETURNING id INTO v_id;

  INSERT INTO certificado_servicio (certificado_id, km) SELECT DISTINCT v_id, k FROM unnest(p_kms) k;

  INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, paso_id, accion, comentario)
  VALUES (s.id, p_usuario, s.estado, s.estado, v_paso, 'certificar', 'Folio ' || v_folio);
  PERFORM fn_notificar(s.id, s.solicitante_id, 'certificado', p_usuario, v_paso, 'Folio ' || v_folio);
  RETURN v_id;
END $$;

-- ---------------------------------------------------------------------
-- Facturación · Mazda Care: el folio debe existir, ser del mismo VIN y de la
-- misma agencia, incluir el servicio pedido y no haberse facturado (regla 5).
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_validar_folio_mc(p_solicitud bigint)
RETURNS TABLE (ok boolean, mensaje text, certificado_id bigint, km integer) LANGUAGE plpgsql STABLE AS $$
DECLARE
  s       solicitud;
  c       certificado_mazda_care;
  v_km    integer;
  v_srv   text;
  v_usado text;
  v_incl  text;
  v_folio text;
BEGIN
  SELECT * INTO s FROM solicitud WHERE id = p_solicitud;
  IF s.folio_mazda_care IS NULL THEN
    RETURN QUERY SELECT false, 'Falta el folio del certificado.', NULL::bigint, NULL::integer; RETURN;
  END IF;
  v_folio := lpad(s.folio_mazda_care, 4, '0');
  SELECT * INTO c FROM certificado_mazda_care WHERE folio = v_folio;
  IF NOT FOUND THEN
    RETURN QUERY SELECT false, format('No existe el certificado %s.', v_folio), NULL::bigint, NULL::integer; RETURN;
  END IF;
  IF NOT c.activo THEN
    RETURN QUERY SELECT false, format('El certificado %s está cancelado.', v_folio), c.id, NULL::integer; RETURN;
  END IF;
  IF s.vin IS NULL THEN
    RETURN QUERY SELECT false, 'Falta el VIN para comprobar el certificado.', c.id, NULL::integer; RETURN;
  END IF;
  IF c.vin <> s.vin THEN
    RETURN QUERY SELECT false, format('El certificado %s es de otro VIN (termina en %s).', v_folio, right(c.vin, 6)), c.id, NULL::integer; RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM concesionario k WHERE k.id = c.concesionario_id AND k.agencia_id = s.agencia_id) THEN
    RETURN QUERY SELECT false, format('El certificado %s se expidió en otra agencia; sólo vale donde se expidió.', v_folio), c.id, NULL::integer; RETURN;
  END IF;
  SELECT sk.km, sk.nombre INTO v_km, v_srv FROM servicio_km sk WHERE sk.id = s.servicio_km_id;
  IF v_km IS NULL THEN
    RETURN QUERY SELECT false, 'Falta el servicio que se factura.', c.id, NULL::integer; RETURN;
  END IF;
  SELECT string_agg((cs.km / 1000) || 'K', ', ' ORDER BY cs.km) INTO v_incl
    FROM certificado_servicio cs WHERE cs.certificado_id = c.id;
  IF NOT EXISTS (SELECT 1 FROM certificado_servicio cs WHERE cs.certificado_id = c.id AND cs.km = v_km) THEN
    RETURN QUERY SELECT false, format('El certificado %s no incluye el servicio de %s. Incluye: %s.', v_folio, v_srv, v_incl), c.id, v_km; RETURN;
  END IF;
  SELECT so.folio INTO v_usado
    FROM certificado_servicio cs JOIN solicitud so ON so.id = cs.consumido_por
   WHERE cs.certificado_id = c.id AND cs.km = v_km AND cs.consumido_por <> s.id;
  IF v_usado IS NOT NULL THEN
    RETURN QUERY SELECT false, format('El servicio de %s del certificado %s ya se facturó en %s.', v_srv, v_folio, v_usado), c.id, v_km; RETURN;
  END IF;
  RETURN QUERY SELECT true, format('Certificado %s: el servicio de %s está disponible.', v_folio, v_srv), c.id, v_km;
END $$;

-- Al enviar se aparta el servicio; si la solicitud se devuelve, rechaza o cancela, se libera.
CREATE FUNCTION trg_consumo_certificado() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v record;
BEGIN
  IF NEW.estado IN ('devuelta', 'rechazada', 'cancelada') THEN
    UPDATE certificado_servicio SET consumido_por = NULL, consumido_en = NULL WHERE consumido_por = NEW.id;
  ELSIF NEW.estado = 'en_aprobacion' AND OLD.estado IN ('borrador', 'devuelta')
        AND EXISTS (SELECT 1 FROM caso_solicitud c WHERE c.id = NEW.caso_id AND c.valida_certificado) THEN
    SELECT * INTO v FROM fn_validar_folio_mc(NEW.id);
    IF NOT v.ok THEN RAISE EXCEPTION '%', v.mensaje; END IF;
    UPDATE certificado_servicio SET consumido_por = NEW.id, consumido_en = now()
     WHERE certificado_id = v.certificado_id AND km = v.km;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER solicitud_consumo_certificado AFTER UPDATE OF estado ON solicitud
FOR EACH ROW WHEN (OLD.estado IS DISTINCT FROM NEW.estado)
EXECUTE FUNCTION trg_consumo_certificado();
