"""Contratos de la bandeja de aprobación."""

from typing import Literal

from pydantic import BaseModel, Field, field_validator


class ResolverIn(BaseModel):
    accion: Literal["aprobar", "devolver", "rechazar", "hecho"]
    comentario: str | None = Field(default=None, max_length=1000)
    referencia: str | None = Field(default=None, max_length=60)  # número de pedido, folio de factura...
    clave: str | None = Field(default=None, max_length=200)      # confirmación de firma (simulación temporal)

    @field_validator("comentario", "referencia")
    @classmethod
    def _limpia(cls, v: str | None) -> str | None:
        v = (v or "").strip()
        return v or None
