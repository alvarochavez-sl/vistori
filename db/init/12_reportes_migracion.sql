-- =====================================================================
-- 12 · Reportes y migración del histórico de Jotform (Fase 5)
--
--   · Lotes de importación: el archivo exportado de Jotform se carga a una
--     tabla de paso (jotform_fila), se revisa y después se importa.
--   · Equivalencias: un texto de Tipo/Subtipo del histórico que no coincide
--     con ningún caso se asigna a mano una vez y se recuerda (jotform_alias).
--   · Folio propio del histórico: JF-00001, para no mezclarlo con VIS-.
-- =====================================================================
SET search_path TO vistori;

CREATE TABLE jotform_lote (
  id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  archivo      text NOT NULL,
  marca_id     smallint NOT NULL REFERENCES marca(id),
  agencia_id   smallint NOT NULL REFERENCES agencia(id),   -- la que se usa si la fila no trae agencia
  columnas     jsonb NOT NULL,                              -- encabezado del archivo -> campo reconocido (o null)
  cargado_por  integer NOT NULL REFERENCES usuario(id),
  cargado_en   timestamptz NOT NULL DEFAULT now(),
  importado_en timestamptz,
  importado_por integer REFERENCES usuario(id)
);

CREATE TABLE jotform_fila (
  lote_id       integer NOT NULL REFERENCES jotform_lote(id) ON DELETE CASCADE,
  fila          integer NOT NULL,          -- número de renglón en el archivo (el encabezado es el 1)
  datos         jsonb NOT NULL,            -- valores ya interpretados (campo -> texto)
  solicitud_id  bigint REFERENCES solicitud(id) ON DELETE SET NULL,
  PRIMARY KEY (lote_id, fila)
);

-- Texto de Tipo · Subtipo del histórico (normalizado: minúsculas, sin acentos) -> caso
CREATE TABLE jotform_alias (
  texto     text PRIMARY KEY,
  caso_id   smallint NOT NULL REFERENCES caso_solicitud(id),
  creado_por integer REFERENCES usuario(id),
  creado_en timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE solicitud ADD COLUMN jotform_lote_id integer REFERENCES jotform_lote(id);
ALTER TABLE solicitud ADD COLUMN jotform_status text;     -- el Status de Jotform tal como venía
CREATE INDEX ix_solicitud_origen ON solicitud (origen_dato) WHERE origen_dato <> 'sistema';

-- Índices para los reportes: siempre filtran por fecha y estado
CREATE INDEX IF NOT EXISTS ix_solicitud_creado ON solicitud (creado_en);
CREATE INDEX IF NOT EXISTS ix_solicitud_estado ON solicitud (estado);

-- Un usuario del histórico que ya no existe entra inactivo; esta marca lo distingue
ALTER TABLE usuario ADD COLUMN origen_dato text NOT NULL DEFAULT 'sistema';

-- Semáforo del reporte (regla de reporte 5): por tiempo abierta, en días hábiles.
-- El criterio quedó "por definir"; estos valores son provisionales (docs/pendientes.md).
INSERT INTO parametro (clave, valor, nombre, unidad, minimo, maximo, descripcion) VALUES
  ('semaforo_amarillo_dias', '2', 'Semáforo: amarillo desde', 'días hábiles', 1, 60,
   'En el reporte, una solicitud abierta pasa a amarillo cuando lleva estos días hábiles desde que se envió.'),
  ('semaforo_rojo_dias', '5', 'Semáforo: rojo desde', 'días hábiles', 1, 60,
   'En el reporte, una solicitud abierta pasa a rojo cuando lleva estos días hábiles desde que se envió.')
ON CONFLICT (clave) DO NOTHING;
