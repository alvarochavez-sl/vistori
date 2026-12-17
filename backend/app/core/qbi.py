"""Cliente del API de QBI (clientes y vehículos del DMS).

Se autentica con el encabezado X-API-Key. Un error de red o de QBI se vuelve 502 con un mensaje
para el usuario: la captura sigue funcionando porque el cliente se puede escribir a mano.
"""

import logging
import time
from typing import Any

import httpx
from fastapi import HTTPException

from app.core.config import get_settings

log = logging.getLogger("vistori.qbi")

_cliente: httpx.AsyncClient | None = None


def _http() -> httpx.AsyncClient:
    global _cliente
    s = get_settings()
    if not s.qbi_enabled:
        raise HTTPException(503, "La búsqueda de clientes en QBI no está configurada. Escribe el cliente a mano.")
    if _cliente is None:
        _cliente = httpx.AsyncClient(
            base_url=s.qbi_api_url.rstrip("/"),
            headers={"X-API-Key": s.qbi_api_key, "Accept": "application/json"},
            timeout=s.qbi_timeout,
            limits=httpx.Limits(max_connections=16),
        )
    return _cliente


async def cerrar() -> None:
    global _cliente
    if _cliente is not None:
        await _cliente.aclose()
        _cliente = None


async def get(ruta: str, params: dict | None = None) -> Any:
    try:
        r = await _http().get(ruta, params=params)
    except httpx.RequestError as e:
        log.warning("QBI no disponible: %s %s", ruta, type(e).__name__)
        raise HTTPException(502, "QBI no responde. Intenta de nuevo o escribe el cliente a mano.") from None
    if r.status_code in (401, 403):
        log.error("QBI rechazó la API key (%s)", r.status_code)
        raise HTTPException(502, "QBI rechazó la conexión de Vistori. Avisa al administrador.")
    if r.status_code == 404:
        return None
    if r.status_code >= 400:
        log.warning("QBI %s en %s", r.status_code, ruta)
        raise HTTPException(502, "QBI devolvió un error. Intenta de nuevo o escribe el cliente a mano.")
    return r.json()


class Cache:
    """Caché en memoria con vencimiento: la misma búsqueda no vuelve a QBI en unos minutos."""

    def __init__(self, segundos: int = 300, maximo: int = 500) -> None:
        self.segundos, self.maximo = segundos, maximo
        self._d: dict[Any, tuple[float, Any]] = {}

    def get(self, k: Any) -> Any:
        v = self._d.get(k)
        if v and time.monotonic() - v[0] < self.segundos:
            return v[1]
        self._d.pop(k, None)
        return None

    def put(self, k: Any, v: Any) -> None:
        if len(self._d) >= self.maximo:
            self._d.pop(next(iter(self._d)))
        self._d[k] = (time.monotonic(), v)
