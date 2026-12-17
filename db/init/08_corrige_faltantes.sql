-- =====================================================================
-- 08 · Corrige fn_campos_faltantes (02_funciones.sql)
-- `faltan || 'vin'` con un literal sin tipo se interpreta como unión de dos
-- arreglos y falla ("malformed array literal"). Se fuerza el tipo text.
-- La lógica es la misma que en 02.
-- =====================================================================
SET search_path TO vistori;

CREATE OR REPLACE FUNCTION fn_campos_faltantes(p_solicitud bigint) RETURNS text[] LANGUAGE plpgsql AS $$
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

  IF s.cliente_nombre IS NULL OR trim(s.cliente_nombre) = '' THEN faltan := faltan || 'cliente_nombre'::text; END IF;
  IF c.requiere_vin AND s.vin IS NULL THEN faltan := faltan || 'vin'::text; END IF;
  IF c.pide_departamento AND s.departamento_id IS NULL THEN faltan := faltan || 'departamento_id'::text; END IF;
  IF s.costo_total IS NULL OR (s.costo_total = 0 AND NOT c.permite_costo_cero) THEN
    faltan := faltan || 'costo_total'::text;
  END IF;

  FOR r IN SELECT campo FROM caso_campo WHERE caso_id = c.id AND obligatorio ORDER BY orden LOOP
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
