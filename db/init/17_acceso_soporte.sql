-- =====================================================================
-- Acceso local con usuario y contraseña (alterno a Google, también en
-- producción). Lo usa una cuenta de soporte/administración para entrar
-- cuando Google no está disponible. El usuario y la contraseña se
-- definen en .env (SOPORTE_USUARIO / SOPORTE_CLAVE); al arrancar la API
-- se crea o actualiza aquí la cuenta superusuario con esos datos.
-- Si esas variables quedan vacías, el acceso local queda apagado.
-- =====================================================================
SET search_path TO vistori;

ALTER TABLE usuario
  ADD COLUMN usuario_acceso text UNIQUE,   -- nombre de acceso para el login local (alterno a Google)
  ADD COLUMN clave_hash     text;          -- hash scrypt de la contraseña; NULL = sin acceso local

COMMENT ON COLUMN usuario.usuario_acceso IS 'Nombre de acceso del login local con contraseña (alterno a Google). NULL = sólo Google.';
COMMENT ON COLUMN usuario.clave_hash    IS 'Hash scrypt de la contraseña del acceso local (scrypt$sal$hash). NULL = sin contraseña.';
