"""PDF del certificado Mazda Care (tamaño carta), generado con fpdf2.

Los datos salen de la regla "Certificado MazdaCare" del documento de reglas de negocio.
Los términos son provisionales hasta tener el texto oficial (ver docs/pendientes.md).
"""

from datetime import date

from fpdf import FPDF

MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
         "septiembre", "octubre", "noviembre", "diciembre"]
SERVICIOS = [10000, 20000, 30000, 40000, 50000, 60000, 70000, 80000]
ACEITES = [("mineral", "Mineral"), ("semisintetico", "Semisintético"), ("sintetico", "Sintético")]

# Términos fijos. PROVISIONALES: reemplazar con el texto oficial del plan.
TERMINOS = [
    "Este certificado es intransferible: ampara sólo al vehículo con el VIN indicado.",
    "Sólo es válido en la concesionaria que lo expide.",
    "Cada servicio marcado se puede usar una sola vez, presentando este certificado o su folio.",
    "Los servicios no marcados no están incluidos en el plan.",
]

TINTA = (19, 20, 22)
GRIS = (93, 95, 96)
LINEA = (205, 206, 209)
VINO = (140, 29, 43)


def fecha_larga(d: date) -> str:
    return f"{d.day} de {MESES[d.month - 1]} de {d.year}"


class _Pdf(FPDF):
    def etiqueta(self, x: float, y: float, texto: str) -> None:
        self.set_xy(x, y)
        self.set_font("Helvetica", "", 7.5)
        self.set_text_color(*GRIS)
        self.cell(0, 4, texto.upper())

    def valor(self, x: float, y: float, texto: str, w: float, grande: bool = False, mono: bool = False) -> None:
        self.set_xy(x, y)
        self.set_font("Courier" if mono else "Helvetica", "B" if grande else "", 12 if grande else 10.5)
        self.set_text_color(*TINTA)
        self.multi_cell(w, 5.2, texto or "-")

    def regla(self, y: float) -> None:
        self.set_draw_color(*LINEA)
        self.set_line_width(0.2)
        self.line(self.l_margin, y, self.w - self.r_margin, y)

    def casilla(self, x: float, y: float, marcada: bool) -> None:
        self.set_draw_color(*TINTA)
        self.set_line_width(0.3)
        self.rect(x, y, 4, 4)
        if marcada:
            self.set_fill_color(*TINTA)
            self.rect(x + 0.9, y + 0.9, 2.2, 2.2, style="F")


def generar(c: dict) -> bytes:
    """c: datos del certificado tal como los arma repository.datos()."""
    pdf = _Pdf(format="letter", unit="mm")
    pdf.set_margins(20, 18, 20)
    pdf.set_auto_page_break(False)
    pdf.add_page()
    pdf.set_title(f"Certificado Mazda Care {c['folio']}")
    pdf.set_author(c["concesionario_nombre"] or "Vistori")
    ancho = pdf.w - pdf.l_margin - pdf.r_margin
    x0 = pdf.l_margin

    # Encabezado: programa a la izquierda, folio a la derecha
    pdf.set_fill_color(*VINO)
    pdf.rect(x0, 18, 1.2, 15, style="F")
    pdf.set_xy(x0 + 5, 18)
    pdf.set_font("Helvetica", "B", 18)
    pdf.set_text_color(*TINTA)
    pdf.cell(110, 9, "Certificado Mazda Care")
    pdf.set_xy(x0 + 5, 27)
    pdf.set_font("Helvetica", "", 9.5)
    pdf.set_text_color(*GRIS)
    pdf.cell(110, 5, f"Plan de mantenimiento · Emitido el {fecha_larga(c['fecha_emision'])}")
    pdf.set_xy(x0 + ancho - 60, 18)
    pdf.set_font("Helvetica", "", 7.5)
    pdf.cell(60, 4, "FOLIO", align="R")
    pdf.set_xy(x0 + ancho - 60, 22)
    pdf.set_font("Courier", "B", 26)
    pdf.set_text_color(*TINTA)
    pdf.cell(60, 11, c["folio"], align="R")

    # Concesionario
    y = 42
    pdf.regla(y)
    pdf.etiqueta(x0, y + 4, "Concesionario")
    pdf.set_xy(x0, y + 9)
    pdf.set_font("Helvetica", "B", 11)
    pdf.set_text_color(*TINTA)
    pdf.cell(0, 5.5, c["concesionario_nombre"] or "-")
    pdf.set_xy(x0, y + 15)
    pdf.set_font("Helvetica", "", 9.5)
    pdf.set_text_color(*GRIS)
    pdf.multi_cell(ancho, 4.6, f"{c['razon_social']} · RFC {c['rfc']}\n{c['direccion']}")

    # Cliente y automóvil, en dos columnas
    y = 76
    pdf.regla(y)
    col = (ancho - 10) / 2
    xb = x0 + col + 10
    pdf.etiqueta(x0, y + 4, "Cliente")
    pdf.etiqueta(xb, y + 4, "Automóvil")
    filas_cliente = [("Nombre(s)", c["cliente_nombres"]), ("Apellido paterno", c["cliente_ap_paterno"]),
                     ("Apellido materno", c["cliente_ap_materno"] or "-")]
    filas_auto = [("VIN", c["vin"]), ("Número de inventario", c["numero_inventario"] or "-"),
                  ("Modelo y año", f"{c['modelo']} {c['anio']}")]
    for i, ((ea, va), (eb, vb)) in enumerate(zip(filas_cliente, filas_auto, strict=True)):
        yy = y + 11 + i * 12
        pdf.etiqueta(x0, yy, ea)
        pdf.valor(x0, yy + 4, va, col)
        pdf.etiqueta(xb, yy, eb)
        pdf.valor(xb, yy + 4, vb, col, mono=eb == "VIN")

    # Plan
    y = 128
    pdf.regla(y)
    pdf.etiqueta(x0, y + 4, "Plan")
    pdf.etiqueta(x0, y + 11, "Kilometraje de inicio")
    pdf.valor(x0, y + 15, c["km_inicio"], 50)
    pdf.etiqueta(x0 + 60, y + 11, "Tipo de aceite")
    for i, (clave, nombre) in enumerate(ACEITES):
        xa = x0 + 60 + i * 34
        pdf.casilla(xa, y + 16, c["tipo_aceite"] == clave)
        pdf.set_xy(xa + 6, y + 15.5)
        pdf.set_font("Helvetica", "", 10)
        pdf.set_text_color(*TINTA)
        pdf.cell(28, 5, nombre)

    pdf.etiqueta(x0, y + 27, "Servicios incluidos (km)")
    incluidos = {s["km"] for s in c["servicios"]}
    paso = ancho / 4
    for i, km in enumerate(SERVICIOS):
        xs = x0 + (i % 4) * paso
        ys = y + 33 + (i // 4) * 9
        pdf.casilla(xs, ys, km in incluidos)
        pdf.set_xy(xs + 6, ys - 0.5)
        pdf.set_font("Helvetica", "B" if km in incluidos else "", 10)
        pdf.set_text_color(*(TINTA if km in incluidos else GRIS))
        pdf.cell(paso - 8, 5, f"{km:,}")

    # Términos
    y = 186
    pdf.regla(y)
    pdf.etiqueta(x0, y + 4, "Términos del plan")
    pdf.set_xy(x0, y + 10)
    pdf.set_font("Helvetica", "", 9)
    pdf.set_text_color(*TINTA)
    for n, t in enumerate(TERMINOS, start=1):
        pdf.set_x(x0)
        pdf.multi_cell(ancho, 4.6, f"{n}. {t}")

    # Firmas
    y = 238
    for i, (titulo, nombre) in enumerate([
        ("Gerente General y sello", c.get("gerente_general") or ""),
        ("Firma del cliente", " ".join(x for x in (c["cliente_nombres"], c["cliente_ap_paterno"], c["cliente_ap_materno"]) if x)),
    ]):
        xf = x0 + i * (col + 10)
        pdf.set_draw_color(*TINTA)
        pdf.set_line_width(0.3)
        pdf.line(xf, y + 12, xf + col, y + 12)
        pdf.set_xy(xf, y + 14)
        pdf.set_font("Helvetica", "", 9.5)
        pdf.set_text_color(*TINTA)
        pdf.cell(col, 4.6, nombre)
        pdf.set_xy(xf, y + 19)
        pdf.set_font("Helvetica", "", 7.5)
        pdf.set_text_color(*GRIS)
        pdf.cell(col, 4, titulo.upper())

    pdf.set_xy(x0, pdf.h - 14)
    pdf.set_font("Helvetica", "", 7.5)
    pdf.set_text_color(*GRIS)
    pdf.cell(ancho, 4, f"Emitido por {c['emitido_por']} desde la solicitud {c['solicitud_folio']} · Vistori")
    return bytes(pdf.output())
