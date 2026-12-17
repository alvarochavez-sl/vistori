# Salida de Jotform

Cómo pasar de Jotform a Vistori sin perder solicitudes. Lo hace el administrador de Vistori, con el dueño del formulario de Jotform.

## 1. Antes de arrancar

- Usuarios con su rol y agencia en Usuarios; titulares de cada rol y sus suplentes en Roles y suplentes.
- Correo configurado (SMTP en `.env`), para que los avisos lleguen fuera de la app.
- Concesionarios con razón social, RFC y dirección (Catálogos), si la agencia emite certificados Mazda Care.
- Lo que falte de [pendientes.md](pendientes.md) se puede resolver después: cada punto dice cómo funciona mientras tanto.

## 2. Primera importación

1. Exportar de Jotform todas las respuestas a Excel.
2. En Vistori, Migración de Jotform → cargar el archivo.
3. Revisar el lote:
   - Columnas del archivo: las que dicen "Se ignora" no se importan.
   - Equivalencias: asignar un caso a cada tipo de Jotform que no se reconoció.
   - Pruebas, duplicadas y con error: se omiten; revisar que sean las esperadas.
   - Solicitantes nuevos: se crean como usuarios inactivos, sólo para el histórico.
4. Importar. Las solicitudes quedan con folio `JF-` y no pasan por aprobación.
5. Comparar en Reportes el total y el monto por mes contra el tablero de Jotform. Si algo no cuadra, "Deshacer importación", corregir y volver a importar.

## 3. Operación en paralelo (2 a 3 semanas)

- Las solicitudes nuevas se capturan en Vistori. Jotform sigue abierto sólo como respaldo.
- Si alguien captura en Jotform, al final de cada semana se exporta de nuevo y se carga como un lote nuevo. Lo ya importado sale como duplicado (mismo Submission ID), así que sólo entra lo nuevo.
- Cada semana: revisar la Tabla de control de Reportes (solicitudes vencidas) y la campana de avisos con los aprobadores.

## 4. Apagado

1. Avisar la fecha de corte a los solicitantes y aprobadores.
2. Ese día, cerrar el formulario de Jotform a nuevas respuestas.
3. Hacer el último export, cargarlo e importar lo que falte.
4. Guardar el export final junto con el respaldo de la base de datos y del volumen `archivos`.
5. Dar de baja las automatizaciones de Jotform (correos y flujo de aprobación).
