-- =====================================================================
-- 16 · Orden de Detalle como el formulario de Jotform
-- El motivo va primero en cada caso (Cliente · VIN · Motivo · …); el
-- resto conserva su orden. El departamento y el costo los acomoda el
-- formulario según el caso (ver ordenDetalle en Formulario.tsx).
-- Lavado ya no pide costo: se guarda en 0.
-- =====================================================================
SET search_path TO vistori;

UPDATE caso_campo SET orden = 0 WHERE campo = 'motivo';

UPDATE solicitud s
   SET costo_total = 0
  FROM caso_solicitud c
 WHERE c.id = s.caso_id AND c.permite_costo_cero
   AND s.estado IN ('borrador', 'devuelta') AND s.costo_total IS DISTINCT FROM 0;
