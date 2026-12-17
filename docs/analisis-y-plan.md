# Mazda Vistori: análisis y plan

Fuentes: los cuatro documentos de `base_conocimiento/` (ficha de arquitectura, reglas de negocio y plan de acción, análisis de tabla y tracking, base de datos PostgreSQL).

## 1. Qué resuelve

Hoy las agencias piden por Jotform cuatro tipos de solicitud: accesorios para venta, cortesías, facturación de órdenes internas y traslados. Entre agosto de 2025 y diciembre de 2026 se juntaron 1,514 respuestas. Jotform no tiene una ruta de aprobación por rol, no lleva el estado de cada paso y no maneja suplentes. Cada aprobador recibe correos sueltos.

Vistori convierte cada respuesta en una **solicitud** con un caso (tipo y subtipo, 18 en total). Al enviarse, el caso copia su ruta de la **matriz de aprobación**: pasos de aprobación y de cumplimiento, cada uno asignado a un **rol**, no a un correo. Un rol tiene uno o más titulares por agencia, y cada titular tiene un suplente.

Estados: `borrador → en_aprobacion → en_cumplimiento → cerrada`, más `devuelta`, `rechazada` y `cancelada`.

## 2. Fases

| Fase | Contenido | Estado |
|---|---|---|
| 0 | Decisiones de negocio pendientes | Respondidas; aplicadas en `db/init/04–06` |
| 1 | Usuarios, roles, suplentes, catálogos, parámetros, matriz, inicio de sesión con Google | **Hecha** |
| 2 | Captura: formulario dinámico por caso, validaciones, archivos, borradores, "Mis solicitudes" con seguimiento | **Hecha** (ver §4b) |
| 3 | Motor de aprobación: bandeja por rol, aprobar, devolver, rechazar, recordatorios, escalamiento al suplente | **Hecha** (ver §4c) |
| 4 | Cumplimiento y cierre: pedido, instalación, Caja, certificado Mazda Care (folio de 4 dígitos), días festivos | **Hecha** (ver §4d) |
| 5 | Reportes, migración de las 1,514 respuestas de Jotform, salida de Jotform; clientes y VIN desde QBI | **Hecha en código** (ver §4e); falta importar el export real y operar en paralelo ([salida.md](salida.md)) |

## 3. Decisiones de la Fase 0 ya aplicadas

| Tema | Decisión | Dónde |
|---|---|---|
| Servicios Postventa, nivel 2 | Gerencia General | `04`: paso 2 de `OI_POSTVENTA` |
| Servicio Autos Nuevos, nivel 2 | Dirección, renombrada "Dirección General de Marca" | `04`: rol `DIRECCION` |
| Avalúo | Sólo Gerencia General | Semilla original |
| Cortesía de refacción | GG y, arriba del límite de monto, Dirección | `04`: `regla_paso.usa_limite_monto` |
| Límite de monto | Se define en el módulo de administración, se lee al enviar cada solicitud | `04`: `fn_enviar_solicitud` lee `parametro.monto_limite_gg` |
| Orden de firmas | GG y luego Dirección, en secuencia | Matriz |
| Refacciones | Firman los dos titulares | `04`: `requiere_todos = true` en `ACC_VENTA` |
| Traslado normal y traslado de cortesía | Siguen separados | Semilla original |
| Destinatarios de avisos (Garantía Extendida, Mazda Care) | Rol nuevo `AVISO_GMC`, personas por confirmar | `04` |
| "Descripción de consumibles" | Se elimina | No se creó |
| Caja y suplentes | Se definen en administración | Módulo Roles y suplentes |
| Marcas | Mazda, Ford, Toyota y Polaris; cada usuario ve sólo su marca; el superusuario ve todas | `05` |
| Agencias | Mexicali, Tijuana y Ensenada | Semilla |

### Actualización de ruta aprobada el 16 de diciembre de 2026

Para las solicitudes nuevas, las únicas aprobaciones serán **Gerencia General** y después **Dirección General de Marca**, en ese orden y sin depender del monto ni del tipo de solicitud. Los pasos de cumplimiento (pedido, instalación, Caja y demás) se conservan después de ambas aprobaciones. Las solicitudes que ya estaban en curso conservan la ruta que copiaron al enviarse. La migración `14_aprobacion_gerencia_direccion.sql` aplica este cambio sin alterar la ruta guardada en esas solicitudes.

## 4. Qué incluye la Fase 1

**Backend** (`backend/app/modules`):

- `usuarios`: alta, edición, activar o desactivar, asignación de roles por agencia. Un administrador de marca sólo ve y da de alta usuarios de su marca. Sólo el superusuario asigna el rol de administrador. Nadie se desactiva a sí mismo.
- `roles`: titulares de cada rol, qué hace, en cuántos casos aparece. Gerencia General y el administrador asignan suplentes.
- `catalogos`: nueve catálogos declarados en un solo lugar (agencias, marcas, modelos, versiones, departamentos, servicios por kilometraje, tipos de descuento, garantías, concesionarios). El formulario del frontend se arma desde esa declaración. Los valores no se borran: se desactivan.
- `parametros`: límite de monto, recordatorio, escalamiento, largo mínimo del motivo, ventana de duplicados. Cada uno con mínimo, máximo y la marca de "confirmado".
- `matriz`: los 18 casos con su ruta, qué pasos tienen titular y qué falta. `/api/matriz/preparacion` calcula lo que falta para empezar a capturar.
- `auth`: Google OAuth con `state`, cookie JWT `HttpOnly`, sólo entran correos dados de alta y activos. En desarrollo, acceso sin Google.
- Auditoría: cada alta, cambio de rol, suplente, catálogo o parámetro queda en `auditoria`.

**Frontend**: Preparación (inicio), Matriz de aprobación, Usuarios, Roles y suplentes, Catálogos, Parámetros, buscador `Ctrl K` de personas, casos y páginas.

**Diseño**: estilo *framed sheet*: marco gris, el trabajo en una hoja blanca, IBM Plex Sans. El único color fuerte es el vino de la marca (#8c1d2b), reservado para la **línea de ruta**: círculos para aprobación, rombos para cumplimiento, hueco para pasos que sólo aplican por monto, anillo doble cuando firman los dos titulares y rojo cuando el rol no tiene titular.

## 4b. Qué incluye la Fase 2

- **Nueva solicitud en dos pasos.** Primero tipo y subtipo, con un resumen al lado: qué se va a capturar, por dónde pasa y si algún rol de la ruta no tiene titular. Al pulsar "Empezar a capturar" se crea el borrador con folio.
- **Formulario por caso.** Los campos salen de `caso_campo` y de las banderas del caso (`requiere_vin`, `pide_departamento`, `calcula_total`). Se agrupan en "Cliente y unidad" y "Detalle"; Accesorios para venta lleva una tabla de renglones cuyo total calcula la base. Todos los casos piden VIN (Lavado y Avalúo desde la migración 15). Detalle sigue el orden del Jotform por caso (`ordenDetalle`): motivo primero, departamento al inicio en órdenes internas o tras el motivo, costo antes del link y de los documentos; la tabla de accesorios y los documentos obligatorios van dentro de Detalle; Lavado no pide costo y se guarda en 0.
- **Validaciones**, las mismas en pantalla y en la API:
  - VIN: 17 caracteres sin I, O ni Q, en mayúsculas.
  - Costo: mayor que 0 con dos decimales; Lavado acepta 0.
  - Origen distinto del destino. La fecha de instalación no puede ser anterior a la solicitud.
  - Clear Mechanic debe ser un enlace http(s). Número de orden sólo dígitos. Folio Mazda Care de 4 dígitos.
  - El motivo tiene un largo mínimo, que se ajusta en Parámetros. Los catálogos deben estar activos y el modelo debe ser de la marca.
- **Borrador.** Se guarda incompleto; el panel "Falta para enviar" lleva a cada campo. Al enviar, la API revisa todo otra vez con `fn_campos_faltantes` y responde con la lista de lo que falta.
- **Documentos.** Se aceptan PDF, JPG, PNG y WEBP, reconocidos por su contenido y no por la extensión. El tamaño máximo es el parámetro `archivo_max_mb` (10 MB). Un documento obligatorio reemplaza al anterior; "Otro documento" admite hasta 10. Se guardan en el volumen `archivos` (`/srv/archivos/{solicitud}/`).
- **Posible duplicado.** Se avisa sin bloquear cuando el mismo VIN pidió el mismo caso en los últimos `dias_duplicado` días.
- **Mis solicitudes.** Pestañas Por atender (borradores y devueltas), En curso y Terminadas, con búsqueda por folio, cliente o VIN. Cada renglón muestra el avance por pasos y quién la tiene ahora. El administrador ve también las de toda su marca.
- **Seguimiento.** Una línea de tiempo de la ronda vigente con estado, persona y tiempo de cada paso, más la bitácora. Mientras es borrador se muestra la ruta prevista con el costo actual: Dirección aparece "No aplica" si no rebasa el límite.
- **Cancelar** se puede en borrador, en aprobación o devuelta, con un motivo opcional.
- **Permisos.** Sólo el solicitante edita, y sólo en borrador o devuelta. Ven la solicitud el solicitante, quien participa en su ruta y el administrador de la marca.
- **Inicio.** Quien tiene el rol Solicitante entra a "Mis solicitudes"; los demás, a Preparación.

Endpoints nuevos (`/api/solicitudes`):

| Método | Ruta | Uso |
|---|---|---|
| GET | `/opciones` | Casos que puede capturar, con sus campos y archivos, catálogos y parámetros |
| GET | `?alcance=mias\|todas` | La lista (`todas`, sólo para el administrador) |
| POST, GET, PATCH | `/`, `/{id}` | Crear, ver y guardar el borrador |
| POST | `/{id}/enviar`, `/{id}/cancelar` | Enviar o cancelar |
| POST, GET, DELETE | `/{id}/archivos[/{archivo}]` | Subir, ver y quitar documentos |

Migraciones: `07_captura.sql` (parámetro `archivo_max_mb`, límites de largo, índice VIN + caso y `fn_posibles_duplicados`) y `08_corrige_faltantes.sql`. El `02_funciones.sql` original concatenaba `'vin'` a un `text[]` sin conversión de tipo, y `fn_campos_faltantes` fallaba con "malformed array literal". La 08 lo corrige sin tocar el archivo original.

## 4c. Qué incluye la Fase 3

**Quién responde un paso** (`fn_responsables_paso`). Responden los titulares del rol de la agencia y la marca de la solicitud, excepto quien la capturó. El suplente de un titular entra en tres casos:

- `propia`: el titular es quien solicita. Aplica la regla de roles 2 y la condicional 8.
- `inactivo`: el titular está dado de baja.
- `escalado`: pasaron los días de escalamiento. El titular la conserva y el suplente también puede resolverla.

**Acciones** (`fn_resolver_paso`, reescrita en `09_motor.sql`):

- **Aprobar** con comentario opcional. Si hay otro nivel, avisa al solicitante y al siguiente responsable. Con la última aprobación avisa "aprobada" al solicitante y, en Garantía Extendida y Mazda Care, a la lista `AVISO_GMC`.
- **Firmar**: en un paso con `requiere_todos` (Refacciones), cada titular firma, o su suplente en su nombre (tabla `solicitud_paso_firma`). El paso se aprueba con la última firma.
- **Devolver para corrección**, con motivo obligatorio. Queda `devuelta`; al reenviarla empieza una ronda nueva desde el nivel 1.
- **Rechazar**, con motivo obligatorio. Termina la solicitud y no se reabre; la pantalla pide confirmar.
- Cancelar ahora avisa a quien tenía la solicitud pendiente.

**Por aprobar** (bandeja, `/bandeja`):

- Lista lo que le toca al usuario, de la más antigua a la más nueva.
- Cada renglón dice el nivel o las firmas, y si la recibe como suplente.
- Muestra los días hábiles que lleva esperando: gris a tiempo, ámbar si pasó el recordatorio, rojo si escaló.
- La pestaña "Resueltas" guarda lo que respondió en los últimos 60 días.
- El menú muestra cuántas tiene, en rojo sólo si alguna pasó del recordatorio. Es la página de inicio de quien aprueba.

**Respuesta.** En la solicitud, a quien le toca le aparece el panel "Te toca responder" arriba del seguimiento. La línea de tiempo muestra firmas, días hábiles, recordatorio y escalamiento.

**Recordatorios y escalamiento** (`fn_revisar_vencidos`):

- Corre dentro de la API cada `TAREAS_SEGUNDOS` (60). Un candado de PostgreSQL evita que dos procesos la corran a la vez.
- Cuenta días hábiles en hora de Baja California (`fn_dias_habiles`). Desde la Fase 4 van de lunes a sábado, sin los días festivos del catálogo.
- A los `dias_recordatorio` días manda un recordatorio a quien tiene el paso. A los `dias_escalamiento` escala al suplente, con aviso y registro en la bitácora.
- El administrador puede correrla al momento con `POST /api/bandeja/revisar`.

**Avisos.** Cada evento queda en `notificacion`, con quién lo hizo, el paso y el comentario.

- La campana de la barra superior los muestra, con los no leídos.
- Al abrir la solicitud, sus avisos se marcan como leídos.
- El acuse de envío nace leído (`10_acuse_leido.sql`): va por correo, pero no ensucia la campana.

**Correo.**

- Con `SMTP_HOST` configurado, la misma tarea manda cada aviso. Incluye folio, tipo y subtipo, cliente, costo y enlace, como piden las reglas.
- Si falla, reintenta hasta 3 veces y guarda el error. Los avisos de más de 2 días ya no se mandan.
- Sin SMTP no sale ningún correo; la campana sigue funcionando.

Endpoints nuevos:

| Método | Ruta | Uso |
|---|---|---|
| GET | `/api/bandeja`, `/api/bandeja/resumen` | Pendientes y resueltas; contadores del menú |
| POST | `/api/bandeja/pasos/{paso}/resolver` | `{accion: aprobar\|devolver\|rechazar, comentario}` |
| POST | `/api/bandeja/revisar` | Recordatorios y escalamiento ahora (administrador) |
| GET, POST | `/api/notificaciones`, `/api/notificaciones/leer` | La campana |

La sesión trae `permisos.bandeja`: el usuario tiene, o suple, un rol con pasos de aprobación.

## 4d. Qué incluye la Fase 4

Migración `11_cumplimiento.sql` y módulo `backend/app/modules/certificados`.

**Días hábiles y festivos.**

- `fn_dias_habiles` cuenta de lunes a sábado y descuenta los días activos de la tabla `dia_festivo`.
- El catálogo "Días festivos" (Catálogos) viene cargado con los descansos obligatorios de la LFT de 2026 a 2028. Admite alta, edición y desactivación como cualquier otro catálogo, y es el primero con un campo de fecha.
- Parámetros explica el recordatorio y el escalamiento con días de lunes a sábado.

**Pasos de cumplimiento** (Pedido generado, Pedido Refacciones, Accesorio instalado, Descuento aplicado, Caja, Pedido y certificado):

- Aparecen en la **Bandeja**: antes "Por aprobar", ahora la renombré porque también trae lo que hay que cumplir. Cada renglón dice qué pide el paso.
- En la solicitud, el responsable ve "Te toca: {paso}". Puede marcarlo como hecho con su número de referencia, que se rotula según el paso (`regla_paso.referencia_etiqueta`: número de pedido, orden de servicio o folio de factura), o rechazarlo con motivo y confirmación.
- La referencia queda en `solicitud_paso.referencia`, en la línea de tiempo y en el historial. Con el último paso la solicitud se cierra.
- Un paso de cumplimiento no se aprueba ni se devuelve: `fn_resolver_paso` sólo acepta `hecho` o `rechazar`.
- El recordatorio y el escalamiento ahora también corren para los pasos de cumplimiento.

**Certificado Mazda Care** (Cortesía · Mazda Care):

- El paso "Pedido y certificado" (`regla_paso.emite_certificado`) muestra el formulario del certificado. Se proponen los nombres partidos del cliente y el VIN de la solicitud, y se eligen modelo, año, inventario, kilometraje de inicio, aceite y servicios (10K a 80K).
- `fn_emitir_certificado` verifica que el paso esté pendiente y le toque a quien emite, que la solicitud no tenga ya certificado, que el VIN sea válido y no tenga otro certificado activo, y que exista el concesionario de la agencia y la marca. Asigna el folio consecutivo de 4 dígitos (`folio_contador`, sin huecos).
- El PDF (tamaño carta, fpdf2) se genera al emitir y se guarda como adjunto `certificado_pdf`, así que reimprimir da el mismo archivo. Los términos son provisionales: ver [pendientes.md](pendientes.md).
- El paso no se puede marcar como hecho hasta que existe el certificado.
- **Certificados** (`/certificados`, administradores y quien atiende pasos) los lista con búsqueda por folio, VIN o cliente. Cada uno muestra cuáles de sus servicios están incluidos, usados o fuera del plan.

**Validación del folio al facturar** (Facturación Orden Interna · Mazda Care, `caso_solicitud.valida_certificado`):

- `fn_validar_folio_mc` pide que el folio exista y esté activo, sea del mismo VIN y de la misma agencia, incluya el servicio que se factura y que ese servicio no se haya usado en otra orden.
- Mientras se captura, el riel muestra el resultado con lo guardado. Al enviar, la API rechaza el envío y marca el campo del folio.
- Un trigger aparta el servicio al enviar la orden (`certificado_servicio.consumido_por`). Lo libera si la orden se devuelve, se rechaza o se cancela.

Endpoints nuevos:

| Método | Ruta | Uso |
|---|---|---|
| POST | `/api/bandeja/pasos/{paso}/resolver` | Ahora también `{accion: hecho, referencia}` |
| GET | `/api/certificados?q=` | Lista y búsqueda (administrador y bandeja) |
| POST | `/api/certificados` | Emitir, desde el paso "Pedido y certificado" |
| GET | `/api/certificados/{id}`, `/api/certificados/{id}/pdf` | Detalle y PDF (también quien ve la solicitud) |

El detalle de una solicitud trae ahora `certificado`, `validacion_folio`, y en cada paso `referencia`, `referencia_etiqueta` y `emite_certificado`.

## 4e. Qué incluye la Fase 5

Migraciones `12_reportes_migracion.sql` y `13_clientes_qbi.sql`; módulos `reportes`, `migracion` y `clientes` en el backend.

**Reportes** (`/reportes`: administración, Gerencia General y Dirección).

- Filtros en una fila: desde, hasta, tipo, subtipo (según el tipo), agencia, departamento de cargo, solicitante y estado (varios a la vez).
- Indicadores: solicitudes, costo total con promedio, solicitantes y periodo con datos. Sin filtro de estado cuentan sólo las aprobadas (en cumplimiento y cerradas): regla 2. "Por estado" muestra aparte las rechazadas, canceladas y las que siguen en aprobación, y dice que no suman al costo.
- Gráficas de solicitudes por mes y monto por mes (columnas), y por agencia (barras), cada una con su vista de tabla. Los meses sin solicitudes salen en cero.
- Cortesías por subtipo y mes (regla 3), en una matriz con el total de cada subtipo.
- Órdenes internas por subtipo y departamento de cargo (regla 4).
- Tabla de control de las solicitudes abiertas, con semáforo por días hábiles desde el envío: a tiempo, por vencer (desde `semaforo_amarillo_dias`) y vencida (desde `semaforo_rojo_dias`). El semáforo lleva ícono y texto, no sólo color.
- "Exportar Excel" descarga la pestaña Datos con los filtros puestos (regla 6): Fecha, Folio, Solicitante, Cliente, Tipo, Costo, Agencia, Departamento, Estatus y Origen.

**Migración de Jotform** (`/migracion`, administradores).

- Se carga el export (.xlsx o .csv). Vistori reconoce las columnas por su encabezado y guarda el lote sin importar nada todavía.
- La revisión del lote dice cuántos renglones están listos y cuántos se omiten por prueba, duplicado o error; qué caso le toca a cada tipo · subtipo; qué columnas reconoció; qué solicitantes existen y cuáles se crearán inactivos; y los avisos (VIN inválido, costo ilegible, departamento o agencia sin reconocer).
- Los tipos de Jotform que no coinciden con un caso se resuelven con una equivalencia que queda guardada para los siguientes lotes (`jotform_alias`). También se pueden asignar casos inactivos, para el histórico.
- Importar crea las solicitudes en orden de fecha con folio `JF-00001`, sin aprobación ni avisos. Las que en Jotform dicen "Rechazado" entran como rechazadas; las demás, como cerradas. El mismo Submission ID nunca se importa dos veces.
- Deshacer borra lo que creó el lote y los usuarios inactivos que quedaron sin solicitudes. Importar, deshacer y borrar piden confirmación dentro de la app.

**Clientes y VIN desde QBI.**

- En la captura, el campo Cliente busca en el API de QBI por nombre, RFC o teléfono (al menos 3 letras).
- En QBI el cliente no tiene marca, pero sus vehículos sí. Sólo aparecen los clientes con al menos un vehículo de la marca del usuario, y de cada uno sólo esos vehículos. El superusuario ve los de la marca de la solicitud que captura.
- Al elegir al cliente, el VIN se elige entre sus vehículos con modelo, año, color y placas. Si tiene uno solo, se llena solo. También se puede escribir otro VIN. Si el caso pide "Marca, modelo y año" o "Color" y están vacíos, se llenan con los datos del vehículo.
- La solicitud guarda la cuenta de QBI (`solicitud.cliente_cuenta`) junto al nombre. Si el cliente no está en QBI o QBI no responde, "Escríbelo a mano" vuelve al campo de texto, y la cuenta queda vacía.
- El backend revisa hasta 50 coincidencias de QBI, consulta sus vehículos en paralelo y guarda la respuesta 5 minutos en memoria. Una búsqueda nueva tarda unos 4 segundos.

Endpoints nuevos:

| Método | Ruta | Uso |
|---|---|---|
| GET | `/api/reportes/opciones` | Opciones de los filtros y umbrales del semáforo |
| GET | `/api/reportes?desde&hasta&tipo&caso_id&departamento_id&solicitante_id&agencia_id&estado=…` | Tablero (`estado` se repite) |
| GET | `/api/reportes/exportar?…` | Excel con los mismos filtros |
| GET, POST | `/api/migracion/lotes` | Lotes cargados; cargar un export (multipart `archivo`) |
| GET, DELETE | `/api/migracion/lotes/{id}` | Revisión del lote; borrar un lote sin importar |
| POST | `/api/migracion/alias` | Equivalencia tipo de Jotform → caso |
| POST | `/api/migracion/lotes/{id}/importar`, `/deshacer` | Importar y deshacer |
| GET | `/api/clientes?q=&marca_id=` | Clientes de QBI con sus vehículos de la marca (`marca_id` sólo para el superusuario) |
| GET | `/api/clientes/{cuenta}/vehiculos` | Vehículos de la marca de un cliente |

## 5. Pendientes de negocio

Están en [pendientes.md](pendientes.md), con lo que hace falta de cada punto y cómo funciona mientras tanto.

## 6. Notas técnicas

- `fn_enviar_solicitud` copia la ruta al enviar. Un cambio posterior en la matriz o en el límite de monto no afecta a las solicitudes en curso.
- `fn_enviar_solicitud` no deja enviar si el primer paso que aplica no tiene a nadie: la API responde 409 con un mensaje claro.
- `requiere_todos` vale para cualquier paso: si un paso de cumplimiento lo usa, también esperará todas las firmas.
- `caso_solicitud.hist_solicitudes` e `hist_monto` vienen del análisis de Jotform y sirven para priorizar. Pueden quitarse al terminar la migración.
- **Migración de Jotform:**
  - Las solicitudes históricas de Mazda Care que ya tengan certificado en papel deben cargarse en `certificado_mazda_care` con su folio original.
  - Después hay que ajustar `folio_contador` (clave `MAZDA_CARE`) al último folio, para que el consecutivo siga desde ahí.
  - Si hay servicios ya facturados, se marcan en `certificado_servicio.consumido_por`.
- Para los reportes: las fechas de cada paso están en `solicitud_paso` (`asignado_en`, `resuelto_en`), las referencias de cumplimiento en `solicitud_paso.referencia`, y `fn_dias_habiles` da el tiempo en días hábiles.
- **API de QBI:** `QBI_API_URL`, `QBI_API_KEY` y `QBI_TIMEOUT` en `.env`. Sin ellas, la búsqueda responde 503 y el cliente se escribe a mano. El cliente HTTP está en `backend/app/core/qbi.py`. La marca se compara por nombre (`des_marca` de QBI contra `marca.nombre`, sin acentos ni mayúsculas).
- `GET /api/auth/dev-login?correo=…&next=/ruta` abre sesión con un enlace, sólo cuando `DEV_LOGIN` está activo y fuera de producción. Sirve para pruebas automáticas y capturas.
