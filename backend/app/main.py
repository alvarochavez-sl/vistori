"""Mazda Vistori · API.

Cada área vive en app/modules/<área>/ (router -> service -> repository);
main.py sólo registra los routers, el pool y los manejadores de error.
"""

import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app import auth, migrate
from app.core import qbi, tareas
from app.core.config import get_settings
from app.core.db import close_pool, get_conn, open_pool
from app.core.errors import register_error_handlers
from app.modules.bandeja.router import router as bandeja_router
from app.modules.catalogos.router import router as catalogos_router
from app.modules.certificados.router import router as certificados_router
from app.modules.clientes.router import router as clientes_router
from app.modules.matriz.router import router as matriz_router
from app.modules.migracion.router import router as migracion_router
from app.modules.notificaciones.router import router as notificaciones_router
from app.modules.parametros.router import router as parametros_router
from app.modules.reportes.router import router as reportes_router
from app.modules.roles.router import router as roles_router
from app.modules.solicitudes.router import router as solicitudes_router
from app.modules.usuarios.router import router as usuarios_router


@asynccontextmanager
async def lifespan(_: FastAPI):
    # En desarrollo uvicorn también recarga al cambiar db/**/*.sql: aplica las migraciones nuevas
    if get_settings().is_dev and await asyncio.to_thread(migrate.migrate) != 0:
        raise RuntimeError("Las migraciones fallaron; corrige el archivo y guarda de nuevo.")
    open_pool()
    for conn in get_conn():
        auth.bootstrap_admins(conn)
        auth.bootstrap_soporte(conn)
    alto = asyncio.Event()
    tarea = asyncio.create_task(tareas.ciclo(alto)) if get_settings().tareas_segundos > 0 else None
    yield
    alto.set()
    if tarea:
        await tarea
    await qbi.cerrar()
    close_pool()


app = FastAPI(title="Mazda Vistori API", version="0.1.0", lifespan=lifespan, docs_url="/api/docs", openapi_url="/api/openapi.json")
register_error_handlers(app)

app.include_router(auth.router)
app.include_router(usuarios_router)
app.include_router(roles_router)
app.include_router(catalogos_router)
app.include_router(parametros_router)
app.include_router(matriz_router)
app.include_router(solicitudes_router)
app.include_router(bandeja_router)
app.include_router(notificaciones_router)
app.include_router(certificados_router)
app.include_router(reportes_router)
app.include_router(migracion_router)
app.include_router(clientes_router)


@app.get("/api/health")
def health():
    return {"ok": True}
