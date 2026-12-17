"""Definición de los catálogos administrables.

Cada catálogo declara su tabla y sus campos; el frontend pinta el formulario
desde esta declaración y el servicio valida con ella. Regla del documento:
un valor de catálogo no se borra, se desactiva.
"""

from dataclasses import asdict, dataclass
from typing import Literal

from pydantic import BaseModel

TipoCampo = Literal["texto", "entero", "ref", "fecha"]


@dataclass(frozen=True)
class Campo:
    nombre: str
    etiqueta: str
    tipo: TipoCampo = "texto"
    requerido: bool = True
    ref: str | None = None          # clave del catálogo al que apunta (tipo "ref")
    max_len: int | None = None
    mayusculas: bool = False
    patron: str | None = None       # expresión regular que debe cumplir
    ayuda: str | None = None


@dataclass(frozen=True)
class Catalogo:
    clave: str
    tabla: str
    titulo: str
    singular: str
    descripcion: str
    campos: tuple[Campo, ...]
    orden: str
    uso_etiqueta: str | None        # None = el catálogo no muestra la columna de uso
    uso_sql: str                    # subconsulta que cuenta usos; la fila es el alias c
    por_marca: bool = False         # el usuario normal sólo ve los de su marca
    etiqueta_sql: str = "c.nombre"  # texto que se muestra en selects

    def publico(self) -> dict:
        data = asdict(self)
        for k in ("tabla", "orden", "uso_sql", "etiqueta_sql"):
            data.pop(k)
        return data


def _solicitudes(col: str) -> str:
    return f"(SELECT count(*) FROM solicitud s WHERE s.{col} = c.id)"


NOMBRE = Campo("nombre", "Nombre", max_len=80)

CATALOGOS: dict[str, Catalogo] = {
    c.clave: c
    for c in (
        Catalogo(
            clave="agencias",
            tabla="agencia",
            titulo="Agencias",
            singular="agencia",
            descripcion="Tiendas del grupo. También son la plaza de origen y destino de los traslados.",
            campos=(
                Campo("clave", "Clave", max_len=5, mayusculas=True, patron=r"^[A-Z]{2,5}$", ayuda="2 a 5 letras, p. ej. MXL"),
                NOMBRE,
            ),
            orden="c.nombre",
            uso_etiqueta="Usuarios",
            uso_sql="(SELECT count(*) FROM usuario u WHERE u.agencia_id = c.id AND u.activo)",
        ),
        Catalogo(
            clave="marcas",
            tabla="marca",
            titulo="Marcas",
            singular="marca",
            descripcion="Cada usuario ve sólo la información de su marca; el superusuario ve todas.",
            campos=(NOMBRE,),
            orden="c.nombre",
            uso_etiqueta="Usuarios",
            uso_sql="(SELECT count(*) FROM usuario u WHERE u.marca_id = c.id AND u.activo)",
        ),
        Catalogo(
            clave="modelos",
            tabla="modelo",
            titulo="Modelos",
            singular="modelo",
            descripcion="Modelos por marca que se eligen en descuentos, garantías y traslados.",
            campos=(Campo("marca_id", "Marca", tipo="ref", ref="marcas"), Campo("nombre", "Nombre", max_len=40)),
            orden="(SELECT m.nombre FROM marca m WHERE m.id = c.marca_id), c.nombre",
            uso_etiqueta="Solicitudes",
            uso_sql=_solicitudes("modelo_id"),
            por_marca=True,
        ),
        Catalogo(
            clave="versiones",
            tabla="version_unidad",
            titulo="Versiones",
            singular="versión",
            descripcion="Versión de la unidad: i, i Sport, i Grand Touring, Signature.",
            campos=(NOMBRE,),
            orden="c.id",
            uso_etiqueta="Solicitudes",
            uso_sql=_solicitudes("version_id"),
        ),
        Catalogo(
            clave="departamentos",
            tabla="departamento",
            titulo="Departamentos de cargo",
            singular="departamento",
            descripcion="A quién se carga una orden interna o una cortesía de accesorios. Sólo cuenta para reportes y Caja.",
            campos=(
                Campo("clave", "Clave", max_len=5, mayusculas=True, patron=r"^[A-Z]{2,5}$", ayuda="2 a 5 letras, p. ej. REF"),
                NOMBRE,
            ),
            orden="c.nombre",
            uso_etiqueta="Solicitudes",
            uso_sql=_solicitudes("departamento_id"),
        ),
        Catalogo(
            clave="servicios-km",
            tabla="servicio_km",
            titulo="Servicios por kilometraje",
            singular="servicio",
            descripcion="Servicios de mantenimiento que se piden en Mazda Care y en órdenes internas de servicio.",
            campos=(
                Campo("km", "Kilómetros", tipo="entero", ayuda="Múltiplo de 1,000"),
                Campo("nombre", "Nombre corto", max_len=8, mayusculas=True, ayuda="p. ej. 60K"),
            ),
            orden="c.km",
            uso_etiqueta="Solicitudes",
            uso_sql=_solicitudes("servicio_km_id"),
        ),
        Catalogo(
            clave="tipos-descuento",
            tabla="tipo_descuento",
            titulo="Tipos de descuento",
            singular="tipo de descuento",
            descripcion="Se eligen en la cortesía de descuento.",
            campos=(NOMBRE,),
            orden="c.nombre",
            uso_etiqueta="Solicitudes",
            uso_sql=_solicitudes("tipo_descuento_id"),
        ),
        Catalogo(
            clave="garantias",
            tabla="garantia_tipo",
            titulo="Garantías a otorgar",
            singular="garantía",
            descripcion="Se eligen en la cortesía de garantía extendida.",
            campos=(NOMBRE,),
            orden="c.nombre",
            uso_etiqueta="Solicitudes",
            uso_sql=_solicitudes("garantia_tipo_id"),
        ),
        Catalogo(
            clave="concesionarios",
            tabla="concesionario",
            titulo="Concesionarios",
            singular="concesionario",
            descripcion="Datos legales que imprime el certificado Mazda Care, uno por agencia y marca.",
            campos=(
                Campo("agencia_id", "Agencia", tipo="ref", ref="agencias"),
                Campo("marca_id", "Marca", tipo="ref", ref="marcas"),
                Campo("nombre", "Nombre comercial", max_len=80),
                Campo("razon_social", "Razón social", max_len=120),
                Campo("rfc", "RFC", max_len=15, mayusculas=True, patron=r"^[A-ZÑ&]{3,4} ?[0-9]{6} ?[A-Z0-9]{3}$", ayuda="p. ej. AVA 820208 TR0"),
                Campo("direccion", "Dirección", max_len=240),
            ),
            orden="c.nombre",
            uso_etiqueta="Certificados",
            uso_sql="(SELECT count(*) FROM certificado_mazda_care x WHERE x.concesionario_id = c.id)",
            por_marca=True,
        ),
        Catalogo(
            clave="dias-festivos",
            tabla="dia_festivo",
            titulo="Días festivos",
            singular="día festivo",
            descripcion=(
                "Días que no cuentan como hábiles para el recordatorio y el escalamiento. "
                "Los días hábiles van de lunes a sábado."
            ),
            campos=(
                Campo("fecha", "Fecha", tipo="fecha"),
                Campo("nombre", "Motivo", max_len=80, ayuda="p. ej. Día de la Independencia"),
            ),
            orden="c.fecha",
            uso_etiqueta=None,
            uso_sql="NULL::int",
        ),
    )
}


class CatalogoValoresIn(BaseModel):
    """Valores de un registro; las claves son los nombres de campo del catálogo."""

    valores: dict[str, str | int | None]


class ActivoIn(BaseModel):
    activo: bool
