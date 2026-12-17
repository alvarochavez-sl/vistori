"""Tarea periódica de la API: recordatorios, escalamiento y correo de avisos.

Corre en el mismo proceso de FastAPI. Un candado de PostgreSQL (advisory lock) evita
que dos procesos (varios workers o réplicas) hagan la misma vuelta a la vez.
"""

import asyncio
import logging

from fastapi.concurrency import run_in_threadpool

from app.core import correo
from app.core.config import get_settings
from app.core.db import fetch_one, get_conn
from app.modules.bandeja import repository as bandeja_repo
from app.modules.notificaciones import repository as avisos_repo

log = logging.getLogger("vistori.tareas")
_CANDADO = 7_310_003  # cualquier número fijo, propio de esta tarea


def una_vuelta() -> dict:
    """Recordatorios y escalamiento, y luego los correos pendientes."""
    resultado = {"recordatorios": 0, "escalados": 0, "correos": 0}
    for conn in get_conn():
        got = fetch_one(conn, "SELECT pg_try_advisory_xact_lock(%s) AS ok", (_CANDADO,))
        if not got or not got["ok"]:
            continue  # otro proceso está en su vuelta
        r = bandeja_repo.revisar_vencidos(conn)
        resultado.update(recordatorios=r["recordatorios"], escalados=r["escalados"])
        if get_settings().smtp_host:
            pendientes = avisos_repo.por_enviar(conn)
            if pendientes:
                errores = correo.enviar([correo.mensaje(n) for n in pendientes])
                for n, error in zip(pendientes, errores, strict=True):
                    avisos_repo.marcar_enviado(conn, n["id"], error)
                resultado["correos"] = sum(1 for e in errores if e is None)
    if any(resultado.values()):
        log.info("tareas: %s", resultado)
    return resultado


async def ciclo(alto: asyncio.Event) -> None:
    segundos = max(15, get_settings().tareas_segundos)
    while not alto.is_set():
        try:
            await run_in_threadpool(una_vuelta)
        except Exception:  # la tarea no debe tumbar la API
            log.exception("Falló la tarea periódica")
        try:
            await asyncio.wait_for(alto.wait(), timeout=segundos)
        except TimeoutError:
            pass
