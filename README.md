# Mazda Vistori

Reemplaza el formulario de Jotform con el que las agencias piden cortesías, órdenes internas, traslados y accesorios. Cada solicitud sigue una ruta de aprobación por rol, que se define en la matriz de aprobación.

Estado: **Fases 1 a 5 hechas en código**: administración, captura con clientes y VIN desde QBI, motor de aprobación, cumplimiento, certificado Mazda Care, reportes y migración de Jotform. Falta importar el export real de Jotform y operar en paralelo antes de apagarlo: ver [docs/salida.md](docs/salida.md). El análisis y el plan están en [docs/analisis-y-plan.md](docs/analisis-y-plan.md); lo que falta definir del negocio, en [docs/pendientes.md](docs/pendientes.md).

## Stack

| Capa | Tecnología |
|---|---|
| Frontend | React 19, TypeScript, Vite 8, React Router 7, Mantine 9, Tailwind 4, Zustand, Zod, Axios, Lucide |
| Backend | FastAPI, Uvicorn, psycopg 3 (SQL directo, sin ORM), PyJWT, httpx (API de QBI), fpdf2 (PDF del certificado), openpyxl (Excel de reportes y migración) |
| Base de datos | PostgreSQL 16, esquema `vistori`, migraciones SQL numeradas |
| Entrega | Docker Compose con perfiles `dev` y `prod`, Nginx como proxy de `/api` |

## Estructura

```
backend/app/
  core/          config, pool de conexiones, errores de BD → HTTP, auditoría,
                 correo (SMTP), tareas (recordatorios, escalamiento y envío de avisos cada minuto)
                 y qbi (cliente del API de QBI para clientes y vehículos)
  modules/       un módulo por dominio: router → service → repository → schema
  auth.py        Google OAuth, cookie JWT, permisos (admin, suplentes)
  migrate.py     aplica db/init/*.sql (y db/dev/*.sql en desarrollo) una sola vez, con checksum
db/init/         01–03 tal como vienen en base_conocimiento; 04–06 decisiones de la Fase 0, marcas y volumen histórico;
                 07–08 captura de solicitudes (Fase 2); 09–10 motor de aprobación y avisos (Fase 3);
                 11 cumplimiento, certificado Mazda Care y días festivos;
                 12 reportes y migración de Jotform; 13 cuenta del cliente de QBI;
                 14 ruta de aprobación GG → Dirección General de Marca; 15 VIN en Lavado y Avalúo, sin "Quién otorgó";
                 16 orden de Detalle como Jotform (motivo primero, Lavado sin costo)
db/dev/          usuarios de ejemplo (sólo APP_ENV=dev)
frontend/src/
  api/           client.ts + un servicio por dominio (cada respuesta se valida con Zod)
  types/api/     schemas.ts: los contratos de la API
  pages/         una página por ruta, cargadas en diferido
  components/    common, layout, matriz (la línea de ruta), solicitudes (formulario, cliente de QBI y seguimiento),
                 reportes (gráficas en SVG con vista de tabla)
  store/         authStore (Zustand): sólo la sesión
docs/sql/        consultas de referencia del documento de base de datos
docs/salida.md   cómo importar el histórico, operar en paralelo y apagar Jotform
```

## Desarrollo

```bash
cp .env.example .env              # llena JWT_SECRET y, si quieres, Google y QBI
docker compose --profile dev up -d --build
```

- App: http://localhost:5173 (o `APP_PORT`)
- API y documentación: http://localhost:8000/api/docs (o `API_PORT`)
- Con `DEV_LOGIN=true` la pantalla de acceso permite entrar como cualquier usuario de ejemplo, sin Google.
- Los correos de `BOOTSTRAP_ADMIN_EMAILS` quedan como superusuario al arrancar.
- Recarga automática: el frontend se actualiza al guardar (Vite sondea los archivos, `VITE_POLL=true`); la API se reinicia al guardar un `.py` en `backend/app` o un `.sql` en `db/`, y al reiniciar aplica las migraciones nuevas. Si una migración falla, la API no arranca hasta que se corrige el archivo y se guarda de nuevo.

Si otro proyecto ya usa los puertos 5432, 8000 o 5173, cámbialos con `DB_PORT`, `API_PORT` y `APP_PORT` en `.env` (y ajusta `FRONTEND_URL` y `GOOGLE_REDIRECT_URI`).

Sin Docker para el frontend: `cd frontend && npm install && npm run dev` (el proxy apunta a `http://localhost:8001`; cámbialo con `VITE_API_PROXY`).

Reiniciar la base desde cero (borra los datos de desarrollo):

```bash
docker compose --profile dev down -v && docker compose --profile dev up -d
```

### Comprobaciones

```bash
cd frontend
npm run build     # tsc + oxlint + vite build
npm run lint
```

## Migraciones

Cada archivo de `db/init` se aplica una vez, en orden, y queda registrado en `schema_migrations` con su checksum. Si un archivo ya aplicado cambia, el arranque se detiene. Un cambio nuevo va en un archivo nuevo (`09_...sql`), nunca editando uno anterior.

## Producción

```bash
docker compose --profile prod up -d --build
```

Nginx sirve la app en el puerto 80 y reenvía `/api` a FastAPI. Los documentos adjuntos quedan en el volumen `archivos` (`/srv/archivos`): inclúyelo en el respaldo junto con la base. Para mandar avisos por correo llena `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD` y `SMTP_FROM`; sin ellos los avisos sólo aparecen en la campana de la app. Para buscar clientes y VIN en QBI llena `QBI_API_URL` y `QBI_API_KEY`; sin ellas el cliente se escribe a mano. La tarea de recordatorios corre dentro de la API: con varias réplicas no se duplica, porque toma un candado en PostgreSQL. En producción: `APP_ENV=prod`, `COOKIE_SECURE=true`, credenciales de Google llenas, y `DEV_LOGIN` se ignora.

## Google OAuth

En Google Cloud Console → Credenciales → ID de cliente OAuth (aplicación web):

- Origen autorizado: la URL de la app.
- URI de redirección: `<URL de la app>/api/auth/google/callback` (la misma que `GOOGLE_REDIRECT_URI`).

Sólo entran personas dadas de alta y activas en Usuarios. `GOOGLE_HOSTED_DOMAIN` limita el acceso a cuentas de ese dominio.
