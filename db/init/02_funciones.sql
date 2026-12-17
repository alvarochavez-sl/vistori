-- Fuente: base_conocimiento/Mazda Vistori base de datos PostgreSQL.md (sin cambios)
SET search_path TO vistori;

-- ---------------------------------------------------------------------
-- actualizado_en automático
-- ---------------------------------------------------------------------
CREATE FUNCTION trg_touch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.actualizado_en := now(); RETURN NEW; END $$;

CREATE TRIGGER solicitud_touch BEFORE UPDATE ON solicitud
FOR EACH ROW EXECUTE FUNCTION trg_touch();

-- ---------------------------------------------------------------------
-- Total de accesorios = suma de renglones (no se captura a mano)
-- ---------------------------------------------------------------------
CREATE FUNCTION trg_recalcular_total() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_id bigint := COALESCE(NEW.solicitud_id, OLD.solicitud_id);
BEGIN
  UPDATE solicitud s
     SET costo_total = (SELECT COALESCE(sum(costo),0) FROM solicitud_accesorio WHERE solicitud_id = v_id)
   WHERE s.id = v_id
     AND EXISTS (SELECT 1 FROM caso_solicitud c WHERE c.id = s.caso_id AND c.calcula_total);
  RETURN NULL;
END $$;

CREATE TRIGGER accesorio_total AFTER INSERT OR UPDATE OR DELETE ON solicitud_accesorio
FOR EACH ROW EXECUTE FUNCTION trg_recalcular_total();

-- ---------------------------------------------------------------------
-- Sólo se edita en borrador o devuelta
-- ---------------------------------------------------------------------
CREATE FUNCTION trg_bloquear_edicion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.estado NOT IN ('borrador','devuelta')
     AND (NEW.caso_id, NEW.cliente_nombre, NEW.vin, NEW.costo_total, NEW.motivo, NEW.departamento_id)
         IS DISTINCT FROM
         (OLD.caso_id, OLD.cliente_nombre, OLD.vin, OLD.costo_total, OLD.motivo, OLD.departamento_id)
     AND current_setting('vistori.migracion', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'La solicitud % está en estado % y no se puede editar', OLD.folio, OLD.estado;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER solicitud_bloqueo BEFORE UPDATE ON solicitud
FOR EACH ROW EXECUTE FUNCTION trg_bloquear_edicion();

-- ---------------------------------------------------------------------
-- Validación de campos obligatorios según caso_campo
-- Devuelve la lista de campos faltantes (vacía = válida)
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_campos_faltantes(p_solicitud bigint) RETURNS text[] LANGUAGE plpgsql AS $$
DECLARE
  s        solicitud;
  c        caso_solicitud;
  r        record;
  faltan   text[] := '{}';
  v_json   jsonb;
BEGIN
  SELECT * INTO s FROM solicitud WHERE id = p_solicitud;
  SELECT * INTO c FROM caso_solicitud WHERE id = s.caso_id;
  v_json := to_jsonb(s);

  IF s.cliente_nombre IS NULL OR trim(s.cliente_nombre) = '' THEN faltan := faltan || 'cliente_nombre'; END IF;
  IF c.requiere_vin AND s.vin IS NULL THEN faltan := faltan || 'vin'; END IF;
  IF c.pide_departamento AND s.departamento_id IS NULL THEN faltan := faltan || 'departamento_id'; END IF;
  IF s.costo_total IS NULL OR (s.costo_total = 0 AND NOT c.permite_costo_cero) THEN
    faltan := faltan || 'costo_total';
  END IF;

  FOR r IN SELECT campo FROM caso_campo WHERE caso_id = c.id AND obligatorio LOOP
    IF r.campo = 'accesorios' THEN
      IF NOT EXISTS (SELECT 1 FROM solicitud_accesorio WHERE solicitud_id = s.id) THEN
        faltan := faltan || r.campo;
      END IF;
    ELSIF r.campo LIKE 'archivo:%' THEN
      IF NOT EXISTS (SELECT 1 FROM solicitud_archivo
                      WHERE solicitud_id = s.id AND tipo = split_part(r.campo, ':', 2)::tipo_archivo) THEN
        faltan := faltan || r.campo;
      END IF;
    ELSIF r.campo = 'motivo' THEN
      IF s.motivo IS NULL OR length(trim(s.motivo)) < (SELECT valor::int FROM parametro WHERE clave = 'motivo_min_caracteres') THEN
        faltan := faltan || r.campo;
      END IF;
    ELSIF v_json ->> r.campo IS NULL OR trim(v_json ->> r.campo) = '' THEN
      faltan := faltan || r.campo;
    END IF;
  END LOOP;

  RETURN faltan;
END $$;

-- ---------------------------------------------------------------------
-- Activa el siguiente paso en espera de la ronda; si no hay, cierra
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_avanzar(p_solicitud bigint, p_usuario integer) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_paso   solicitud_paso;
  v_estado estado_solicitud;
  v_nuevo  estado_solicitud;
BEGIN
  SELECT estado INTO v_estado FROM solicitud WHERE id = p_solicitud;

  SELECT * INTO v_paso FROM solicitud_paso
   WHERE solicitud_id = p_solicitud AND estado = 'en_espera'
   ORDER BY ronda DESC, orden LIMIT 1;

  IF NOT FOUND THEN
    UPDATE solicitud SET estado = 'cerrada', cerrado_en = now() WHERE id = p_solicitud;
    INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, accion)
    VALUES (p_solicitud, p_usuario, v_estado, 'cerrada', 'cerrar');
    INSERT INTO notificacion (solicitud_id, usuario_id, evento)
    SELECT p_solicitud, solicitante_id, 'cerrada' FROM solicitud WHERE id = p_solicitud;
    RETURN;
  END IF;

  UPDATE solicitud_paso SET estado = 'pendiente', asignado_en = now() WHERE id = v_paso.id;

  v_nuevo := CASE v_paso.tipo WHEN 'aprobacion' THEN 'en_aprobacion' ELSE 'en_cumplimiento' END;
  IF v_nuevo <> v_estado THEN
    UPDATE solicitud SET estado = v_nuevo WHERE id = p_solicitud;
    INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, paso_id, accion)
    VALUES (p_solicitud, p_usuario, v_estado, v_nuevo, v_paso.id, 'avanzar');
  END IF;

  -- avisa a todos los que tienen el rol del paso (menos el solicitante)
  INSERT INTO notificacion (solicitud_id, usuario_id, evento)
  SELECT p_solicitud, ur.usuario_id, 'paso_pendiente'
    FROM usuario_rol ur
    JOIN usuario u ON u.id = ur.usuario_id AND u.activo
    JOIN solicitud s ON s.id = p_solicitud
   WHERE ur.rol_id = v_paso.rol_id
     AND ur.usuario_id <> s.solicitante_id
     AND (ur.agencia_id IS NULL OR ur.agencia_id = s.agencia_id);
END $$;

-- ---------------------------------------------------------------------
-- Enviar (o reenviar tras devolución): valida, arma los pasos y arranca
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_enviar_solicitud(p_solicitud bigint, p_usuario integer) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  s        solicitud;
  faltan   text[];
  v_ronda  smallint;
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

  SELECT COALESCE(max(ronda), 0) + 1 INTO v_ronda FROM solicitud_paso WHERE solicitud_id = p_solicitud;

  -- copia la matriz vigente; los pasos con monto_minimo sólo si se supera
  INSERT INTO solicitud_paso (solicitud_id, regla_paso_id, ronda, orden, tipo, nombre, rol_id, estado)
  SELECT p_solicitud, rp.id, v_ronda, rp.orden, rp.tipo, rp.nombre, rp.rol_id,
         CASE WHEN rp.monto_minimo IS NULL OR s.costo_total > rp.monto_minimo
              THEN 'en_espera'::estado_paso ELSE 'omitido'::estado_paso END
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
-- Resolver un paso: aprobar | rechazar | devolver | hecho
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_resolver_paso(p_paso bigint, p_usuario integer, p_accion text, p_comentario text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  p        solicitud_paso;
  s        solicitud;
  v_puede  boolean;
BEGIN
  SELECT * INTO p FROM solicitud_paso WHERE id = p_paso FOR UPDATE;
  SELECT * INTO s FROM solicitud WHERE id = p.solicitud_id FOR UPDATE;

  IF p.estado <> 'pendiente' THEN RAISE EXCEPTION 'El paso no está pendiente (%)', p.estado; END IF;
  IF s.solicitante_id = p_usuario THEN RAISE EXCEPTION 'No puedes resolver un paso de tu propia solicitud'; END IF;

  SELECT EXISTS (
    SELECT 1 FROM usuario_rol ur
     WHERE ur.rol_id = p.rol_id
       AND (ur.usuario_id = p_usuario OR ur.suplente_id = p_usuario)
       AND (ur.agencia_id IS NULL OR ur.agencia_id = s.agencia_id)
  ) INTO v_puede;
  IF NOT v_puede THEN RAISE EXCEPTION 'El usuario no tiene el rol del paso'; END IF;

  IF p_accion IN ('rechazar','devolver') AND (p_comentario IS NULL OR trim(p_comentario) = '') THEN
    RAISE EXCEPTION 'Rechazar o devolver exige comentario';
  END IF;
  IF p.tipo = 'cumplimiento' AND p_accion NOT IN ('hecho','rechazar') THEN
    RAISE EXCEPTION 'Un paso de cumplimiento sólo admite hecho o rechazar';
  END IF;
  IF p.tipo = 'aprobacion' AND p_accion NOT IN ('aprobar','rechazar','devolver') THEN
    RAISE EXCEPTION 'Acción % no válida para aprobación', p_accion;
  END IF;

  UPDATE solicitud_paso
     SET estado = CASE p_accion WHEN 'aprobar' THEN 'aprobado' WHEN 'hecho' THEN 'hecho'
                                WHEN 'rechazar' THEN 'rechazado' ELSE 'devuelto' END::estado_paso,
         resuelto_por = p_usuario, resuelto_en = now(), comentario = p_comentario
   WHERE id = p_paso;

  IF p_accion IN ('rechazar','devolver') THEN
    -- los pasos restantes de la ronda ya no aplican
    UPDATE solicitud_paso SET estado = 'omitido'
     WHERE solicitud_id = s.id AND ronda = p.ronda AND estado = 'en_espera';

    UPDATE solicitud
       SET estado = CASE p_accion WHEN 'rechazar' THEN 'rechazada' ELSE 'devuelta' END::estado_solicitud,
           cerrado_en = CASE WHEN p_accion = 'rechazar' THEN now() END
     WHERE id = s.id;

    INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, paso_id, accion, comentario)
    VALUES (s.id, p_usuario, s.estado,
            CASE p_accion WHEN 'rechazar' THEN 'rechazada' ELSE 'devuelta' END::estado_solicitud,
            p.id, p_accion, p_comentario);
    INSERT INTO notificacion (solicitud_id, usuario_id, evento) VALUES (s.id, s.solicitante_id, p_accion);
    RETURN;
  END IF;

  INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, paso_id, accion, comentario)
  VALUES (s.id, p_usuario, s.estado, s.estado, p.id, p_accion, p_comentario);
  INSERT INTO notificacion (solicitud_id, usuario_id, evento) VALUES (s.id, s.solicitante_id, p_accion);

  PERFORM fn_avanzar(s.id, p_usuario);
END $$;

-- ---------------------------------------------------------------------
-- Cancelar (sólo el solicitante, antes de la última aprobación)
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_cancelar(p_solicitud bigint, p_usuario integer, p_comentario text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE s solicitud;
BEGIN
  SELECT * INTO s FROM solicitud WHERE id = p_solicitud FOR UPDATE;
  IF s.solicitante_id <> p_usuario THEN RAISE EXCEPTION 'Sólo el solicitante puede cancelar'; END IF;
  IF s.estado NOT IN ('borrador','en_aprobacion','devuelta') THEN
    RAISE EXCEPTION 'No se puede cancelar en estado %', s.estado;
  END IF;
  UPDATE solicitud_paso SET estado = 'omitido'
   WHERE solicitud_id = p_solicitud AND estado IN ('en_espera','pendiente');
  UPDATE solicitud SET estado = 'cancelada', cerrado_en = now() WHERE id = p_solicitud;
  INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, accion, comentario)
  VALUES (p_solicitud, p_usuario, s.estado, 'cancelada', 'cancelar', p_comentario);
END $$;

-- ---------------------------------------------------------------------
-- Folio de certificado sin huecos (bloquea la fila del contador)
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_siguiente_folio(p_clave text) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE v integer;
BEGIN
  INSERT INTO folio_contador (clave) VALUES (p_clave) ON CONFLICT DO NOTHING;
  UPDATE folio_contador SET ultimo = ultimo + 1 WHERE clave = p_clave RETURNING ultimo INTO v;
  RETURN v;
END $$;

CREATE FUNCTION fn_emitir_certificado(
  p_solicitud bigint, p_usuario integer,
  p_nombres text, p_ap_paterno text, p_ap_materno text,
  p_modelo smallint, p_anio smallint, p_kms integer[], p_aceite tipo_aceite, p_inventario text DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  s     solicitud;
  v_id  bigint;
BEGIN
  SELECT * INTO s FROM solicitud WHERE id = p_solicitud;
  IF NOT EXISTS (SELECT 1 FROM caso_solicitud WHERE id = s.caso_id AND clave = 'CORT_MAZDA_CARE') THEN
    RAISE EXCEPTION 'La solicitud no es de Mazda Care';
  END IF;
  IF s.estado NOT IN ('en_cumplimiento','cerrada') THEN
    RAISE EXCEPTION 'La solicitud de Mazda Care no está aprobada';
  END IF;
  IF cardinality(p_kms) = 0 THEN RAISE EXCEPTION 'Marca al menos un servicio'; END IF;

  INSERT INTO certificado_mazda_care
    (folio, solicitud_id, cliente_nombres, cliente_ap_paterno, cliente_ap_materno,
     vin, numero_inventario, modelo_id, anio, tipo_aceite, emitido_por)
  VALUES (lpad(fn_siguiente_folio('MAZDA_CARE')::text, 4, '0'), p_solicitud,
          p_nombres, p_ap_paterno, p_ap_materno, s.vin, p_inventario, p_modelo, p_anio, p_aceite, p_usuario)
  RETURNING id INTO v_id;

  INSERT INTO certificado_servicio (certificado_id, km) SELECT v_id, unnest(p_kms);
  RETURN v_id;
END $$;
