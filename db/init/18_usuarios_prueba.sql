-- =====================================================================
-- Usuarios reales para pruebas en producción (al menos uno por rol).
-- Son las mismas personas que se usan en el entorno de pruebas
-- (db/dev/10_usuarios_dev.sql): nombres y correos reales de Grupo
-- Autopasión, agencia Mexicali (MXL), marca Mazda.
--
-- A diferencia del archivo de pruebas, esta migración vive en init/ y
-- por tanto se aplica también en producción. Es idempotente
-- (ON CONFLICT DO NOTHING): si un usuario o una asignación ya existen,
-- no se duplican.
--
-- Cobertura de roles:
--   GG, SERVICIO_AN, POSTVENTA .... Josefco Díaz
--   DIRECCION ..................... Francisco Stratta
--   ACC_INSTALADO ................. Jesús García
--   REFACCIONES ................... Mauricio Valtierra, Mario Aguilera
--   SOLICITANTE ................... varios
--   CAJA .......................... Caja Mazda (cuenta operativa genérica)
--   AVISO_GMC ..................... Josefco Díaz
--   ADMIN ......................... lo asegura el bootstrap con el correo
--                                   de BOOTSTRAP_ADMIN_EMAILS al arrancar.
-- =====================================================================
SET search_path TO vistori;

INSERT INTO usuario (nombre, correo, agencia_id, marca_id)
SELECT v.nombre, v.correo, a.id, m.id
  FROM (VALUES
    ('Josefco Díaz',        'josefco.diaz@autopasion.com.mx'),
    ('Francisco Stratta',   'francisco.stratta@autopasion.com.mx'),
    ('Jesús García',        'jesus.garcia@autopasion.com.mx'),
    ('Mauricio Valtierra',  'mauricio.valtierra@autopasion.com.mx'),
    ('Mario Aguilera',      'mario.aguilera@autopasion.com.mx'),
    ('Berenice Padilla',    'berenice.padilla@autopasion.com.mx'),
    ('Marisol Corvera',     'blanca.corvera@autopasion.com.mx'),
    ('Andrea Zamora',       'andrea.zamora@autopasion.com.mx'),
    ('Fernanda Rodríguez',  'fernanda.rodriguez@autopasion.com.mx'),
    ('Dennise López',       'dennise.lopez@autopasion.com.mx'),
    ('Caja Mazda',          'caja.mazdamxl@autopasion.com.mx')  -- cuenta operativa de Caja
  ) AS v(nombre, correo)
  CROSS JOIN agencia a
  CROSS JOIN marca m
 WHERE a.clave = 'MXL' AND m.nombre = 'Mazda'
ON CONFLICT DO NOTHING;

-- Roles (Actores y roles del documento de reglas) + los definidos para producción
INSERT INTO usuario_rol (usuario_id, rol_id)
SELECT u.id, r.id
  FROM (VALUES
    ('josefco.diaz@autopasion.com.mx',       'GG'),
    ('josefco.diaz@autopasion.com.mx',       'SERVICIO_AN'),
    ('josefco.diaz@autopasion.com.mx',       'POSTVENTA'),
    ('josefco.diaz@autopasion.com.mx',       'AVISO_GMC'),
    ('francisco.stratta@autopasion.com.mx',  'DIRECCION'),
    ('jesus.garcia@autopasion.com.mx',       'ACC_INSTALADO'),
    ('mauricio.valtierra@autopasion.com.mx', 'REFACCIONES'),
    ('mario.aguilera@autopasion.com.mx',     'REFACCIONES'),
    ('berenice.padilla@autopasion.com.mx',   'SOLICITANTE'),
    ('blanca.corvera@autopasion.com.mx',     'SOLICITANTE'),
    ('andrea.zamora@autopasion.com.mx',      'SOLICITANTE'),
    ('fernanda.rodriguez@autopasion.com.mx', 'SOLICITANTE'),
    ('dennise.lopez@autopasion.com.mx',      'SOLICITANTE'),
    ('mario.aguilera@autopasion.com.mx',     'SOLICITANTE'),
    ('jesus.garcia@autopasion.com.mx',       'SOLICITANTE'),
    ('caja.mazdamxl@autopasion.com.mx',      'CAJA')
  ) AS v(correo, rol)
  JOIN usuario u ON u.correo = v.correo
  JOIN rol r     ON r.clave  = v.rol
ON CONFLICT DO NOTHING;
