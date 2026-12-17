-- =====================================================================
-- 15 · Ajustes del formulario contra Jotform (dic 2026)
-- · Lavado y Avalúo también llevan VIN (antes eran la excepción).
-- · "Quién otorgó" sale de los dos casos de Mazda Care: quien autoriza
--   ya queda en la ruta de aprobación. La columna otorgado_por se queda
--   para el histórico.
-- · Las solicitudes ya enviadas no cambian; un borrador o una devuelta
--   de Lavado o Avalúo pedirá el VIN al enviarse.
-- =====================================================================
SET search_path TO vistori;

UPDATE caso_solicitud
   SET requiere_vin = true
 WHERE clave IN ('CORT_LAVADO', 'OI_AVALUO');

DELETE FROM caso_campo
 WHERE campo = 'otorgado_por'
   AND caso_id IN (SELECT id FROM caso_solicitud WHERE clave IN ('CORT_MAZDA_CARE', 'OI_MAZDA_CARE'));

DO $$
BEGIN
  IF (SELECT count(*) FROM caso_solicitud WHERE clave IN ('CORT_LAVADO', 'OI_AVALUO') AND requiere_vin) <> 2 THEN
    RAISE EXCEPTION 'No se encontraron los casos de Lavado y Avalúo.';
  END IF;
END $$;
