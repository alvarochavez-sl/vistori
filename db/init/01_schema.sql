-- Fuente: base_conocimiento/Mazda Vistori base de datos PostgreSQL.md (sin cambios)
-- =====================================================================
-- Mazda Vistori · esquema PostgreSQL (16+)
-- =====================================================================
CREATE SCHEMA IF NOT EXISTS vistori;
SET search_path TO vistori;

-- ---------------------------------------------------------------------
-- Tipos enumerados
-- ---------------------------------------------------------------------
CREATE TYPE estado_solicitud AS ENUM (
  'borrador', 'en_aprobacion', 'devuelta', 'en_cumplimiento',
  'cerrada', 'rechazada', 'cancelada'
);

CREATE TYPE tipo_paso AS ENUM ('aprobacion', 'cumplimiento');

CREATE TYPE estado_paso AS ENUM (
  'en_espera',   -- todavía no le toca
  'pendiente',   -- le toca, esperando acción
  'aprobado',    -- paso de aprobación aprobado
  'hecho',       -- paso de cumplimiento terminado
  'rechazado',
  'devuelto',
  'omitido'      -- no aplica (p. ej. por monto) o cancelado
);

CREATE TYPE tipo_archivo AS ENUM (
  'carta_responsiva', 'recibo_pago', 'evidencia_mazda_care', 'certificado_pdf', 'otro'
);

CREATE TYPE tipo_aceite AS ENUM ('mineral', 'semisintetico', 'sintetico');

-- ---------------------------------------------------------------------
-- Catálogos
-- ---------------------------------------------------------------------
CREATE TABLE agencia (            -- también funciona como "plaza"
  id      smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  clave   text NOT NULL UNIQUE,   -- MXL, TIJ, ENS
  nombre  text NOT NULL,
  activo  boolean NOT NULL DEFAULT true
);

CREATE TABLE departamento (
  id      smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  clave   text NOT NULL UNIQUE,   -- FI, REF, SERV, VTAS
  nombre  text NOT NULL,
  activo  boolean NOT NULL DEFAULT true
);

CREATE TABLE modelo (
  id      smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre  text NOT NULL UNIQUE,
  activo  boolean NOT NULL DEFAULT true
);

CREATE TABLE version_unidad (
  id      smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre  text NOT NULL UNIQUE,
  activo  boolean NOT NULL DEFAULT true
);

CREATE TABLE servicio_km (
  id      smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  km      integer NOT NULL UNIQUE CHECK (km > 0),
  nombre  text NOT NULL UNIQUE,   -- '5K', '10K'...
  activo  boolean NOT NULL DEFAULT true
);

CREATE TABLE tipo_descuento (
  id      smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre  text NOT NULL UNIQUE,
  activo  boolean NOT NULL DEFAULT true
);

CREATE TABLE garantia_tipo (
  id      smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre  text NOT NULL UNIQUE,
  activo  boolean NOT NULL DEFAULT true
);

-- Tipo (4) y caso = Tipo + Subtipo (18)
CREATE TABLE tipo_solicitud (
  id      smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  clave   text NOT NULL UNIQUE,   -- ACC_VENTA, CORTESIA, FACT_OI, TRASLADO
  nombre  text NOT NULL,
  activo  boolean NOT NULL DEFAULT true
);

CREATE TABLE caso_solicitud (
  id                 smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo_id            smallint NOT NULL REFERENCES tipo_solicitud(id),
  clave              text NOT NULL UNIQUE,      -- CORT_DESCUENTO, OI_AVALUO...
  subtipo            text,                      -- NULL cuando el tipo no tiene subtipo
  pide_departamento  boolean NOT NULL DEFAULT false,
  requiere_vin       boolean NOT NULL DEFAULT true,
  permite_costo_cero boolean NOT NULL DEFAULT false,
  calcula_total      boolean NOT NULL DEFAULT false,  -- total = suma de accesorios
  activo             boolean NOT NULL DEFAULT true,
  UNIQUE (tipo_id, subtipo)
);

-- Qué campos pide cada caso (lo usa el front y la validación de envío)
CREATE TABLE caso_campo (
  caso_id     smallint NOT NULL REFERENCES caso_solicitud(id),
  campo       text NOT NULL,      -- nombre de columna de solicitud o 'accesorios', 'archivo:carta_responsiva'
  obligatorio boolean NOT NULL DEFAULT true,
  orden       smallint NOT NULL DEFAULT 0,
  PRIMARY KEY (caso_id, campo)
);

-- ---------------------------------------------------------------------
-- Usuarios y roles
-- ---------------------------------------------------------------------
CREATE TABLE rol (
  id      smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  clave   text NOT NULL UNIQUE,   -- SOLICITANTE, GG, DIRECCION, REFACCIONES, ...
  nombre  text NOT NULL
);

CREATE TABLE usuario (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre      text NOT NULL,
  correo      text NOT NULL UNIQUE CHECK (correo ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  agencia_id  smallint REFERENCES agencia(id),
  activo      boolean NOT NULL DEFAULT true,
  creado_en   timestamptz NOT NULL DEFAULT now()
);

-- Un usuario puede tener varios roles, opcionalmente por agencia
CREATE TABLE usuario_rol (
  usuario_id  integer  NOT NULL REFERENCES usuario(id),
  rol_id      smallint NOT NULL REFERENCES rol(id),
  agencia_id  smallint REFERENCES agencia(id),   -- NULL = todas
  suplente_id integer REFERENCES usuario(id),
  PRIMARY KEY (usuario_id, rol_id)
);

-- ---------------------------------------------------------------------
-- Reglas de flujo (matriz de aprobación)
-- ---------------------------------------------------------------------
CREATE TABLE regla_paso (
  id               smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  caso_id          smallint NOT NULL REFERENCES caso_solicitud(id),
  orden            smallint NOT NULL,
  tipo             tipo_paso NOT NULL,
  nombre           text NOT NULL,               -- 'Aprobación GG', 'Pedido generado', 'Caja'
  rol_id           smallint NOT NULL REFERENCES rol(id),
  monto_minimo     numeric(12,2),               -- el paso aplica solo si costo_total > monto_minimo
  requiere_todos   boolean NOT NULL DEFAULT false, -- true = firman todos los del rol
  activo           boolean NOT NULL DEFAULT true,
  UNIQUE (caso_id, orden)
);

CREATE TABLE parametro (
  clave  text PRIMARY KEY,
  valor  text NOT NULL,
  descripcion text
);

-- ---------------------------------------------------------------------
-- Solicitudes
-- ---------------------------------------------------------------------
CREATE SEQUENCE solicitud_folio_seq;

CREATE TABLE solicitud (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  folio               text NOT NULL UNIQUE
                       DEFAULT 'VIS-' || lpad(nextval('vistori.solicitud_folio_seq')::text, 6, '0'),
  caso_id             smallint NOT NULL REFERENCES caso_solicitud(id),
  solicitante_id      integer  NOT NULL REFERENCES usuario(id),
  agencia_id          smallint REFERENCES agencia(id),
  departamento_id     smallint REFERENCES departamento(id),
  estado              estado_solicitud NOT NULL DEFAULT 'borrador',

  -- comunes
  cliente_nombre      text,
  vin                 char(17) CHECK (vin ~ '^[A-HJ-NPR-Z0-9]{17}$'),
  costo_total         numeric(12,2) CHECK (costo_total >= 0),
  motivo              text,

  -- específicos por caso (nullable; la obligatoriedad la define caso_campo)
  numero_orden        text CHECK (numero_orden ~ '^[0-9]+$'),
  fecha_instalacion   date,
  color               text,
  modelo_id           smallint REFERENCES modelo(id),
  version_id          smallint REFERENCES version_unidad(id),
  servicio_km_id      smallint REFERENCES servicio_km(id),
  refaccion           text,
  otorgado_por        text,
  folio_mazda_care    text,
  marca_modelo_anio   text,
  link_clear_mechanic text CHECK (link_clear_mechanic ~* '^https?://'),
  garantia_tipo_id    smallint REFERENCES garantia_tipo(id),
  tipo_descuento_id   smallint REFERENCES tipo_descuento(id),
  origen_id           smallint REFERENCES agencia(id),
  destino_id          smallint REFERENCES agencia(id),

  creado_en           timestamptz NOT NULL DEFAULT now(),
  enviado_en          timestamptz,
  cerrado_en          timestamptz,
  actualizado_en      timestamptz NOT NULL DEFAULT now(),
  origen_dato         text NOT NULL DEFAULT 'sistema',   -- 'sistema' | 'jotform' (migración)
  jotform_submission_id text UNIQUE,

  CONSTRAINT chk_origen_destino CHECK (origen_id IS NULL OR destino_id IS NULL OR origen_id <> destino_id),
  CONSTRAINT chk_fecha_instalacion CHECK (fecha_instalacion IS NULL OR fecha_instalacion >= creado_en::date)
);

CREATE INDEX ix_solicitud_estado      ON solicitud (estado);
CREATE INDEX ix_solicitud_caso_fecha  ON solicitud (caso_id, creado_en);
CREATE INDEX ix_solicitud_solicitante ON solicitud (solicitante_id, creado_en DESC);
CREATE INDEX ix_solicitud_vin         ON solicitud (vin);

CREATE TABLE solicitud_accesorio (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  solicitud_id  bigint NOT NULL REFERENCES solicitud(id) ON DELETE CASCADE,
  renglon       smallint NOT NULL,
  accesorio     text NOT NULL CHECK (length(trim(accesorio)) > 0),
  costo         numeric(12,2) NOT NULL CHECK (costo > 0),
  UNIQUE (solicitud_id, renglon)
);

CREATE TABLE solicitud_archivo (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  solicitud_id  bigint NOT NULL REFERENCES solicitud(id) ON DELETE CASCADE,
  tipo          tipo_archivo NOT NULL,
  nombre        text NOT NULL,
  ruta          text NOT NULL,                      -- llave en el almacenamiento
  mime          text NOT NULL CHECK (mime IN ('application/pdf','image/jpeg','image/png','image/webp')),
  bytes         integer NOT NULL CHECK (bytes > 0),
  subido_por    integer NOT NULL REFERENCES usuario(id),
  subido_en     timestamptz NOT NULL DEFAULT now()
);

-- Instancia de cada paso del flujo para una solicitud
CREATE TABLE solicitud_paso (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  solicitud_id  bigint NOT NULL REFERENCES solicitud(id) ON DELETE CASCADE,
  regla_paso_id smallint NOT NULL REFERENCES regla_paso(id),
  ronda         smallint NOT NULL DEFAULT 1,        -- sube cada vez que se reenvía tras devolución
  orden         smallint NOT NULL,
  tipo          tipo_paso NOT NULL,
  nombre        text NOT NULL,
  rol_id        smallint NOT NULL REFERENCES rol(id),
  estado        estado_paso NOT NULL DEFAULT 'en_espera',
  asignado_en   timestamptz,
  resuelto_por  integer REFERENCES usuario(id),
  resuelto_en   timestamptz,
  comentario    text,
  UNIQUE (solicitud_id, ronda, orden)
);

CREATE INDEX ix_paso_pendiente ON solicitud_paso (rol_id) WHERE estado = 'pendiente';

-- Bitácora
CREATE TABLE solicitud_historial (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  solicitud_id    bigint NOT NULL REFERENCES solicitud(id) ON DELETE CASCADE,
  usuario_id      integer REFERENCES usuario(id),
  estado_anterior estado_solicitud,
  estado_nuevo    estado_solicitud,
  paso_id         bigint REFERENCES solicitud_paso(id),
  accion          text NOT NULL,   -- crear, enviar, aprobar, rechazar, devolver, hecho, cancelar, cerrar
  comentario      text,
  creado_en       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ix_historial_solicitud ON solicitud_historial (solicitud_id, creado_en);

-- Cola de notificaciones (la envía un worker)
CREATE TABLE notificacion (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  solicitud_id  bigint NOT NULL REFERENCES solicitud(id) ON DELETE CASCADE,
  usuario_id    integer NOT NULL REFERENCES usuario(id),
  evento        text NOT NULL,
  enviado_en    timestamptz,
  error         text,
  creado_en     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ix_notificacion_pendiente ON notificacion (creado_en) WHERE enviado_en IS NULL;

-- ---------------------------------------------------------------------
-- Certificado MazdaCare
-- ---------------------------------------------------------------------
CREATE TABLE folio_contador (
  clave   text PRIMARY KEY,
  ultimo  integer NOT NULL DEFAULT 0
);

CREATE TABLE certificado_mazda_care (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  folio              char(4) NOT NULL UNIQUE,
  solicitud_id       bigint NOT NULL UNIQUE REFERENCES solicitud(id),
  fecha_emision      date NOT NULL DEFAULT current_date,
  cliente_nombres    text NOT NULL,
  cliente_ap_paterno text NOT NULL,
  cliente_ap_materno text,
  vin                char(17) NOT NULL CHECK (vin ~ '^[A-HJ-NPR-Z0-9]{17}$'),
  numero_inventario  text,
  modelo_id          smallint NOT NULL REFERENCES modelo(id),
  anio               smallint NOT NULL CHECK (anio BETWEEN 2000 AND 2100),
  km_inicio          text NOT NULL DEFAULT 'Nuevo',
  tipo_aceite        tipo_aceite,
  activo             boolean NOT NULL DEFAULT true,
  emitido_por        integer NOT NULL REFERENCES usuario(id)
);

-- Un VIN sólo puede tener un certificado activo
CREATE UNIQUE INDEX ux_certificado_vin_activo ON certificado_mazda_care (vin) WHERE activo;

CREATE TABLE certificado_servicio (
  certificado_id  bigint   NOT NULL REFERENCES certificado_mazda_care(id) ON DELETE CASCADE,
  km              integer  NOT NULL CHECK (km IN (10000,20000,30000,40000,50000,60000,70000,80000)),
  consumido_por   bigint UNIQUE REFERENCES solicitud(id),   -- la orden interna que lo facturó
  consumido_en    timestamptz,
  PRIMARY KEY (certificado_id, km)
);
