# Mazda Vistori · Base de datos PostgreSQL

Este es el esquema de PostgreSQL (16 o superior) para el sistema que reemplaza el formulario Jotform "Mazda Vistori Mexicali" y su flujo de aprobación. Aplica las reglas del documento *Mazda Vistori: reglas de negocio y plan de acción*. Todo vive en el esquema `vistori` y se probó completo: carga, recorrido de los flujos, validaciones y las 15 consultas.

## Cómo está pensado

- **Catálogos administrables.** Cada catálogo tiene un `activo` y nada se borra. Las solicitudes viejas siguen mostrando valores que ya se dieron de baja.
- **Caso = Tipo + Subtipo.** Hay 18 casos activos, más `OI_OTROS` inactivo para el histórico. `caso_campo` dice qué campos son obligatorios en cada caso. El front lo usa para pintar el formulario y `fn_campos_faltantes` lo usa para validar antes de enviar.
- **La matriz de aprobación es una tabla.** `regla_paso` guarda los pasos de cada caso en orden, separando aprobación de cumplimiento, junto con el rol responsable y un `monto_minimo` opcional. Para cambiar a un aprobador o una regla se edita una fila; no se toca código.
- **Cada solicitud tiene sus propios pasos.** Al enviarla, la matriz vigente se copia a `solicitud_paso`. Así, si la regla cambia después, la solicitud conserva el flujo con el que entró. Cada reenvío después de una devolución abre una nueva `ronda`.
- **Estados.** Los valores son `borrador → en_aprobacion → en_cumplimiento → cerrada`, más `devuelta`, `rechazada` y `cancelada`. Solo cambian a través de las funciones `fn_*`, y cada cambio deja registro en `solicitud_historial`.
- **Notificaciones como cola.** Las funciones insertan en `notificacion` y un worker externo se encarga de enviarlas.
- **MazdaCare.** El folio de 4 dígitos sale de un contador bloqueado, así que no deja huecos. Un VIN solo puede tener un certificado activo, y cada servicio del certificado se consume una sola vez.

## Diagrama entidad-relación (resumen)

```mermaid
erDiagram
  tipo_solicitud ||--o{ caso_solicitud : tiene
  caso_solicitud ||--o{ caso_campo : pide
  caso_solicitud ||--o{ regla_paso : define
  rol ||--o{ regla_paso : responsable
  rol ||--o{ usuario_rol : ""
  usuario ||--o{ usuario_rol : ""
  agencia ||--o{ usuario : ""
  caso_solicitud ||--o{ solicitud : ""
  usuario ||--o{ solicitud : solicita
  departamento ||--o{ solicitud : cargo
  solicitud ||--o{ solicitud_accesorio : renglones
  solicitud ||--o{ solicitud_archivo : adjuntos
  solicitud ||--o{ solicitud_paso : flujo
  regla_paso ||--o{ solicitud_paso : origen
  solicitud ||--o{ solicitud_historial : bitacora
  solicitud ||--o{ notificacion : avisos
  solicitud ||--|| certificado_mazda_care : emite
  certificado_mazda_care ||--o{ certificado_servicio : incluye
  solicitud ||--o| certificado_servicio : consume
```

## Tablas

| Tabla | Para qué |
| --- | --- |
| `agencia` | Mexicali, Tijuana, Ensenada. También sirve como plaza de origen y destino. |
| `departamento` | Departamento de cargo: F&I, Refacciones, Servicio, Ventas |
| `modelo`, `version_unidad`, `servicio_km`, `tipo_descuento`, `garantia_tipo` | Catálogos del formulario |
| `tipo_solicitud`, `caso_solicitud`, `caso_campo` | Los 4 tipos, los 18 casos y los campos que pide cada uno |
| `rol`, `usuario`, `usuario_rol` | Usuarios con varios roles; cada rol puede ir por agencia y llevar suplente |
| `regla_paso`, `parametro` | Matriz de aprobación y parámetros (monto límite, días de recordatorio y de escalamiento) |
| `solicitud` | Encabezado, campos comunes y campos específicos de cada caso |
| `solicitud_accesorio` | Renglones de accesorios. El total se recalcula con un trigger. |
| `solicitud_archivo` | Carta responsiva, recibo de pago, evidencia MazdaCare, PDF del certificado |
| `solicitud_paso` | Los pasos que le tocan a cada solicitud, con quién los resolvió y cuándo |
| `solicitud_historial` | Bitácora de cada acción y cambio de estado |
| `notificacion` | Cola de avisos por enviar |
| `folio_contador`, `certificado_mazda_care`, `certificado_servicio` | Certificados MazdaCare y los servicios que incluyen |

## Funciones (reglas de negocio)

| Función | Qué hace |
| --- | --- |
| `fn_campos_faltantes(solicitud)` | Regresa la lista de campos obligatorios que faltan según el caso |
| `fn_enviar_solicitud(solicitud, usuario)` | Valida los campos, copia la matriz (omite los pasos cuyo monto no se rebasa), cambia a `en_aprobacion` y activa el primer paso |
| `fn_resolver_paso(paso, usuario, accion, comentario)` | Recibe `aprobar`, `rechazar`, `devolver` o `hecho`. Revisa que el usuario tenga el rol (o sea el suplente), que no sea su propia solicitud y que rechazar o devolver lleve comentario. Al terminar avanza o cierra. |
| `fn_avanzar(solicitud, usuario)` | Activa el siguiente paso y notifica al rol que le toca. Si ya no quedan pasos, cierra la solicitud. |
| `fn_cancelar(solicitud, usuario)` | El solicitante la retira antes de que se complete la aprobación |
| `fn_emitir_certificado(...)` | Emite el certificado MazdaCare con folio consecutivo. Solo procede si la cortesía de Mazda Care ya fue aprobada. |

Triggers incluidos:

- `actualizado_en` se actualiza solo.
- El total de accesorios se recalcula con cada renglón.
- Fuera de `borrador` o `devuelta` no se pueden editar los datos de la solicitud. La migración puede saltarse este bloqueo con `SET vistori.migracion = 'on'`.

## Orden de ejecución

```bash
psql -d vistori_db -f 01_schema.sql
psql -d vistori_db -f 02_funciones.sql
psql -d vistori_db -f 03_semilla.sql
```

## Puntos a ajustar cuando se cierren las decisiones pendientes

- `parametro.monto_limite_gg` está en **20,000 como valor de ejemplo**. Ese monto lo tiene que definir el negocio. La regla `regla_paso.monto_minimo` guarda el valor del parámetro al cargar la semilla; si cambias el parámetro, también hay que actualizar la regla.
- En `regla_paso` se dejó la propuesta del documento: Avalúo con un solo nivel (GG), Servicios Postventa y Servicio AN con Dirección en el nivel 2, Cortesía de Refacción con GG más Dirección por monto, y "Dirección y GG" en secuencia, con GG primero.
- Para Refacciones con 2 aprobadores, el modelo hoy acepta a cualquiera con el rol. Si deben firmar ambos, se marca `requiere_todos` y hay que extender `fn_resolver_paso`.
- Faltan por definir la lista de 4 destinatarios de Garantía Extendida y Mazda Care, y quién es Caja.
- El formulario usa servicios de 5K a 50K (`servicio_km`). El certificado usa de 10,000 a 80,000 km. Las dos listas salen de los documentos actuales y conviene unificarlas.

---

## 1. Esquema · `01_schema.sql`

```sql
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
```

## 2. Funciones y triggers · `02_funciones.sql`

```sql
SET search_path TO vistori;

-- ---------------------------------------------------------------------
-- actualizado_en automático
-- ---------------------------------------------------------------------
CREATE FUNCTION trg_touch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.actualizado_en := now(); RETURN NEW; END $$;

CREATE TRIGGER solicitud_touch BEFORE UPDATE ON solicitud
FOR EACH ROW EXECUTE FUNCTION trg_touch();

-- ---------------------------------------------------------------------
-- Total de accesorios = suma de renglones (no se captura a mano)
-- ---------------------------------------------------------------------
CREATE FUNCTION trg_recalcular_total() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_id bigint := COALESCE(NEW.solicitud_id, OLD.solicitud_id);
BEGIN
  UPDATE solicitud s
     SET costo_total = (SELECT COALESCE(sum(costo),0) FROM solicitud_accesorio WHERE solicitud_id = v_id)
   WHERE s.id = v_id
     AND EXISTS (SELECT 1 FROM caso_solicitud c WHERE c.id = s.caso_id AND c.calcula_total);
  RETURN NULL;
END $$;

CREATE TRIGGER accesorio_total AFTER INSERT OR UPDATE OR DELETE ON solicitud_accesorio
FOR EACH ROW EXECUTE FUNCTION trg_recalcular_total();

-- ---------------------------------------------------------------------
-- Sólo se edita en borrador o devuelta
-- ---------------------------------------------------------------------
CREATE FUNCTION trg_bloquear_edicion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.estado NOT IN ('borrador','devuelta')
     AND (NEW.caso_id, NEW.cliente_nombre, NEW.vin, NEW.costo_total, NEW.motivo, NEW.departamento_id)
         IS DISTINCT FROM
         (OLD.caso_id, OLD.cliente_nombre, OLD.vin, OLD.costo_total, OLD.motivo, OLD.departamento_id)
     AND current_setting('vistori.migracion', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'La solicitud % está en estado % y no se puede editar', OLD.folio, OLD.estado;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER solicitud_bloqueo BEFORE UPDATE ON solicitud
FOR EACH ROW EXECUTE FUNCTION trg_bloquear_edicion();

-- ---------------------------------------------------------------------
-- Validación de campos obligatorios según caso_campo
-- Devuelve la lista de campos faltantes (vacía = válida)
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_campos_faltantes(p_solicitud bigint) RETURNS text[] LANGUAGE plpgsql AS $$
DECLARE
  s        solicitud;
  c        caso_solicitud;
  r        record;
  faltan   text[] := '{}';
  v_json   jsonb;
BEGIN
  SELECT * INTO s FROM solicitud WHERE id = p_solicitud;
  SELECT * INTO c FROM caso_solicitud WHERE id = s.caso_id;
  v_json := to_jsonb(s);

  IF s.cliente_nombre IS NULL OR trim(s.cliente_nombre) = '' THEN faltan := faltan || 'cliente_nombre'; END IF;
  IF c.requiere_vin AND s.vin IS NULL THEN faltan := faltan || 'vin'; END IF;
  IF c.pide_departamento AND s.departamento_id IS NULL THEN faltan := faltan || 'departamento_id'; END IF;
  IF s.costo_total IS NULL OR (s.costo_total = 0 AND NOT c.permite_costo_cero) THEN
    faltan := faltan || 'costo_total';
  END IF;

  FOR r IN SELECT campo FROM caso_campo WHERE caso_id = c.id AND obligatorio LOOP
    IF r.campo = 'accesorios' THEN
      IF NOT EXISTS (SELECT 1 FROM solicitud_accesorio WHERE solicitud_id = s.id) THEN
        faltan := faltan || r.campo;
      END IF;
    ELSIF r.campo LIKE 'archivo:%' THEN
      IF NOT EXISTS (SELECT 1 FROM solicitud_archivo
                      WHERE solicitud_id = s.id AND tipo = split_part(r.campo, ':', 2)::tipo_archivo) THEN
        faltan := faltan || r.campo;
      END IF;
    ELSIF r.campo = 'motivo' THEN
      IF s.motivo IS NULL OR length(trim(s.motivo)) < (SELECT valor::int FROM parametro WHERE clave = 'motivo_min_caracteres') THEN
        faltan := faltan || r.campo;
      END IF;
    ELSIF v_json ->> r.campo IS NULL OR trim(v_json ->> r.campo) = '' THEN
      faltan := faltan || r.campo;
    END IF;
  END LOOP;

  RETURN faltan;
END $$;

-- ---------------------------------------------------------------------
-- Activa el siguiente paso en espera de la ronda; si no hay, cierra
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_avanzar(p_solicitud bigint, p_usuario integer) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_paso   solicitud_paso;
  v_estado estado_solicitud;
  v_nuevo  estado_solicitud;
BEGIN
  SELECT estado INTO v_estado FROM solicitud WHERE id = p_solicitud;

  SELECT * INTO v_paso FROM solicitud_paso
   WHERE solicitud_id = p_solicitud AND estado = 'en_espera'
   ORDER BY ronda DESC, orden LIMIT 1;

  IF NOT FOUND THEN
    UPDATE solicitud SET estado = 'cerrada', cerrado_en = now() WHERE id = p_solicitud;
    INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, accion)
    VALUES (p_solicitud, p_usuario, v_estado, 'cerrada', 'cerrar');
    INSERT INTO notificacion (solicitud_id, usuario_id, evento)
    SELECT p_solicitud, solicitante_id, 'cerrada' FROM solicitud WHERE id = p_solicitud;
    RETURN;
  END IF;

  UPDATE solicitud_paso SET estado = 'pendiente', asignado_en = now() WHERE id = v_paso.id;

  v_nuevo := CASE v_paso.tipo WHEN 'aprobacion' THEN 'en_aprobacion' ELSE 'en_cumplimiento' END;
  IF v_nuevo <> v_estado THEN
    UPDATE solicitud SET estado = v_nuevo WHERE id = p_solicitud;
    INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, paso_id, accion)
    VALUES (p_solicitud, p_usuario, v_estado, v_nuevo, v_paso.id, 'avanzar');
  END IF;

  -- avisa a todos los que tienen el rol del paso (menos el solicitante)
  INSERT INTO notificacion (solicitud_id, usuario_id, evento)
  SELECT p_solicitud, ur.usuario_id, 'paso_pendiente'
    FROM usuario_rol ur
    JOIN usuario u ON u.id = ur.usuario_id AND u.activo
    JOIN solicitud s ON s.id = p_solicitud
   WHERE ur.rol_id = v_paso.rol_id
     AND ur.usuario_id <> s.solicitante_id
     AND (ur.agencia_id IS NULL OR ur.agencia_id = s.agencia_id);
END $$;

-- ---------------------------------------------------------------------
-- Enviar (o reenviar tras devolución): valida, arma los pasos y arranca
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_enviar_solicitud(p_solicitud bigint, p_usuario integer) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  s        solicitud;
  faltan   text[];
  v_ronda  smallint;
BEGIN
  SELECT * INTO s FROM solicitud WHERE id = p_solicitud FOR UPDATE;
  IF s.solicitante_id <> p_usuario THEN RAISE EXCEPTION 'Sólo el solicitante puede enviar'; END IF;
  IF s.estado NOT IN ('borrador','devuelta') THEN
    RAISE EXCEPTION 'No se puede enviar una solicitud en estado %', s.estado;
  END IF;

  faltan := fn_campos_faltantes(p_solicitud);
  IF cardinality(faltan) > 0 THEN
    RAISE EXCEPTION 'Faltan campos obligatorios: %', array_to_string(faltan, ', ');
  END IF;

  SELECT COALESCE(max(ronda), 0) + 1 INTO v_ronda FROM solicitud_paso WHERE solicitud_id = p_solicitud;

  -- copia la matriz vigente; los pasos con monto_minimo sólo si se supera
  INSERT INTO solicitud_paso (solicitud_id, regla_paso_id, ronda, orden, tipo, nombre, rol_id, estado)
  SELECT p_solicitud, rp.id, v_ronda, rp.orden, rp.tipo, rp.nombre, rp.rol_id,
         CASE WHEN rp.monto_minimo IS NULL OR s.costo_total > rp.monto_minimo
              THEN 'en_espera'::estado_paso ELSE 'omitido'::estado_paso END
    FROM regla_paso rp
   WHERE rp.caso_id = s.caso_id AND rp.activo
   ORDER BY rp.orden;

  IF NOT FOUND THEN RAISE EXCEPTION 'El caso % no tiene reglas de flujo', s.caso_id; END IF;

  UPDATE solicitud SET estado = 'en_aprobacion', enviado_en = now() WHERE id = p_solicitud;
  INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, accion)
  VALUES (p_solicitud, p_usuario, s.estado, 'en_aprobacion', 'enviar');

  PERFORM fn_avanzar(p_solicitud, p_usuario);
END $$;

-- ---------------------------------------------------------------------
-- Resolver un paso: aprobar | rechazar | devolver | hecho
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_resolver_paso(p_paso bigint, p_usuario integer, p_accion text, p_comentario text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  p        solicitud_paso;
  s        solicitud;
  v_puede  boolean;
BEGIN
  SELECT * INTO p FROM solicitud_paso WHERE id = p_paso FOR UPDATE;
  SELECT * INTO s FROM solicitud WHERE id = p.solicitud_id FOR UPDATE;

  IF p.estado <> 'pendiente' THEN RAISE EXCEPTION 'El paso no está pendiente (%)', p.estado; END IF;
  IF s.solicitante_id = p_usuario THEN RAISE EXCEPTION 'No puedes resolver un paso de tu propia solicitud'; END IF;

  SELECT EXISTS (
    SELECT 1 FROM usuario_rol ur
     WHERE ur.rol_id = p.rol_id
       AND (ur.usuario_id = p_usuario OR ur.suplente_id = p_usuario)
       AND (ur.agencia_id IS NULL OR ur.agencia_id = s.agencia_id)
  ) INTO v_puede;
  IF NOT v_puede THEN RAISE EXCEPTION 'El usuario no tiene el rol del paso'; END IF;

  IF p_accion IN ('rechazar','devolver') AND (p_comentario IS NULL OR trim(p_comentario) = '') THEN
    RAISE EXCEPTION 'Rechazar o devolver exige comentario';
  END IF;
  IF p.tipo = 'cumplimiento' AND p_accion NOT IN ('hecho','rechazar') THEN
    RAISE EXCEPTION 'Un paso de cumplimiento sólo admite hecho o rechazar';
  END IF;
  IF p.tipo = 'aprobacion' AND p_accion NOT IN ('aprobar','rechazar','devolver') THEN
    RAISE EXCEPTION 'Acción % no válida para aprobación', p_accion;
  END IF;

  UPDATE solicitud_paso
     SET estado = CASE p_accion WHEN 'aprobar' THEN 'aprobado' WHEN 'hecho' THEN 'hecho'
                                WHEN 'rechazar' THEN 'rechazado' ELSE 'devuelto' END::estado_paso,
         resuelto_por = p_usuario, resuelto_en = now(), comentario = p_comentario
   WHERE id = p_paso;

  IF p_accion IN ('rechazar','devolver') THEN
    -- los pasos restantes de la ronda ya no aplican
    UPDATE solicitud_paso SET estado = 'omitido'
     WHERE solicitud_id = s.id AND ronda = p.ronda AND estado = 'en_espera';

    UPDATE solicitud
       SET estado = CASE p_accion WHEN 'rechazar' THEN 'rechazada' ELSE 'devuelta' END::estado_solicitud,
           cerrado_en = CASE WHEN p_accion = 'rechazar' THEN now() END
     WHERE id = s.id;

    INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, paso_id, accion, comentario)
    VALUES (s.id, p_usuario, s.estado,
            CASE p_accion WHEN 'rechazar' THEN 'rechazada' ELSE 'devuelta' END::estado_solicitud,
            p.id, p_accion, p_comentario);
    INSERT INTO notificacion (solicitud_id, usuario_id, evento) VALUES (s.id, s.solicitante_id, p_accion);
    RETURN;
  END IF;

  INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, paso_id, accion, comentario)
  VALUES (s.id, p_usuario, s.estado, s.estado, p.id, p_accion, p_comentario);
  INSERT INTO notificacion (solicitud_id, usuario_id, evento) VALUES (s.id, s.solicitante_id, p_accion);

  PERFORM fn_avanzar(s.id, p_usuario);
END $$;

-- ---------------------------------------------------------------------
-- Cancelar (sólo el solicitante, antes de la última aprobación)
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_cancelar(p_solicitud bigint, p_usuario integer, p_comentario text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE s solicitud;
BEGIN
  SELECT * INTO s FROM solicitud WHERE id = p_solicitud FOR UPDATE;
  IF s.solicitante_id <> p_usuario THEN RAISE EXCEPTION 'Sólo el solicitante puede cancelar'; END IF;
  IF s.estado NOT IN ('borrador','en_aprobacion','devuelta') THEN
    RAISE EXCEPTION 'No se puede cancelar en estado %', s.estado;
  END IF;
  UPDATE solicitud_paso SET estado = 'omitido'
   WHERE solicitud_id = p_solicitud AND estado IN ('en_espera','pendiente');
  UPDATE solicitud SET estado = 'cancelada', cerrado_en = now() WHERE id = p_solicitud;
  INSERT INTO solicitud_historial (solicitud_id, usuario_id, estado_anterior, estado_nuevo, accion, comentario)
  VALUES (p_solicitud, p_usuario, s.estado, 'cancelada', 'cancelar', p_comentario);
END $$;

-- ---------------------------------------------------------------------
-- Folio de certificado sin huecos (bloquea la fila del contador)
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_siguiente_folio(p_clave text) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE v integer;
BEGIN
  INSERT INTO folio_contador (clave) VALUES (p_clave) ON CONFLICT DO NOTHING;
  UPDATE folio_contador SET ultimo = ultimo + 1 WHERE clave = p_clave RETURNING ultimo INTO v;
  RETURN v;
END $$;

CREATE FUNCTION fn_emitir_certificado(
  p_solicitud bigint, p_usuario integer,
  p_nombres text, p_ap_paterno text, p_ap_materno text,
  p_modelo smallint, p_anio smallint, p_kms integer[], p_aceite tipo_aceite, p_inventario text DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  s     solicitud;
  v_id  bigint;
BEGIN
  SELECT * INTO s FROM solicitud WHERE id = p_solicitud;
  IF NOT EXISTS (SELECT 1 FROM caso_solicitud WHERE id = s.caso_id AND clave = 'CORT_MAZDA_CARE') THEN
    RAISE EXCEPTION 'La solicitud no es de Mazda Care';
  END IF;
  IF s.estado NOT IN ('en_cumplimiento','cerrada') THEN
    RAISE EXCEPTION 'La solicitud de Mazda Care no está aprobada';
  END IF;
  IF cardinality(p_kms) = 0 THEN RAISE EXCEPTION 'Marca al menos un servicio'; END IF;

  INSERT INTO certificado_mazda_care
    (folio, solicitud_id, cliente_nombres, cliente_ap_paterno, cliente_ap_materno,
     vin, numero_inventario, modelo_id, anio, tipo_aceite, emitido_por)
  VALUES (lpad(fn_siguiente_folio('MAZDA_CARE')::text, 4, '0'), p_solicitud,
          p_nombres, p_ap_paterno, p_ap_materno, s.vin, p_inventario, p_modelo, p_anio, p_aceite, p_usuario)
  RETURNING id INTO v_id;

  INSERT INTO certificado_servicio (certificado_id, km) SELECT v_id, unnest(p_kms);
  RETURN v_id;
END $$;
```

## 3. Datos iniciales · `03_semilla.sql`

Catálogos, roles, los 18 casos, sus campos obligatorios y la matriz de aprobación propuesta.

```sql
SET search_path TO vistori;

INSERT INTO agencia (clave, nombre) VALUES ('MXL','Mexicali'), ('TIJ','Tijuana'), ('ENS','Ensenada');

INSERT INTO departamento (clave, nombre) VALUES
  ('FI','F&I'), ('REF','Refacciones'), ('SERV','Servicio'), ('VTAS','Ventas');

INSERT INTO modelo (nombre) VALUES
  ('M2S'),('M2HB'),('M3S'),('M3HB'),('CX-3'),('CX-30'),('CX-5'),('CX-50'),('CX-70'),('CX-90'),('BT-50'),('MX-5');

INSERT INTO version_unidad (nombre) VALUES ('i'),('i Sport'),('i Grand Touring'),('Signature');

INSERT INTO servicio_km (km, nombre) VALUES
  (5000,'5K'),(10000,'10K'),(15000,'15K'),(20000,'20K'),(25000,'25K'),
  (30000,'30K'),(35000,'35K'),(40000,'40K'),(50000,'50K');

INSERT INTO tipo_descuento (nombre) VALUES ('Auto nuevo'),('Refacción'),('Servicio');
INSERT INTO garantia_tipo (nombre) VALUES ('Básica'),('Seminuevo'),('Recovery');

INSERT INTO rol (clave, nombre) VALUES
  ('SOLICITANTE','Solicitante'),
  ('GG','Gerencia General'),
  ('DIRECCION','Dirección'),
  ('REFACCIONES','Refacciones'),
  ('ACC_INSTALADO','Accesorio instalado'),
  ('CAJA','Caja'),
  ('SERVICIO_AN','Servicio Autos Nuevos'),
  ('POSTVENTA','Servicios Postventa'),
  ('ADMIN','Administrador');

INSERT INTO parametro (clave, valor, descripcion) VALUES
  ('monto_limite_gg',        '20000', 'Cortesías/descuentos arriba de este monto suman Dirección (POR DEFINIR)'),
  ('dias_recordatorio',      '2',     'Días hábiles sin respuesta antes del recordatorio'),
  ('dias_escalamiento',      '4',     'Días hábiles sin respuesta antes de escalar al suplente'),
  ('motivo_min_caracteres',  '10',    'Longitud mínima del motivo'),
  ('dias_duplicado',         '30',    'Ventana para avisar posibles duplicados por VIN');

-- ---------------------------------------------------------------------
-- Tipos y casos
-- ---------------------------------------------------------------------
INSERT INTO tipo_solicitud (clave, nombre) VALUES
  ('ACC_VENTA','Accesorios para venta'),
  ('CORTESIA','Cortesía'),
  ('FACT_OI','Facturación Orden Interna'),
  ('TRASLADO','Traslado');

INSERT INTO caso_solicitud (tipo_id, clave, subtipo, pide_departamento, requiere_vin, permite_costo_cero, calcula_total)
SELECT t.id, v.clave, v.subtipo, v.depto, v.vin, v.cero, v.calc
FROM (VALUES
  ('ACC_VENTA','ACC_VENTA',            NULL,                    false, true,  false, true),
  ('CORTESIA','CORT_ACCESORIOS',       'Accesorios',            true,  true,  false, true),
  ('CORTESIA','CORT_DESCUENTO',        'Descuento',             false, true,  false, false),
  ('CORTESIA','CORT_GARANTIA',         'Garantía Extendida',    false, true,  false, false),
  ('CORTESIA','CORT_LAVADO',           'Lavado',                false, false, true,  false),
  ('CORTESIA','CORT_REFACCION',        'Refacción',             false, true,  false, false),
  ('CORTESIA','CORT_SERVICIO',         'Servicio',              false, true,  false, false),
  ('CORTESIA','CORT_MAZDA_CARE',       'Solicitar Mazda Care',  false, true,  false, false),
  ('CORTESIA','CORT_TRASLADO',         'Traslado',              false, true,  false, false),
  ('FACT_OI','OI_ACCESORIOS',          'Accesorios',            true,  true,  false, false),
  ('FACT_OI','OI_AVALUO',              'Avalúo',                true,  false, false, false),
  ('FACT_OI','OI_DIAGNOSTICO',         'Diagnóstico',           true,  true,  false, false),
  ('FACT_OI','OI_MANO_OBRA',           'Mano de obra',          true,  true,  false, false),
  ('FACT_OI','OI_MAZDA_CARE',          'Mazda Care',            true,  true,  false, false),
  ('FACT_OI','OI_REFACCION',           'Refacción',             true,  true,  false, false),
  ('FACT_OI','OI_SERVICIO_AN',         'Servicio Autos Nuevos', true,  true,  false, false),
  ('FACT_OI','OI_POSTVENTA',           'Servicios Postventa',   true,  true,  false, false),
  ('TRASLADO','TRASLADO',              NULL,                    false, true,  false, false)
) AS v(tipo, clave, subtipo, depto, vin, cero, calc)
JOIN tipo_solicitud t ON t.clave = v.tipo;

-- Histórico de Jotform: "Otros" existe en datos viejos pero ya no en el menú
INSERT INTO caso_solicitud (tipo_id, clave, subtipo, pide_departamento, activo)
SELECT id, 'OI_OTROS', 'Otros', true, false FROM tipo_solicitud WHERE clave = 'FACT_OI';

-- ---------------------------------------------------------------------
-- Campos obligatorios por caso (además de cliente, VIN, departamento y costo)
-- ---------------------------------------------------------------------
INSERT INTO caso_campo (caso_id, campo, orden)
SELECT c.id, v.campo, v.orden
FROM (VALUES
  ('ACC_VENTA','fecha_instalacion',1),('ACC_VENTA','color',2),('ACC_VENTA','accesorios',3),
  ('CORT_ACCESORIOS','motivo',1),('CORT_ACCESORIOS','fecha_instalacion',2),('CORT_ACCESORIOS','accesorios',3),
  ('CORT_DESCUENTO','modelo_id',1),('CORT_DESCUENTO','version_id',2),('CORT_DESCUENTO','tipo_descuento_id',3),('CORT_DESCUENTO','motivo',4),
  ('CORT_GARANTIA','modelo_id',1),('CORT_GARANTIA','version_id',2),('CORT_GARANTIA','garantia_tipo_id',3),('CORT_GARANTIA','motivo',4),
  ('CORT_LAVADO','numero_orden',1),('CORT_LAVADO','motivo',2),
  ('CORT_REFACCION','refaccion',1),('CORT_REFACCION','motivo',2),
  ('CORT_SERVICIO','motivo',1),
  ('CORT_MAZDA_CARE','servicio_km_id',1),('CORT_MAZDA_CARE','otorgado_por',2),('CORT_MAZDA_CARE','motivo',3),
  ('CORT_TRASLADO','modelo_id',1),('CORT_TRASLADO','version_id',2),('CORT_TRASLADO','color',3),
  ('CORT_TRASLADO','origen_id',4),('CORT_TRASLADO','destino_id',5),('CORT_TRASLADO','archivo:carta_responsiva',6),('CORT_TRASLADO','motivo',7),
  ('OI_ACCESORIOS','motivo',1),
  ('OI_AVALUO','marca_modelo_anio',1),('OI_AVALUO','numero_orden',2),('OI_AVALUO','link_clear_mechanic',3),
  ('OI_DIAGNOSTICO','numero_orden',1),('OI_DIAGNOSTICO','motivo',2),
  ('OI_MANO_OBRA','numero_orden',1),('OI_MANO_OBRA','motivo',2),
  ('OI_MAZDA_CARE','folio_mazda_care',1),('OI_MAZDA_CARE','numero_orden',2),('OI_MAZDA_CARE','servicio_km_id',3),
  ('OI_MAZDA_CARE','otorgado_por',4),('OI_MAZDA_CARE','archivo:evidencia_mazda_care',5),
  ('OI_REFACCION','refaccion',1),('OI_REFACCION','motivo',2),
  ('OI_SERVICIO_AN','numero_orden',1),('OI_SERVICIO_AN','servicio_km_id',2),('OI_SERVICIO_AN','motivo',3),
  ('OI_POSTVENTA','numero_orden',1),('OI_POSTVENTA','servicio_km_id',2),('OI_POSTVENTA','motivo',3),
  ('TRASLADO','modelo_id',1),('TRASLADO','version_id',2),('TRASLADO','origen_id',3),('TRASLADO','destino_id',4),
  ('TRASLADO','archivo:recibo_pago',5),('TRASLADO','archivo:carta_responsiva',6)
) AS v(caso, campo, orden)
JOIN caso_solicitud c ON c.clave = v.caso;

-- ---------------------------------------------------------------------
-- Matriz de aprobación (versión propuesta; ajustar con las decisiones pendientes)
-- monto_minimo = 'LIM' -> se toma de parametro.monto_limite_gg
-- ---------------------------------------------------------------------
INSERT INTO regla_paso (caso_id, orden, tipo, nombre, rol_id, monto_minimo)
SELECT c.id, v.orden, v.tipo::tipo_paso, v.nombre, r.id,
       CASE WHEN v.monto = 'LIM' THEN (SELECT valor::numeric FROM parametro WHERE clave = 'monto_limite_gg') END
FROM (VALUES
  ('ACC_VENTA',       1,'aprobacion',  'Aprobación Refacciones', 'REFACCIONES', NULL),
  ('ACC_VENTA',       2,'cumplimiento','Pedido generado',        'REFACCIONES', NULL),
  ('ACC_VENTA',       3,'cumplimiento','Accesorio instalado',    'ACC_INSTALADO', NULL),
  ('ACC_VENTA',       4,'cumplimiento','Caja',                   'CAJA', NULL),

  ('CORT_REFACCION',  1,'aprobacion',  'Aprobación GG',          'GG', NULL),
  ('CORT_REFACCION',  2,'aprobacion',  'Aprobación Dirección',   'DIRECCION', 'LIM'),
  ('CORT_REFACCION',  3,'cumplimiento','Pedido Refacciones',     'REFACCIONES', NULL),
  ('CORT_REFACCION',  4,'cumplimiento','Caja',                   'CAJA', NULL),

  ('CORT_SERVICIO',   1,'aprobacion',  'Aprobación GG',          'GG', NULL),
  ('CORT_SERVICIO',   2,'aprobacion',  'Aprobación Dirección',   'DIRECCION', 'LIM'),
  ('CORT_SERVICIO',   3,'cumplimiento','Pedido Refacciones',     'REFACCIONES', NULL),
  ('CORT_SERVICIO',   4,'cumplimiento','Caja',                   'CAJA', NULL),

  ('CORT_LAVADO',     1,'aprobacion',  'Aprobación GG',          'GG', NULL),
  ('CORT_LAVADO',     2,'cumplimiento','Caja',                   'CAJA', NULL),

  ('CORT_ACCESORIOS', 1,'aprobacion',  'Aprobación GG',          'GG', NULL),
  ('CORT_ACCESORIOS', 2,'aprobacion',  'Aprobación Dirección',   'DIRECCION', 'LIM'),
  ('CORT_ACCESORIOS', 3,'cumplimiento','Accesorio instalado',    'ACC_INSTALADO', NULL),
  ('CORT_ACCESORIOS', 4,'cumplimiento','Caja',                   'CAJA', NULL),

  ('CORT_DESCUENTO',  1,'aprobacion',  'Aprobación GG',          'GG', NULL),
  ('CORT_DESCUENTO',  2,'aprobacion',  'Aprobación Dirección',   'DIRECCION', 'LIM'),
  ('CORT_DESCUENTO',  3,'cumplimiento','Descuento aplicado',     'CAJA', NULL),

  ('CORT_GARANTIA',   1,'aprobacion',  'Aprobación GG',          'GG', NULL),
  ('CORT_GARANTIA',   2,'cumplimiento','Pedido generado',        'REFACCIONES', NULL),

  ('CORT_MAZDA_CARE', 1,'aprobacion',  'Aprobación GG',          'GG', NULL),
  ('CORT_MAZDA_CARE', 2,'cumplimiento','Pedido y certificado',   'REFACCIONES', NULL),

  ('CORT_TRASLADO',   1,'aprobacion',  'Aprobación GG',          'GG', NULL),
  ('CORT_TRASLADO',   2,'aprobacion',  'Aprobación Dirección',   'DIRECCION', NULL),

  ('TRASLADO',        1,'aprobacion',  'Aprobación GG',          'GG', NULL),
  ('TRASLADO',        2,'aprobacion',  'Aprobación Dirección',   'DIRECCION', NULL),

  ('OI_AVALUO',       1,'aprobacion',  'Aprobación GG',          'GG', NULL),
  ('OI_AVALUO',       2,'cumplimiento','Caja',                   'CAJA', NULL),

  ('OI_ACCESORIOS',   1,'aprobacion',  'Aprobación GG',          'GG', NULL),
  ('OI_ACCESORIOS',   2,'aprobacion',  'Aprobación Dirección',   'DIRECCION', NULL),
  ('OI_ACCESORIOS',   3,'cumplimiento','Caja',                   'CAJA', NULL),
  ('OI_DIAGNOSTICO',  1,'aprobacion',  'Aprobación GG',          'GG', NULL),
  ('OI_DIAGNOSTICO',  2,'aprobacion',  'Aprobación Dirección',   'DIRECCION', NULL),
  ('OI_DIAGNOSTICO',  3,'cumplimiento','Caja',                   'CAJA', NULL),
  ('OI_MANO_OBRA',    1,'aprobacion',  'Aprobación GG',          'GG', NULL),
  ('OI_MANO_OBRA',    2,'aprobacion',  'Aprobación Dirección',   'DIRECCION', NULL),
  ('OI_MANO_OBRA',    3,'cumplimiento','Caja',                   'CAJA', NULL),
  ('OI_MAZDA_CARE',   1,'aprobacion',  'Aprobación GG',          'GG', NULL),
  ('OI_MAZDA_CARE',   2,'aprobacion',  'Aprobación Dirección',   'DIRECCION', NULL),
  ('OI_MAZDA_CARE',   3,'cumplimiento','Caja',                   'CAJA', NULL),
  ('OI_REFACCION',    1,'aprobacion',  'Aprobación GG',          'GG', NULL),
  ('OI_REFACCION',    2,'aprobacion',  'Aprobación Dirección',   'DIRECCION', NULL),
  ('OI_REFACCION',    3,'cumplimiento','Caja',                   'CAJA', NULL),
  ('OI_SERVICIO_AN',  1,'aprobacion',  'Aprobación Servicio AN', 'SERVICIO_AN', NULL),
  ('OI_SERVICIO_AN',  2,'aprobacion',  'Aprobación Dirección',   'DIRECCION', NULL),
  ('OI_SERVICIO_AN',  3,'cumplimiento','Caja',                   'CAJA', NULL),
  ('OI_POSTVENTA',    1,'aprobacion',  'Aprobación Postventa',   'POSTVENTA', NULL),
  ('OI_POSTVENTA',    2,'aprobacion',  'Aprobación Dirección',   'DIRECCION', NULL),
  ('OI_POSTVENTA',    3,'cumplimiento','Caja',                   'CAJA', NULL)
) AS v(caso, orden, tipo, nombre, rol, monto)
JOIN caso_solicitud c ON c.clave = v.caso
JOIN rol r ON r.clave = v.rol;
```

## 4. Consultas · `04_consultas.sql`

Los valores fijos marcados con `-- :parametro` se reemplazan por parámetros en la aplicación.

```sql
SET search_path TO vistori;

-- Q1. Formulario: casos activos de un tipo y los campos que pide cada uno
SELECT c.clave, c.subtipo, c.pide_departamento, c.requiere_vin,
       array_agg(cc.campo ORDER BY cc.orden) FILTER (WHERE cc.campo IS NOT NULL) AS campos
  FROM caso_solicitud c
  JOIN tipo_solicitud t ON t.id = c.tipo_id
  LEFT JOIN caso_campo cc ON cc.caso_id = c.id
 WHERE t.clave = 'CORTESIA' AND c.activo
 GROUP BY c.id
 ORDER BY c.subtipo;

-- Q2. Aviso de posible duplicado (mismo VIN y caso en los últimos N días)
SELECT s.folio, s.estado, s.creado_en, u.nombre AS solicitante
  FROM solicitud s
  JOIN usuario u ON u.id = s.solicitante_id
 WHERE s.vin = '3MDDJBTV9SMS25014'
   AND s.caso_id = (SELECT id FROM caso_solicitud WHERE clave = 'CORT_DESCUENTO')
   AND s.estado NOT IN ('cancelada','rechazada')
   AND s.creado_en >= now() - make_interval(days => (SELECT valor::int FROM parametro WHERE clave = 'dias_duplicado'));

-- Q3. Bandeja de un aprobador: pasos pendientes de sus roles (o de quien suple),
--     nunca sus propias solicitudes
SELECT p.id AS paso_id, s.folio, t.nombre AS tipo, c.subtipo, s.cliente_nombre,
       s.costo_total, p.nombre AS paso, p.asignado_en,
       now() - p.asignado_en AS esperando
  FROM solicitud_paso p
  JOIN solicitud s      ON s.id = p.solicitud_id
  JOIN caso_solicitud c ON c.id = s.caso_id
  JOIN tipo_solicitud t ON t.id = c.tipo_id
 WHERE p.estado = 'pendiente'
   AND s.solicitante_id <> 2                       -- :usuario_id
   AND EXISTS (SELECT 1 FROM usuario_rol ur
                WHERE ur.rol_id = p.rol_id
                  AND (ur.usuario_id = 2 OR ur.suplente_id = 2)
                  AND (ur.agencia_id IS NULL OR ur.agencia_id = s.agencia_id))
 ORDER BY p.asignado_en;

-- Q4. "Mis solicitudes": estado y paso actual
SELECT s.folio, t.nombre AS tipo, c.subtipo, s.estado, s.costo_total, s.creado_en,
       (SELECT p.nombre FROM solicitud_paso p
         WHERE p.solicitud_id = s.id AND p.estado = 'pendiente') AS paso_actual
  FROM solicitud s
  JOIN caso_solicitud c ON c.id = s.caso_id
  JOIN tipo_solicitud t ON t.id = c.tipo_id
 WHERE s.solicitante_id = 1                        -- :usuario_id
 ORDER BY s.creado_en DESC;

-- Q5. Bitácora completa de una solicitud
SELECT h.creado_en, u.nombre, h.accion, h.estado_anterior, h.estado_nuevo, p.nombre AS paso, h.comentario
  FROM solicitud_historial h
  LEFT JOIN usuario u       ON u.id = h.usuario_id
  LEFT JOIN solicitud_paso p ON p.id = h.paso_id
 WHERE h.solicitud_id = 1                          -- :solicitud_id
 ORDER BY h.creado_en, h.id;

-- Q6. Recordatorios y escalamiento (lo corre un job diario; días hábiles = lun-vie)
WITH pend AS (
  SELECT p.*, s.folio, s.agencia_id,
         (SELECT count(*) FROM generate_series(p.asignado_en::date + 1, current_date, '1 day') d
           WHERE extract(isodow FROM d) < 6) AS dias_habiles
    FROM solicitud_paso p
    JOIN solicitud s ON s.id = p.solicitud_id
   WHERE p.estado = 'pendiente'
)
SELECT pend.folio, pend.nombre AS paso, pend.dias_habiles,
       CASE WHEN pend.dias_habiles >= (SELECT valor::int FROM parametro WHERE clave = 'dias_escalamiento') THEN 'escalar'
            WHEN pend.dias_habiles >= (SELECT valor::int FROM parametro WHERE clave = 'dias_recordatorio')  THEN 'recordar'
       END AS accion
  FROM pend
 WHERE pend.dias_habiles >= (SELECT valor::int FROM parametro WHERE clave = 'dias_recordatorio');

-- Q7. Dashboard: indicadores (solicitudes, costo total, promedio, solicitantes)
--     por defecto cuenta sólo en_cumplimiento y cerradas
SELECT count(*)                          AS solicitudes,
       COALESCE(sum(costo_total), 0)     AS costo_total,
       round(avg(costo_total), 2)        AS promedio,
       count(DISTINCT solicitante_id)    AS solicitantes
  FROM solicitud
 WHERE estado IN ('en_cumplimiento','cerrada')
   AND creado_en >= date '2026-01-01' AND creado_en < date '2027-01-01';

-- Q8. Tendencia y monto por mes
SELECT date_trunc('month', creado_en)::date AS mes,
       count(*) AS solicitudes,
       sum(costo_total) AS monto
  FROM solicitud
 WHERE estado IN ('en_cumplimiento','cerrada')
 GROUP BY 1 ORDER BY 1;

-- Q9. Cortesías por subtipo y mes (equivale a la pestaña "Cortesías Vistori")
SELECT c.subtipo,
       to_char(s.creado_en, 'YYYY-MM') AS mes,
       count(*) AS cantidad,
       sum(s.costo_total) AS monto
  FROM solicitud s
  JOIN caso_solicitud c ON c.id = s.caso_id
  JOIN tipo_solicitud t ON t.id = c.tipo_id AND t.clave = 'CORTESIA'
 WHERE s.estado IN ('en_cumplimiento','cerrada')
 GROUP BY c.subtipo, mes
 ORDER BY mes, c.subtipo;

-- Q10. Órdenes internas por subtipo y departamento de cargo
SELECT c.subtipo, d.nombre AS departamento, count(*) AS cantidad, sum(s.costo_total) AS monto
  FROM solicitud s
  JOIN caso_solicitud c ON c.id = s.caso_id
  JOIN tipo_solicitud t ON t.id = c.tipo_id AND t.clave = 'FACT_OI'
  LEFT JOIN departamento d ON d.id = s.departamento_id
 WHERE s.estado IN ('en_cumplimiento','cerrada')
 GROUP BY c.subtipo, d.nombre
 ORDER BY monto DESC NULLS LAST;

-- Q11. Solicitudes por agencia
SELECT a.nombre AS agencia, count(*) AS solicitudes, sum(s.costo_total) AS monto
  FROM solicitud s
  LEFT JOIN agencia a ON a.id = s.agencia_id
 GROUP BY a.nombre ORDER BY solicitudes DESC;

-- Q12. Semáforo: tiempo en aprobación de lo que sigue abierto
SELECT s.folio, s.estado, now() - s.enviado_en AS abierta_hace,
       CASE WHEN now() - s.enviado_en <= interval '2 days' THEN 'verde'
            WHEN now() - s.enviado_en <= interval '5 days' THEN 'amarillo'
            ELSE 'rojo' END AS semaforo
  FROM solicitud s
 WHERE s.estado IN ('en_aprobacion','en_cumplimiento')
 ORDER BY abierta_hace DESC;

-- Q13. Exportación (columnas de la pestaña "Datos")
SELECT s.creado_en::date AS "Fecha", u.nombre AS "Solicitante", s.cliente_nombre AS "Cliente",
       t.nombre || COALESCE(' · ' || c.subtipo, '') AS "Tipo",
       s.costo_total AS "Costo", a.nombre AS "Agencia", s.estado AS "Estatus"
  FROM solicitud s
  JOIN usuario u        ON u.id = s.solicitante_id
  JOIN caso_solicitud c ON c.id = s.caso_id
  JOIN tipo_solicitud t ON t.id = c.tipo_id
  LEFT JOIN agencia a   ON a.id = s.agencia_id
 ORDER BY s.creado_en DESC;

-- Q14. Validar folio Mazda Care al facturar un servicio:
--      el folio existe, es del mismo VIN, incluye el km y no se ha consumido
SELECT cs.certificado_id, cs.km, cs.consumido_por IS NULL AS disponible
  FROM certificado_mazda_care cm
  JOIN certificado_servicio cs ON cs.certificado_id = cm.id
  JOIN solicitud s  ON s.id = 3                    -- :solicitud OI_MAZDA_CARE
  JOIN servicio_km k ON k.id = s.servicio_km_id
 WHERE cm.activo
   AND cm.folio = s.folio_mazda_care
   AND cm.vin = s.vin
   AND cs.km = k.km;

-- Q15. Consumir el servicio (en la misma transacción que cierra la orden interna)
UPDATE certificado_servicio cs
   SET consumido_por = s.id, consumido_en = now()
  FROM solicitud s, certificado_mazda_care cm, servicio_km k
 WHERE s.id = 3                                    -- :solicitud
   AND cm.id = cs.certificado_id AND cm.folio = s.folio_mazda_care AND cm.vin = s.vin AND cm.activo
   AND k.id = s.servicio_km_id AND cs.km = k.km
   AND cs.consumido_por IS NULL
RETURNING cs.certificado_id, cs.km;
```

## 5. Ejemplo de uso

```sql
SET search_path TO vistori;

-- crear borrador (descuento)
INSERT INTO solicitud (caso_id, solicitante_id, agencia_id, cliente_nombre, vin, costo_total, motivo,
                       modelo_id, version_id, tipo_descuento_id)
SELECT id, :usuario, 1, 'Cliente', '3MDDJBTV9SMS25014', 42460, 'Descuento autorizado por cierre', 1, 1, 1
  FROM caso_solicitud WHERE clave = 'CORT_DESCUENTO'
RETURNING id, folio;

SELECT fn_campos_faltantes(:solicitud);          -- {} = lista para enviar
SELECT fn_enviar_solicitud(:solicitud, :usuario);

-- el aprobador resuelve su paso pendiente
SELECT fn_resolver_paso(:paso, :aprobador, 'aprobar');
SELECT fn_resolver_paso(:paso, :aprobador, 'devolver', 'Falta el detalle del motivo');
SELECT fn_resolver_paso(:paso, :aprobador, 'rechazar', 'No procede');
SELECT fn_resolver_paso(:paso, :caja,      'hecho');   -- paso de cumplimiento
```
