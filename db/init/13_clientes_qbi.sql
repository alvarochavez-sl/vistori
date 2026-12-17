-- 13 · Clientes desde el API de QBI
-- La solicitud guarda la cuenta del cliente en QBI (FMCUBI_PR.CUENTA) junto al nombre.
-- El nombre se sigue guardando como texto: es lo que se ve y lo que reporta, aunque QBI cambie.
-- Una cuenta vacía significa que el nombre se escribió a mano (cliente que no está en QBI o QBI sin servicio).

ALTER TABLE solicitud ADD COLUMN cliente_cuenta text;
ALTER TABLE solicitud ADD CONSTRAINT chk_cliente_cuenta CHECK (cliente_cuenta IS NULL OR cliente_cuenta ~ '^[A-Za-z0-9_-]{1,20}$');
CREATE INDEX ix_solicitud_cliente_cuenta ON solicitud (cliente_cuenta) WHERE cliente_cuenta IS NOT NULL;

COMMENT ON COLUMN solicitud.cliente_cuenta IS 'Cuenta del cliente en QBI; NULL si el nombre se capturó a mano';
