-- =====================================================================
-- 09 · Motor de aprobación (Fase 3)
-- Reglas del documento "reglas de negocio y plan de acción":
--   · roles 2 y cond. 8: nadie aprueba su propia solicitud; si el solicitante
--     es titular del paso, lo cubre su suplente;
--   · cond. 2 (decisión Fase 0): en Refacciones firman todos los titulares;
--   · cond. 3–5: rechazar y devolver exigen comentario; aprobar no;
--     devolver reinicia en el nivel 1 al reenviar;
--   · cond. 9: X días hábiles sin respuesta → recordatorio; Y → escala al suplente;
--   · notificaciones: cada cambio avisa a quien debe actuar y al solicitante.
-- =====================================================================
SET search_path TO vistori;

-- ---------------------------------------------------------------------
-- Estado del paso: recordatorio y escalamiento
-- ---------------------------------------------------------------------
ALTER TABLE solicitud_paso
  ADD COLUMN recordado_en timestamptz,
  ADD COLUMN escalado_en  timestamptz;

CREATE INDEX ix_solicitud_paso_pendiente ON solicitud_paso (estado, tipo) WHERE estado = 'pendiente';

-- ---------------------------------------------------------------------
-- Firmas de un paso que piden a todos los titulares (requiere_todos).
-- en_nombre_de = el titular cuya firma cuenta; usuario_id = quien firmó
-- (él mismo o su suplente).
-- ---------------------------------------------------------------------
CREATE TABLE solicitud_paso_firma (
  paso_id      bigint  NOT NULL REFERENCES solicitud_paso(id) ON DELETE CASCADE,
  en_nombre_de integer NOT NULL REFERENCES usuario(id),
  usuario_id   integer NOT NULL REFERENCES usuario(id),
  comentario   text CHECK (char_length(comentario) <= 1000),
  firmado_en   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (paso_id, en_nombre_de)
);

-- ---------------------------------------------------------------------
-- Avisos: quién provocó el aviso, de qué paso, leído y reintentos de correo
-- ---------------------------------------------------------------------
ALTER TABLE notificacion
  ADD COLUMN actor_id   integer REFERENCES usuario(id),
  ADD COLUMN paso_id    bigint REFERENCES solicitud_paso(id) ON DELETE SET NULL,
  ADD COLUMN comentario text,
  ADD COLUMN leido_en   timestamptz,
  ADD COLUMN intentos   smallint NOT NULL DEFAULT 0;

CREATE INDEX ix_notificacion_usuario ON notificacion (usuario_id, creado_en DESC);
CREATE INDEX ix_notificacion_por_enviar ON notificacion (id) WHERE enviado_en IS NULL;

-- Garantía Extendida y Mazda Care avisan a la lista AVISO_GMC al aprobarse
ALTER TABLE caso_solicitud ADD COLUMN avisa_gmc boolean NOT NULL DEFAULT false;
UPDATE caso_solicitud SET avisa_gmc = true
 WHERE clave IN ('CORT_GARANTIA', 'CORT_MAZDA_CARE', 'OI_MAZDA_CARE');

-- ---------------------------------------------------------------------
-- Días hábiles (lunes a viernes) entre dos momentos, sin contar el día de inicio.
-- Llega el lunes: martes = 1, miércoles = 2. Las tres agencias están en Baja California.
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_dias_habiles(p_desde timestamptz, p_hasta timestamptz DEFAULT now())
RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT count(*)::int
    FROM generate_series((p_desde AT TIME ZONE 'America/Tijuana')::date + 1,
                         (p_hasta AT TIME ZONE 'America/Tijuana')::date, interval '1 day') d
   WHERE extract(isodow FROM d) < 6
$$;

-- ---------------------------------------------------------------------
-- Quién responde un paso.
--   titular   · tiene el rol (y la agencia, si aplica), está activo y no es el solicitante
--   propia    · el titular es el solicitante: lo cubre su suplente
--   inactivo  · el titular está dado de baja: lo cubre su suplente
--   escalado  · pasaron Y días hábiles: el suplente también lo puede resolver
-- Todos deben ser de la marca de la solicitud (o superusuarios sin marca).
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_responsables_paso(p_paso bigint)
RETURNS TABLE (usuario_id integer, en_nombre_de integer, via text) LANGUAGE sql STABLE AS $$
  WITH p AS (
    SELECT sp.rol_id, sp.escalado_en, s.solicitante_id, s.agencia_id, s.marca_id
      FROM solicitud_paso sp JOIN solicitud s ON s.id = sp.solicitud_id
     WHERE sp.id = p_paso
  ), tit AS (
    SELECT ur.usuario_id, ur.suplente_id, u.activo, p.solicitante_id, p.escalado_en, p.marca_id
      FROM p
      JOIN usuario_rol ur ON ur.rol_id = p.rol_id
                         AND (ur.agencia_id IS NULL OR p.agencia_id IS NULL OR ur.agencia_id = p.agencia_id)
      JOIN usuario u ON u.id = ur.usuario_id
     WHERE u.marca_id IS NULL OR p.marca_id IS NULL OR u.marca_id = p.marca_id
  )
  SELECT t.usuario_id, t.usuario_id, 'titular'
    FROM tit t
   WHERE t.activo AND t.usuario_id <> t.solicitante_id
  UNION
  SELECT t.suplente_id, t.usuario_id,
         CASE WHEN t.usuario_id = t.solicitante_id THEN 'propia'
              WHEN NOT t.activo THEN 'inactivo'
              ELSE 'escalado' END
    FROM tit t
    JOIN usuario su ON su.id = t.suplente_id AND su.activo
   WHERE t.suplente_id <> t.solicitante_id
     AND (t.usuario_id = t.solicitante_id OR NOT t.activo OR t.escalado_en IS NOT NULL)
$$;

-- ---------------------------------------------------------------------
-- Un aviso. No avisa a quien hizo la acción (salvo el acuse de envío).
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_notificar(p_solicitud bigint, p_usuario integer, p_evento text, p_actor integer,
                             p_paso bigint DEFAULT NULL, p_comentario text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO notificacion (solicitud_id, usuario_id, evento, actor_id, paso_id, comentario)
  SELECT p_solicitud, p_usuario, p_evento, p_actor, p_paso, p_comentario
   WHERE p_usuario IS NOT NULL
     AND (p_usuario IS DISTINCT FROM p_actor OR p_evento = 'enviada')
     AND EXISTS (SELECT 1 FROM usuario WHERE id = p_usuario AND activo)
$$;

-- Avisa a quienes tienen un rol (por clave) en la agencia y marca de la solicitud
CREATE FUNCTION fn_notificar_rol(p_solicitud bigint, p_rol text, p_evento text, p_actor integer)
RETURNS void LANGUAGE sql AS $$
  SELECT fn_notificar(p_solicitud, x.usuario_id, p_evento, p_actor)
    FROM (SELECT DISTINCT ur.usuario_id
            FROM usuario_rol ur
            JOIN rol r ON r.id = ur.rol_id AND r.clave = p_rol
            JOIN usuario u ON u.id = ur.usuario_id
            JOIN solicitud s ON s.id = p_solicitud
           WHERE (ur.agencia_id IS NULL OR s.agencia_id IS NULL OR ur.agencia_id = s.agencia_id)
             AND (u.marca_id IS NULL OR s.marca_id IS NULL OR u.marca_id = s.marca_id)) x
$$;

-- ---------------------------------------------------------------------
-- Avanzar: activa el siguiente paso o cierra. Avisa al siguiente responsable,
-- al solicitante cuando se otorga la última aprobación, a AVISO_GMC si aplica
-- y a Caja al cerrar.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_avanzar(p_solicitud bigint, p_usuario integer) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_paso   solicitud_paso;
  v_hay    boolean;
  v_estado estado_solicitud;
  v_nuevo  estado_solicitud;
  v_sol    integer;
  v_gmc    boolean;
BEGIN
  SELECT s.estado, s.solicitante_id, c.avisa_gmc INTO v_estado, v_sol, v_gmc
    FROM solicitud s JOIN caso_solicitud c ON c.id = s.caso_id WHERE s.id = p_solicitud;

  SELECT * INTO v_paso FROM solicitud_paso
   WHERE solicitud_id = p_solicitud AND estado = 'en_espera'
   ORDER BY ronda DESC, orden LIMIT 1;
  v_hay := FOUND;

  -- ¿Se acaba de otorgar la última aprobación?
  IF v_estado = 'en_aprobacion' AND (NOT v_hay OR v_paso.tipo = 'cumplimiento')
     AND EXISTS (SELECT 1 FROM solicitud_paso
                  WHERE solicitud_id = p_solicitud AND estado = 'aprobado'
                    AND ronda = (SELECT max(ronda) FROM solicitud_paso WHERE solicitud_id = p_solicitud)) THEN
    PERFORM fn_notificar(p_solicitud, v_sol, 'aprobada', p_usuario);
    IF v_gmc THEN PERFORM fn_notificar_rol(p_solicitud, 'AVISO_GMC', 'aviso_gmc', p_usuario); END IF;
  END IF;

  IF NOT v_hay THEN
    UPDATE solicitud SET estado = 'cerrada', cerrado_en = now() WHERE id = p_solicitud;
    INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, accion)
    VALUES (p_solicitud, p_usuario, v_estado, 'cerrada', 'cerrar');
    PERFORM fn_notificar(p_solicitud, v_sol, 'cerrada', p_usuario);
    PERFORM fn_notificar_rol(p_solicitud, 'CAJA', 'cerrada', p_usuario);
    RETURN;
  END IF;

  UPDATE solicitud_paso
     SET estado = 'pendiente', asignado_en = now(), recordado_en = NULL, escalado_en = NULL
   WHERE id = v_paso.id;

  v_nuevo := CASE v_paso.tipo WHEN 'aprobacion' THEN 'en_aprobacion' ELSE 'en_cumplimiento' END;
  IF v_nuevo <> v_estado THEN
    UPDATE solicitud SET estado = v_nuevo WHERE id = p_solicitud;
    INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, paso_id, accion)
    VALUES (p_solicitud, p_usuario, v_estado, v_nuevo, v_paso.id, 'avanzar');
  END IF;

  PERFORM fn_notificar(p_solicitud, x.usuario_id, 'paso_pendiente', p_usuario, v_paso.id)
     FROM (SELECT DISTINCT r.usuario_id FROM fn_responsables_paso(v_paso.id) r) x;
END $$;

-- ---------------------------------------------------------------------
-- Enviar: igual que en 04, más el acuse al solicitante
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_enviar_solicitud(p_solicitud bigint, p_usuario integer) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  s        solicitud;
  faltan   text[];
  v_ronda  smallint;
  v_limite numeric(12,2);
BEGIN
  SELECT * INTO s FROM solicitud WHERE id = p_solicitud FOR UPDATE;
  IF s.solicitante_id <> p_usuario THEN RAISE EXCEPTION 'Sólo quien la capturó puede enviarla.'; END IF;
  IF s.estado NOT IN ('borrador','devuelta') THEN
    RAISE EXCEPTION 'No se puede enviar una solicitud en estado %', s.estado;
  END IF;

  faltan := fn_campos_faltantes(p_solicitud);
  IF cardinality(faltan) > 0 THEN
    RAISE EXCEPTION 'Faltan campos obligatorios: %', array_to_string(faltan, ', ');
  END IF;

  SELECT valor::numeric INTO v_limite FROM parametro WHERE clave = 'monto_limite_gg';
  SELECT COALESCE(max(ronda), 0) + 1 INTO v_ronda FROM solicitud_paso WHERE solicitud_id = p_solicitud;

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
  PERFORM fn_notificar(p_solicitud, p_usuario, 'enviada', p_usuario);

  PERFORM fn_avanzar(p_solicitud, p_usuario);
END $$;

-- ---------------------------------------------------------------------
-- Resolver un paso: aprobar | rechazar | devolver | hecho
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_resolver_paso(p_paso bigint, p_usuario integer, p_accion text, p_comentario text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  p          solicitud_paso;
  s          solicitud;
  v_nombre   integer;
  v_todos    boolean;
  v_faltan   integer;
  v_estado   estado_solicitud;
BEGIN
  SELECT * INTO p FROM solicitud_paso WHERE id = p_paso FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El paso no existe.'; END IF;
  SELECT * INTO s FROM solicitud WHERE id = p.solicitud_id FOR UPDATE;
  p_comentario := NULLIF(trim(p_comentario), '');

  IF p.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'Este paso ya no está pendiente: alguien más lo resolvió.';
  END IF;
  IF s.solicitante_id = p_usuario THEN
    RAISE EXCEPTION 'No puedes resolver un paso de tu propia solicitud.';
  END IF;

  -- En nombre de quién: primero como titular, después como suplente de un titular que aún no firma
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

  -- Varios titulares que deben firmar todos: se registra la firma y se espera a los demás
  SELECT requiere_todos INTO v_todos FROM regla_paso WHERE id = p.regla_paso_id;
  IF p_accion = 'aprobar' AND v_todos THEN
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
         resuelto_por = p_usuario, resuelto_en = now(), comentario = p_comentario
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
  VALUES (s.id, p_usuario, s.estado, s.estado, p.id, p_accion, p_comentario);
  -- "Nivel aprobado" avisa al solicitante; la última aprobación la avisa fn_avanzar como 'aprobada'
  IF p_accion = 'hecho' OR EXISTS (
       SELECT 1 FROM solicitud_paso
        WHERE solicitud_id = s.id AND ronda = p.ronda AND estado = 'en_espera' AND tipo = 'aprobacion') THEN
    PERFORM fn_notificar(s.id, s.solicitante_id, p_accion, p_usuario, p.id, p_comentario);
  END IF;

  PERFORM fn_avanzar(s.id, p_usuario);
END $$;

-- ---------------------------------------------------------------------
-- Cancelar: además avisa a quien la tenía pendiente
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_cancelar(p_solicitud bigint, p_usuario integer, p_comentario text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE s solicitud;
BEGIN
  SELECT * INTO s FROM solicitud WHERE id = p_solicitud FOR UPDATE;
  IF s.solicitante_id <> p_usuario THEN RAISE EXCEPTION 'Sólo quien la capturó puede cancelarla.'; END IF;
  IF s.estado NOT IN ('borrador','en_aprobacion','devuelta') THEN
    RAISE EXCEPTION 'No se puede cancelar en estado %', s.estado;
  END IF;

  PERFORM fn_notificar(p_solicitud, x.usuario_id, 'cancelada', p_usuario, x.paso_id, p_comentario)
     FROM (SELECT DISTINCT r.usuario_id, sp.id AS paso_id
             FROM solicitud_paso sp, fn_responsables_paso(sp.id) r
            WHERE sp.solicitud_id = p_solicitud AND sp.estado = 'pendiente') x;

  UPDATE solicitud_paso SET estado = 'omitido'
   WHERE solicitud_id = p_solicitud AND estado IN ('en_espera','pendiente');
  UPDATE solicitud SET estado = 'cancelada', cerrado_en = now() WHERE id = p_solicitud;
  INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, accion, comentario)
  VALUES (p_solicitud, p_usuario, s.estado, 'cancelada', 'cancelar', NULLIF(trim(p_comentario), ''));
END $$;

-- ---------------------------------------------------------------------
-- Recordatorios y escalamiento (lo corre la API cada cierto tiempo).
-- Sólo pasos de aprobación. A los X días hábiles, un recordatorio a quien lo tiene;
-- a los Y, el paso escala: el suplente de cada titular también lo puede resolver.
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_revisar_vencidos()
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
     WHERE p.estado = 'pendiente' AND p.tipo = 'aprobacion' AND s.estado = 'en_aprobacion'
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
