# Pendientes del desarrollo

Lo que hace falta del negocio para terminar de configurar Vistori. Nada de esto impide usar la app: cada punto dice cómo funciona hoy y qué cambia cuando se resuelva.

Actualizado al cerrar la Fase 5 (16 de diciembre de 2026).

## Personas y roles

1. **Titular de Caja.** Hoy lo tiene Alvaro Chavez (superusuario). Falta confirmar quién es el titular definitivo.
   - Caja es el último paso de 14 de los 18 casos, que suman 1,232 de las 1,505 solicitudes del histórico.
   - Para resolverlo: asignar el rol en Roles y suplentes.
2. **Suplentes.** Ningún titular tiene suplente. Sin ellos:
   - el escalamiento queda en la bitácora, pero no le llega a nadie;
   - si el único titular de un paso es quien capturó la solicitud, ese paso se queda sin responsable;
   - en un paso donde firman todos, como Refacciones, no se pide la firma de quien capturó. Hoy, en las solicitudes de Mario Aguilera basta con la firma de Mauricio Valtierra.
3. **Lista de avisos de Garantía Extendida y Mazda Care (`AVISO_GMC`).** Faltan las 4 personas. El aviso ya se genera, pero hoy no le llega a nadie.
4. **Correos supuestos.** Los de Francisco Stratta, Mauricio Valtierra y Mario Aguilera siguen el patrón `nombre.apellido@autopasion.com.mx`. Hay que confirmarlos antes de cargarlos en producción. El superusuario inicial de `.env` también es supuesto.
5. **DirMXL y GGMXL** quedaron "por tarea por definir".

## Reglas por confirmar

6. **Parámetros.** Siguen los valores de ejemplo:
   - recordatorio a los 2 días hábiles y escalamiento a los 4;
   - largo mínimo del motivo.

   Se cambian en Parámetros. El límite de monto se conserva como parámetro histórico, pero ya no condiciona las aprobaciones de las solicitudes nuevas.
7. **Resuelto por la nueva ruta de aprobación (16 de diciembre de 2026).** Las solicitudes nuevas pasan por Gerencia General y después Dirección General de Marca; la antigua regla de dos niveles de Servicios Postventa ya no aplica. Las solicitudes en curso conservan su ruta original.
8. **Servicios por kilometraje.** Hoy no coinciden:
   - el catálogo, que se usa al capturar una orden interna, va de 5K a 50K;
   - el certificado Mazda Care va de 10K a 80K, de 10 en 10.

   Una orden interna de 5K, 15K, 25K o 35K nunca va a encontrar ese servicio en un certificado. Hay que unificar los dos.
9. **Número de referencia en el cumplimiento.** El número de pedido, la orden de servicio o el folio de factura se pueden capturar al marcar un paso como hecho, pero hoy son opcionales. Falta confirmar si son obligatorios y en qué pasos.
10. **¿El cumplimiento también vence?** El recordatorio y el escalamiento ya corren para los pasos de cumplimiento, igual que para los de aprobación. Si el cumplimiento debe tener otros plazos, o ninguno, hay que decirlo.

## Días hábiles

11. **Días festivos.** Los días hábiles van de lunes a sábado, sin los días del catálogo de días festivos. Viene cargado con los descansos obligatorios de la Ley Federal del Trabajo de 2026 a 2028. Falta saber:
    - si se suman otros días, como Jueves y Viernes Santo o los de la plaza;
    - quién da de alta cada año nuevo. Se hace en Catálogos > Días festivos.

## Certificado Mazda Care

12. **Términos del certificado.** El PDF trae cuatro términos provisionales: es intransferible, sólo vale en la concesionaria que lo expide, cada servicio se usa una vez y los servicios no marcados no están incluidos. Hace falta el texto oficial del plan.
13. **Firma y sello.** El PDF pone el nombre del Gerente General de la agencia sobre la línea de firma. Falta saber si debe llevar una firma digitalizada o un logotipo, o si se firma y sella en papel.
14. **Cancelar o reemitir un certificado.** Hoy no hay pantalla para cancelarlo. Un VIN no puede tener dos certificados activos, así que un error de captura sólo se corrige en la base de datos. Falta definir quién puede cancelar y si se reemite con un folio nuevo.
15. **Agencia del certificado.** La orden interna sólo acepta el folio si se factura en la misma agencia que expidió el certificado, porque "sólo es válido en la concesionaria que lo expide". Falta confirmar que la regla es por agencia y no por razón social.
16. **Datos de los concesionarios.** Sólo está Mazda Mexicali (Automotriz del Valle). Faltan la razón social, el RFC y la dirección de cada agencia que emita certificados, en Catálogos > Concesionarios. Sin ellos no se puede emitir el certificado en esa agencia.

## Infraestructura

17. **Correo (SMTP).** Faltan `SMTP_HOST`, el usuario, la contraseña y el remitente. Sin ellos los avisos sólo aparecen en la campana de la app.
18. **API de QBI por HTTPS.** `QBI_API_URL` es `http://` a una IP, así que la key y los datos de clientes viajan sin cifrar. Conviene publicar el API con HTTPS (o dentro de una red privada) antes de producción, y usar en producción una key propia de Vistori.
19. **Respaldos.** El volumen `archivos` guarda los adjuntos y los PDF de los certificados. Hay que respaldarlo junto con la base de datos.

## Clientes desde QBI

20. **Clientes sin vehículo de la marca.** La búsqueda sólo muestra clientes con al menos un vehículo de la marca del usuario en QBI. Un cliente nuevo, o uno cuyo vehículo no está en QBI, se escribe a mano ("¿No aparece? Escríbelo a mano"). Falta confirmar que así debe ser, o si se muestran todos los clientes y sólo se acotan los VIN.
21. **Marca por nombre.** La marca del vehículo se compara por nombre (`des_marca` de QBI contra Catálogos > Marcas). Si una marca se llama distinto en los dos lados, sus clientes no aparecen.

## Reportes y migración

22. **Export real de Jotform.** La migración se probó con un export sintético con las mismas columnas. Falta el export real de las 1,514 respuestas para revisarlo en Migración antes de importarlo. Los pasos de la salida están en [salida.md](salida.md).
23. **Rechazadas del histórico.** La regla 7 dice "importar con estado Cerrada", pero las que en Jotform dicen "Rechazado" entran como rechazadas, para que no sumen al costo (regla 2). Falta confirmarlo.
24. **Certificados en papel.** Si hay certificados Mazda Care del histórico, hay que cargarlos con su folio original y ajustar el consecutivo `MAZDA_CARE` al último. Falta la lista.
25. **Semáforo.** Por vencer desde 2 días hábiles y vencida desde 5, contados desde el envío (Parámetros). El documento de reglas dejaba el criterio "por definir": confirmar los umbrales, o si el semáforo debe medir el consumo contra un presupuesto.
26. **Quién ve Reportes.** Hoy: administración, Gerencia General y Dirección. Falta confirmar si alguien más.

## Formulario contra Jotform

Comparación con la lógica condicional del Jotform `251676028124051` (dic 2026). Resuelto:

- **Lavado y Avalúo llevan VIN**, como los demás casos (migración 15).
- **"Quién otorgó" se quitó** de los dos casos de Mazda Care: quien autoriza queda en la ruta de aprobación. La columna se conserva para el histórico.
- **El costo de Mazda Care se sigue escribiendo a mano**; no se calcula por servicio.
