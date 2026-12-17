-- Fuente: base_conocimiento/Mazda Vistori base de datos PostgreSQL.md (sin cambios)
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
