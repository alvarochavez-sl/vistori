-- =====================================================================
-- 06 · Volumen histórico por caso
-- Respuestas del formulario Jotform de ago 2025 a dic 2026, según la tabla
-- "Catálogo de solicitudes" del documento de reglas. Sirve para priorizar
-- la preparación hasta que la Fase 5 importe las solicitudes reales.
-- NULL = el documento dice "pocas" o no da monto.
-- =====================================================================
SET search_path TO vistori;

ALTER TABLE caso_solicitud
  ADD COLUMN hist_solicitudes integer CHECK (hist_solicitudes >= 0),
  ADD COLUMN hist_monto       numeric(14,2) CHECK (hist_monto >= 0);

UPDATE caso_solicitud c
   SET hist_solicitudes = v.solicitudes, hist_monto = v.monto
  FROM (VALUES
    ('ACC_VENTA',        361,   715344),
    ('CORT_TRASLADO',    139,   304000),
    ('CORT_DESCUENTO',   129,  2617270),
    ('CORT_ACCESORIOS',   67,    69123),
    ('CORT_REFACCION',    33,    46750),
    ('CORT_SERVICIO',     32,   198150),
    ('CORT_GARANTIA',     21,   111231),
    ('CORT_MAZDA_CARE',   19,    57918),
    ('CORT_LAVADO',     NULL,        0),
    ('OI_AVALUO',        298,   125764),
    ('OI_MAZDA_CARE',    149,   387477),
    ('OI_REFACCION',      58,    46738),
    ('OI_POSTVENTA',      48,    96691),
    ('OI_MANO_OBRA',      28,    48100),
    ('OI_SERVICIO_AN',    26,    35392),
    ('OI_ACCESORIOS',      3,        0),
    ('OI_DIAGNOSTICO',  NULL,     NULL),
    ('OI_OTROS',           6,     NULL),
    ('TRASLADO',          94,  1345200)
  ) AS v(clave, solicitudes, monto)
 WHERE c.clave = v.clave;
