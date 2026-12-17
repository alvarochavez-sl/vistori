-- =====================================================================
-- 05 · Marcas, concesionarios, acceso con Google y auditoría
-- Lo que pide el documento de reglas y el esquema 01 todavía no tenía:
--   · el sistema recibe varias marcas; cada usuario ve sólo la suya,
--     salvo el superusuario;
--   · el certificado toma los datos del concesionario de un catálogo
--     por tienda;
--   · el solicitante entra con su cuenta de Google.
-- =====================================================================
SET search_path TO vistori;

-- ---------------------------------------------------------------------
-- Marcas
-- ---------------------------------------------------------------------
CREATE TABLE marca (
  id      smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre  text NOT NULL UNIQUE,
  activo  boolean NOT NULL DEFAULT true
);

INSERT INTO marca (nombre) VALUES ('Mazda'), ('Ford'), ('Toyota'), ('Polaris');

-- Los modelos pertenecen a una marca (hoy todos son Mazda)
ALTER TABLE modelo ADD COLUMN marca_id smallint REFERENCES marca(id);
UPDATE modelo SET marca_id = (SELECT id FROM marca WHERE nombre = 'Mazda');
ALTER TABLE modelo ALTER COLUMN marca_id SET NOT NULL;
ALTER TABLE modelo DROP CONSTRAINT modelo_nombre_key;
ALTER TABLE modelo ADD CONSTRAINT modelo_marca_nombre_key UNIQUE (marca_id, nombre);

-- La solicitud queda ligada a la marca de quien la crea
ALTER TABLE solicitud ADD COLUMN marca_id smallint REFERENCES marca(id);
CREATE INDEX ix_solicitud_marca ON solicitud (marca_id, creado_en);

-- ---------------------------------------------------------------------
-- Usuarios: marca, superusuario y datos de Google
-- ---------------------------------------------------------------------
ALTER TABLE usuario
  ADD COLUMN marca_id      smallint REFERENCES marca(id),
  ADD COLUMN es_superadmin boolean NOT NULL DEFAULT false,
  ADD COLUMN google_sub    text UNIQUE,
  ADD COLUMN avatar_url    text,
  ADD COLUMN ultimo_acceso timestamptz;

-- El correo se compara siempre en minúsculas
CREATE UNIQUE INDEX ux_usuario_correo_lower ON usuario (lower(correo));

-- Un usuario normal pertenece a una marca; el superusuario ve todas
ALTER TABLE usuario ADD CONSTRAINT chk_usuario_marca
  CHECK (es_superadmin OR marca_id IS NOT NULL) NOT VALID;

-- Un suplente no puede ser la misma persona
ALTER TABLE usuario_rol ADD CONSTRAINT chk_suplente_distinto
  CHECK (suplente_id IS NULL OR suplente_id <> usuario_id);

-- ---------------------------------------------------------------------
-- Concesionarios (datos legales que imprime el certificado, por tienda)
-- ---------------------------------------------------------------------
CREATE TABLE concesionario (
  id               smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agencia_id       smallint NOT NULL REFERENCES agencia(id),
  marca_id         smallint NOT NULL REFERENCES marca(id),
  nombre           text NOT NULL,                 -- nombre comercial: "Mazda Baja California"
  razon_social     text NOT NULL,
  rfc              text NOT NULL CHECK (rfc ~ '^[A-ZÑ&]{3,4} ?[0-9]{6} ?[A-Z0-9]{3}$'),
  direccion        text NOT NULL,
  activo           boolean NOT NULL DEFAULT true,
  UNIQUE (agencia_id, marca_id)
);

INSERT INTO concesionario (agencia_id, marca_id, nombre, razon_social, rfc, direccion)
SELECT a.id, m.id, 'Mazda Baja California', 'Automotriz del Valle, S.A. de C.V.', 'AVA 820208 TR0',
       'Blvd. Lázaro Cárdenas #1801, Col. Ex-ejido Zacatecas, Mexicali, B.C., C.P. 21090'
  FROM agencia a, marca m
 WHERE a.clave = 'MXL' AND m.nombre = 'Mazda';

ALTER TABLE certificado_mazda_care ADD COLUMN concesionario_id smallint REFERENCES concesionario(id);

-- ---------------------------------------------------------------------
-- Auditoría de cambios administrativos (catálogos, usuarios, roles, parámetros)
-- ---------------------------------------------------------------------
CREATE TABLE auditoria (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id  integer REFERENCES usuario(id),
  entidad     text NOT NULL,          -- 'usuario', 'usuario_rol', 'parametro', 'catalogo:modelo'...
  entidad_id  text,
  accion      text NOT NULL,          -- 'crear', 'editar', 'activar', 'desactivar', 'asignar_rol'...
  detalle     jsonb,
  creado_en   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ix_auditoria_fecha ON auditoria (creado_en DESC);
