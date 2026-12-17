"""Convierte errores de PostgreSQL en respuestas HTTP legibles."""

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from psycopg import errors as pg


def _detail(exc: Exception) -> str:
    diag = getattr(exc, "diag", None)
    return (diag.message_primary if diag and diag.message_primary else str(exc)).strip()


def _mensaje(e: dict) -> str:
    """El error de Pydantic en español (los validadores propios ya vienen en español)."""
    tipo, ctx = e.get("type", ""), e.get("ctx") or {}
    traducciones = {
        "missing": "Falta este dato.",
        "greater_than": f"Debe ser mayor que {ctx.get('gt')}.",
        "greater_than_equal": f"Debe ser {ctx.get('ge')} o más.",
        "less_than_equal": f"Debe ser {ctx.get('le')} o menos.",
        "string_too_long": f"Máximo {ctx.get('max_length')} caracteres.",
        "string_too_short": f"Mínimo {ctx.get('min_length')} caracteres.",
        "too_long": f"Máximo {ctx.get('max_length')} elementos.",
        "decimal_max_places": "Usa como máximo dos decimales.",
        "decimal_max_digits": "El monto es demasiado grande.",
        "decimal_parsing": "Escribe un monto válido.",
        "int_parsing": "Escribe un número entero.",
        "int_type": "Escribe un número entero.",
        "date_from_datetime_parsing": "Escribe una fecha válida.",
        "date_parsing": "Escribe una fecha válida.",
        "value_error.email": "Escribe un correo válido.",
        "literal_error": "Valor no permitido.",
    }
    if tipo in traducciones:
        return traducciones[tipo]
    msg = str(e.get("msg", "Valor no válido."))
    return msg.removeprefix("Value error, ")


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError):
        """Mismo formato que las reglas del servicio: { detail: { mensaje, campos } }."""
        campos: dict[str, str] = {}
        for e in exc.errors():
            loc = [str(x) for x in e.get("loc", ()) if x not in ("body", "query", "path")]
            clave = ".".join(loc) or "_"
            campos.setdefault(clave, _mensaje(e))
        mensaje = next(iter(campos.values()), "Revisa los datos.")
        return JSONResponse(status_code=422, content={"detail": {"mensaje": mensaje, "campos": campos}})

    @app.exception_handler(pg.UniqueViolation)
    async def _unique(_: Request, exc: pg.UniqueViolation):
        return JSONResponse(status_code=409, content={"detail": "Ya existe un registro con ese valor."})

    @app.exception_handler(pg.CheckViolation)
    async def _check(_: Request, exc: pg.CheckViolation):
        return JSONResponse(status_code=422, content={"detail": f"Valor no válido ({exc.diag.constraint_name})."})

    @app.exception_handler(pg.ForeignKeyViolation)
    async def _fk(_: Request, exc: pg.ForeignKeyViolation):
        return JSONResponse(status_code=422, content={"detail": "Hace referencia a un registro que no existe."})

    @app.exception_handler(pg.RaiseException)
    async def _raise(_: Request, exc: pg.RaiseException):
        # Reglas de negocio lanzadas por las funciones fn_* de la base de datos
        return JSONResponse(status_code=400, content={"detail": _detail(exc)})
