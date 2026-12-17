-- =====================================================================
-- 07 · Fase 2: captura de solicitudes
-- Reglas del formulario ("Mazda Vistori: reglas de negocio y plan de
-- acción", sección Reglas del formulario, validaciones 1–10).
-- =====================================================================
SET search_path TO vistori;

-- ---------------------------------------------------------------------
-- Validación 7: archivos PDF o imagen "con tamaño máximo definido".
-- ---------------------------------------------------------------------
INSERT INTO parametro (clave, valor, nombre, unidad, minimo, maximo, descripcion)
VALUES ('archivo_max_mb', '10', 'Tamaño máximo de archivo', 'MB', 1, 25,
        'Peso máximo de cada archivo adjunto (PDF, JPG, PNG o WEBP).');

-- ---------------------------------------------------------------------
-- La solicitud guarda el año del modelo para Avalúo en texto libre
-- (marca_modelo_anio) y el cliente como texto hasta que llegue la API de
-- clientes y VIN por marca. Límite de largo para los textos libres.
-- ---------------------------------------------------------------------
ALTER TABLE solicitud
  ADD CONSTRAINT chk_textos_largo CHECK (
        coalesce(length(cliente_nombre), 0)    <= 160
    AND coalesce(length(motivo), 0)            <= 2000
    AND coalesce(length(color), 0)             <= 40
    AND coalesce(length(refaccion), 0)         <= 200
    AND coalesce(length(otorgado_por), 0)      <= 120
    AND coalesce(length(marca_modelo_anio), 0) <= 120
    AND coalesce(length(folio_mazda_care), 0)  <= 10
    AND coalesce(length(link_clear_mechanic), 0) <= 500
    AND coalesce(length(numero_orden), 0)      <= 20
  ),
  -- Validación 2: el costo lleva dos decimales y es mayor que 0 (Lavado admite 0)
  ADD CONSTRAINT chk_costo_decimales CHECK (costo_total IS NULL OR costo_total = round(costo_total, 2));

ALTER TABLE solicitud_accesorio
  ADD CONSTRAINT chk_accesorio_largo CHECK (length(accesorio) <= 160);

-- ---------------------------------------------------------------------
-- Validación 10: aviso (sin bloquear) de posibles duplicados por VIN.
-- Misma unidad y mismo caso dentro de la ventana de días del parámetro.
-- ---------------------------------------------------------------------
CREATE INDEX ix_solicitud_vin_caso ON solicitud (vin, caso_id, creado_en) WHERE vin IS NOT NULL;

CREATE FUNCTION fn_posibles_duplicados(p_solicitud bigint)
RETURNS TABLE (id bigint, folio text, estado estado_solicitud, creado_en timestamptz, solicitante text)
LANGUAGE sql STABLE AS $$
  SELECT o.id, o.folio, o.estado, o.creado_en, u.nombre
    FROM solicitud s
    JOIN solicitud o ON o.vin = s.vin AND o.caso_id = s.caso_id AND o.id <> s.id
    JOIN usuario u   ON u.id = o.solicitante_id
   WHERE s.id = p_solicitud
     AND s.vin IS NOT NULL
     AND o.estado NOT IN ('borrador', 'cancelada')
     AND o.creado_en >= now() - make_interval(days => (SELECT valor::int FROM parametro WHERE clave = 'dias_duplicado'))
   ORDER BY o.creado_en DESC
$$;

-- ---------------------------------------------------------------------
-- Una solicitud de traslado no puede ir y venir de la misma plaza; el
-- CHECK ya existe (chk_origen_destino). Fecha de instalación no anterior a
-- la solicitud: chk_fecha_instalacion. VIN y número de orden: CHECK en 01.
-- ---------------------------------------------------------------------
