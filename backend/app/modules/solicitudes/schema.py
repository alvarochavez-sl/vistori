"""Contratos de captura y las validaciones de formato de cada campo.

Aquí sólo se revisa el formato (VIN, número de orden, URL, montos). Qué campos
pide cada caso y cuáles faltan para enviar lo decide la base de datos con
caso_campo y fn_campos_faltantes, que es la misma regla que aplica el envío.
"""

import re
from datetime import date
from decimal import Decimal

from pydantic import BaseModel, Field, field_validator

VIN_RE = re.compile(r"^[A-HJ-NPR-Z0-9]{17}$")

# Columnas de solicitud que se capturan (además de los accesorios y archivos)
COLUMNAS = (
    "cliente_nombre", "cliente_cuenta", "vin", "costo_total", "motivo", "departamento_id",
    "numero_orden", "fecha_instalacion", "color", "modelo_id", "version_id",
    "servicio_km_id", "refaccion", "otorgado_por", "folio_mazda_care",
    "marca_modelo_anio", "link_clear_mechanic", "garantia_tipo_id",
    "tipo_descuento_id", "origen_id", "destino_id",
)

# Cómo se llama cada campo en pantalla (también para "faltan" del envío)
ETIQUETAS = {
    "cliente_nombre": "Cliente",
    "cliente_cuenta": "Cuenta del cliente",
    "vin": "VIN",
    "departamento_id": "¿A que departamento se hará el cargo?",
    "costo_total": "Costo total",
    "motivo": "Motivo",
    "numero_orden": "Número de orden",
    "fecha_instalacion": "Fecha de instalación",
    "color": "Color",
    "modelo_id": "Modelo",
    "version_id": "Versión",
    "servicio_km_id": "Servicio",
    "refaccion": "Refacción",
    "otorgado_por": "Quién otorgó",
    "folio_mazda_care": "Folio del certificado",
    "marca_modelo_anio": "Marca, modelo y año",
    "link_clear_mechanic": "Link de Clear Mechanic",
    "garantia_tipo_id": "Garantía a otorgar",
    "tipo_descuento_id": "Tipo de descuento",
    "origen_id": "Origen",
    "destino_id": "Destino",
    "accesorios": "Accesorios",
    "archivo:carta_responsiva": "Carta responsiva",
    "archivo:recibo_pago": "Recibo de pago",
    "archivo:evidencia_mazda_care": "Evidencia Mazda Care",
    "archivo:certificado_pdf": "Certificado Mazda Care",
}

# Archivos que el solicitante puede subir (certificado_pdf lo genera el sistema)
TIPOS_ARCHIVO = {
    "carta_responsiva": "Carta responsiva",
    "recibo_pago": "Recibo de pago",
    "evidencia_mazda_care": "Evidencia Mazda Care",
    "otro": "Otro documento",
}


def _texto(v: str | None) -> str | None:
    if v is None:
        return None
    v = " ".join(v.split())
    return v or None


class AccesorioIn(BaseModel):
    accesorio: str = Field(min_length=1, max_length=160)
    costo: Decimal = Field(gt=0, max_digits=12, decimal_places=2)

    @field_validator("accesorio")
    @classmethod
    def _limpia(cls, v: str) -> str:
        v = " ".join(v.split())
        if not v:
            raise ValueError("Escribe el nombre del accesorio.")
        return v


class SolicitudIn(BaseModel):
    """Valores del formulario. Todo es opcional: un borrador puede ir a medias."""

    cliente_nombre: str | None = Field(default=None, max_length=160)
    cliente_cuenta: str | None = Field(default=None, max_length=20, pattern=r"^[A-Za-z0-9_-]+$")
    vin: str | None = None
    costo_total: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    motivo: str | None = Field(default=None, max_length=2000)
    departamento_id: int | None = None
    numero_orden: str | None = None
    fecha_instalacion: date | None = None
    color: str | None = Field(default=None, max_length=40)
    modelo_id: int | None = None
    version_id: int | None = None
    servicio_km_id: int | None = None
    refaccion: str | None = Field(default=None, max_length=200)
    otorgado_por: str | None = Field(default=None, max_length=120)
    folio_mazda_care: str | None = None
    marca_modelo_anio: str | None = Field(default=None, max_length=120)
    link_clear_mechanic: str | None = Field(default=None, max_length=500)
    garantia_tipo_id: int | None = None
    tipo_descuento_id: int | None = None
    origen_id: int | None = None
    destino_id: int | None = None
    accesorios: list[AccesorioIn] | None = Field(default=None, max_length=50)

    @field_validator("cliente_nombre", "motivo", "color", "refaccion", "otorgado_por", "marca_modelo_anio")
    @classmethod
    def _textos(cls, v: str | None) -> str | None:
        return _texto(v)

    @field_validator("vin")
    @classmethod
    def _vin(cls, v: str | None) -> str | None:
        v = _texto(v)
        if v is None:
            return None
        v = v.replace(" ", "").upper()
        if len(v) != 17:
            raise ValueError(f"El VIN lleva 17 caracteres; tiene {len(v)}.")
        if re.search(r"[IOQ]", v):
            raise ValueError("El VIN no usa las letras I, O ni Q.")
        if not VIN_RE.match(v):
            raise ValueError("El VIN sólo lleva letras A–Z y números.")
        return v

    @field_validator("numero_orden")
    @classmethod
    def _orden(cls, v: str | None) -> str | None:
        v = _texto(v)
        if v is None:
            return None
        v = v.replace(" ", "")
        if not v.isdigit():
            raise ValueError("El número de orden sólo lleva dígitos.")
        if len(v) > 20:
            raise ValueError("El número de orden es demasiado largo.")
        return v

    @field_validator("folio_mazda_care")
    @classmethod
    def _folio(cls, v: str | None) -> str | None:
        v = _texto(v)
        if v is None:
            return None
        v = v.replace(" ", "")
        if not v.isdigit() or len(v) > 4:
            raise ValueError("El folio del certificado son hasta 4 dígitos, p. ej. 0021.")
        return v.zfill(4)

    @field_validator("link_clear_mechanic")
    @classmethod
    def _link(cls, v: str | None) -> str | None:
        v = _texto(v)
        if v is None:
            return None
        if not re.match(r"^https?://[^\s/$.?#][^\s]*\.[^\s]+$", v, re.I):
            raise ValueError("Pega el enlace completo, empezando con https://")
        return v


class NuevaSolicitudIn(SolicitudIn):
    caso_id: int
    marca_id: int | None = None  # sólo si quien captura no tiene marca (superusuario)


class CancelarIn(BaseModel):
    comentario: str | None = Field(default=None, max_length=500)
