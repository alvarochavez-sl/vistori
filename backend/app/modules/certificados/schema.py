"""Contratos de certificados Mazda Care."""

from typing import Literal

from pydantic import BaseModel, Field, field_validator

KMS = (10000, 20000, 30000, 40000, 50000, 60000, 70000, 80000)


class EmitirIn(BaseModel):
    solicitud_id: int
    nombres: str = Field(min_length=1, max_length=120)
    ap_paterno: str = Field(min_length=1, max_length=80)
    ap_materno: str | None = Field(default=None, max_length=80)
    modelo_id: int
    anio: int = Field(ge=2000, le=2100)
    kms: list[int] = Field(min_length=1, max_length=8)
    tipo_aceite: Literal["mineral", "semisintetico", "sintetico"]
    numero_inventario: str | None = Field(default=None, max_length=40)
    km_inicio: str = Field(default="Nuevo", max_length=20)

    @field_validator("nombres", "ap_paterno", "ap_materno", "numero_inventario", "km_inicio")
    @classmethod
    def _limpia(cls, v: str | None) -> str | None:
        return v.strip() if isinstance(v, str) else v

    @field_validator("kms")
    @classmethod
    def _kms(cls, v: list[int]) -> list[int]:
        if any(k not in KMS for k in v):
            raise ValueError("Los servicios van de 10,000 a 80,000 km, de 10,000 en 10,000.")
        return sorted(set(v))
