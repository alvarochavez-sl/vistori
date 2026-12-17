-- =====================================================================
-- Acceso local (usuario/contraseña) para todos los usuarios existentes.
--
-- - usuario_acceso = el nombre actual del usuario (sin espacios sobrantes).
--   El login compara sin distinguir mayúsculas (lower(usuario_acceso)).
-- - Contraseña inicial común: "autopasion123", guardada como hash scrypt
--   (mismo formato y parámetros que app.auth.hash_clave: N=2^14, r=8,
--   p=1, dklen=32).
-- - Sólo toca usuarios que aún no tienen usuario_acceso; la cuenta de
--   soporte (que se gestiona desde .env) y cualquier otra con acceso ya
--   definido se respetan.
-- - Si dos nombres coincidieran (sin distinguir mayúsculas), entre sí o
--   con un usuario_acceso ya existente, al repetido se le agrega " (id)"
--   para no violar el UNIQUE.
-- =====================================================================
SET search_path TO vistori;

WITH candidatos AS (
  SELECT id,
         btrim(nombre) AS base,
         row_number() OVER (PARTITION BY lower(btrim(nombre)) ORDER BY id) AS n
    FROM usuario
   WHERE usuario_acceso IS NULL
)
UPDATE usuario u
   SET usuario_acceso = CASE
         WHEN c.n = 1 AND NOT EXISTS (
                SELECT 1 FROM usuario o
                 WHERE o.usuario_acceso IS NOT NULL
                   AND lower(o.usuario_acceso) = lower(c.base))
           THEN c.base
         ELSE c.base || ' (' || u.id || ')'
       END,
       clave_hash = 'scrypt$f19b59fb2f4d59257ca2707ca3213d7e$c8fb6aa306cf91482420fb900d4c023180e0a0631ef967e6a5285d294a9e06a4'
  FROM candidatos c
 WHERE u.id = c.id;
