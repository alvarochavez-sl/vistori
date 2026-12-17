-- =====================================================================
-- Datos de desarrollo (sólo se aplican con APP_ENV=dev)
-- Personas que aparecen en los documentos de la carpeta base_conocimiento.
-- Los correos marcados con (*) siguen el patrón nombre.apellido y deben
-- confirmarse; Caja y los 4 destinatarios de avisos quedan sin asignar
-- porque el documento de reglas los deja "por definir".
-- =====================================================================
SET search_path TO vistori;

INSERT INTO usuario (nombre, correo, agencia_id, marca_id)
SELECT v.nombre, v.correo, a.id, m.id
  FROM (VALUES
    ('Josefco Díaz',        'josefco.diaz@autopasion.com.mx'),
    ('Francisco Stratta',   'francisco.stratta@autopasion.com.mx'),   -- (*)
    ('Jesús García',        'jesus.garcia@autopasion.com.mx'),
    ('Mauricio Valtierra',  'mauricio.valtierra@autopasion.com.mx'),  -- (*)
    ('Mario Aguilera',      'mario.aguilera@autopasion.com.mx'),      -- (*)
    ('Berenice Padilla',    'berenice.padilla@autopasion.com.mx'),
    ('Marisol Corvera',     'blanca.corvera@autopasion.com.mx'),
    ('Andrea Zamora',       'andrea.zamora@autopasion.com.mx'),
    ('Fernanda Rodríguez',  'fernanda.rodriguez@autopasion.com.mx'),
    ('Dennise López',       'dennise.lopez@autopasion.com.mx')
  ) AS v(nombre, correo)
  CROSS JOIN agencia a
  CROSS JOIN marca m
 WHERE a.clave = 'MXL' AND m.nombre = 'Mazda';

-- Roles según el documento de reglas (tabla "Actores y roles")
INSERT INTO usuario_rol (usuario_id, rol_id)
SELECT u.id, r.id
  FROM (VALUES
    ('josefco.diaz@autopasion.com.mx',       'GG'),
    ('josefco.diaz@autopasion.com.mx',       'SERVICIO_AN'),
    ('josefco.diaz@autopasion.com.mx',       'POSTVENTA'),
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
    ('jesus.garcia@autopasion.com.mx',       'SOLICITANTE')
  ) AS v(correo, rol)
  JOIN usuario u ON u.correo = v.correo
  JOIN rol r     ON r.clave  = v.rol;
