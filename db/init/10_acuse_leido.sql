-- =====================================================================
-- 10 · El acuse de envío se manda por correo, pero en la campana nace leído:
-- quien acaba de enviar no necesita que la app se lo avise.
-- =====================================================================
SET search_path TO vistori;

CREATE OR REPLACE FUNCTION fn_notificar(p_solicitud bigint, p_usuario integer, p_evento text, p_actor integer,
                                        p_paso bigint DEFAULT NULL, p_comentario text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO notificacion (solicitud_id, usuario_id, evento, actor_id, paso_id, comentario, leido_en)
  SELECT p_solicitud, p_usuario, p_evento, p_actor, p_paso, p_comentario,
         CASE WHEN p_evento = 'enviada' THEN now() END
   WHERE p_usuario IS NOT NULL
     AND (p_usuario IS DISTINCT FROM p_actor OR p_evento = 'enviada')
     AND EXISTS (SELECT 1 FROM usuario WHERE id = p_usuario AND activo)
$$;
