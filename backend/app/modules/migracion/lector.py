"""Lee el archivo exportado de Jotform (Excel o CSV) y lo deja en renglones campo -> texto.

No se conoce de antemano el nombre exacto de cada columna del export: cada encabezado se
normaliza (minúsculas, sin acentos) y se compara con una lista de nombres posibles. Lo que no
se reconoce se informa en la revisión del lote, sin perder el archivo.
"""

import csv
import io
import re
import unicodedata
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from openpyxl import load_workbook

# campo -> nombres de columna posibles (ya normalizados)
CAMPOS: dict[str, list[str]] = {
    "jotform_id": ["submission id", "id del envio", "id de envio", "id de la respuesta", "id"],
    "fecha": ["submission date", "fecha de envio", "fecha de solicitud", "fecha de creacion", "created at", "fecha"],
    "correo": ["correo del solicitante", "correo electronico", "correo", "email", "e-mail"],
    "solicitante": ["nombre del solicitante", "solicitante", "nombre solicitante"],
    "tipo": ["tipo de solicitud", "tipo"],
    "subtipo": ["subtipo", "sub tipo", "subtipo de solicitud", "tipo de cortesia", "tipo de orden interna",
                "tipo de facturacion", "cortesia", "facturacion orden interna"],
    "cliente": ["nombre del cliente", "cliente", "nombre cliente"],
    "vin": ["vin", "numero de serie", "no. de serie", "no de serie"],
    "costo": ["costo total", "costo", "monto", "importe", "total"],
    "agencia": ["agencia", "plaza"],
    "departamento": ["¿A que departamento se hará el cargo?", "departamento", "cargo a"],
    "numero_orden": ["numero de orden", "no. de orden", "no de orden", "orden de servicio", "orden"],
    "motivo": ["ingresa motivo", "motivo de la solicitud", "motivo", "comentarios"],
    "status": ["status", "estatus", "estado del flujo", "estado"],
}
NECESARIOS = ("fecha", "tipo")

MESES = {"ene": 1, "jan": 1, "feb": 2, "mar": 3, "abr": 4, "apr": 4, "may": 5, "jun": 6, "jul": 7,
         "ago": 8, "aug": 8, "sep": 9, "set": 9, "oct": 10, "nov": 11, "dic": 12, "dec": 12}


def normalizar(texto: object) -> str:
    t = unicodedata.normalize("NFKD", str(texto or "")).encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", t).strip().lower()


def reconocer(encabezados: list[str]) -> dict[str, str | None]:
    """Encabezado -> campo. Primero coincidencia exacta; después prefijo ("Status (Flujo...)")."""
    usado: set[str] = set()
    res: dict[str, str | None] = {h: None for h in encabezados}
    normal = {h: normalizar(h) for h in encabezados}
    for h in encabezados:
        for campo, nombres in CAMPOS.items():
            if campo not in usado and normal[h] in nombres:
                res[h] = campo
                usado.add(campo)
                break
    for h in encabezados:
        if res[h]:
            continue
        for campo, nombres in CAMPOS.items():
            if campo in usado:
                continue
            if any(normal[h].startswith(n + " ") or normal[h].startswith(n + "(") for n in sorted(nombres, key=len, reverse=True) if len(n) > 3):
                res[h] = campo
                usado.add(campo)
                break
    return res


def _texto(v: object) -> str:
    if v is None:
        return ""
    if isinstance(v, datetime):
        return v.isoformat(sep=" ")
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v).strip()


def _tablas_excel(contenido: bytes) -> list[tuple[list[str], list[list[object]]]]:
    wb = load_workbook(io.BytesIO(contenido), read_only=True, data_only=True)
    tablas = []
    for ws in wb.worksheets:
        filas = list(ws.iter_rows(values_only=True))
        if not filas:
            continue
        tablas.append(([_texto(h) for h in filas[0]], [list(f) for f in filas[1:]]))
    return tablas


def _tabla_csv(contenido: bytes) -> tuple[list[str], list[list[object]]]:
    for codificacion in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            texto = contenido.decode(codificacion)
            break
        except UnicodeDecodeError:
            continue
    try:
        dialecto = csv.Sniffer().sniff(texto[:4096], delimiters=",;\t")
    except csv.Error:
        dialecto = csv.excel
    filas = list(csv.reader(io.StringIO(texto), dialecto))
    return ([h.strip() for h in filas[0]] if filas else []), filas[1:]


def leer(nombre: str, contenido: bytes) -> tuple[dict[str, str | None], list[tuple[int, dict[str, str]]]]:
    """Devuelve (encabezado -> campo, [(número de renglón, {campo: texto})]). En Excel elige la hoja
    que más campos reconoce."""
    if contenido[:2] == b"PK":
        tablas = _tablas_excel(contenido)
    elif nombre.lower().endswith((".csv", ".txt")):
        tablas = [_tabla_csv(contenido)]
    else:
        raise ValueError("El archivo debe ser Excel (.xlsx) o CSV.")
    if not tablas:
        raise ValueError("El archivo está vacío.")
    mejor = max(tablas, key=lambda t: sum(1 for c in reconocer(t[0]).values() if c))
    encabezados, filas = mejor
    columnas = reconocer(encabezados)
    salida = []
    for n, fila in enumerate(filas, start=2):
        datos = {}
        for h, v in zip(encabezados, fila, strict=False):
            campo = columnas.get(h)
            t = _texto(v)
            if campo and t:
                datos[campo] = t
        if datos:
            salida.append((n, datos))
    return columnas, salida


# ---------------------------------------------------------------- interpretación de valores
def fecha(t: str | None) -> datetime | None:
    if not t:
        return None
    t = t.strip()
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d", "%Y-%m-%dT%H:%M:%S",
                "%d/%m/%Y %H:%M:%S", "%d/%m/%Y %H:%M", "%d/%m/%Y", "%d-%m-%Y", "%b %d, %Y", "%B %d, %Y"):
        try:
            return datetime.strptime(t[:19] if "T" in t else t, fmt)
        except ValueError:
            continue
    m = re.match(r"^(\d{1,2})[ /-]([a-zA-Z]{3})[a-z]*\.?[ /-](\d{4})", normalizar(t))
    if m and m.group(2)[:3] in MESES:
        return datetime(int(m.group(3)), MESES[m.group(2)[:3]], int(m.group(1)))
    return None


def monto(t: str | None) -> Decimal | None:
    if not t:
        return None
    limpio = re.sub(r"[^\d.,-]", "", t)
    if limpio.count(",") and limpio.count("."):
        limpio = limpio.replace(",", "")
    elif limpio.count(",") == 1 and len(limpio.split(",")[1]) == 2:
        limpio = limpio.replace(",", ".")
    else:
        limpio = limpio.replace(",", "")
    try:
        v = Decimal(limpio).quantize(Decimal("0.01"))
    except InvalidOperation:
        return None
    return v if v >= 0 else None


VIN = re.compile(r"^[A-HJ-NPR-Z0-9]{17}$")


def vin(t: str | None) -> str | None:
    v = re.sub(r"[\s-]", "", (t or "").upper())
    return v if VIN.match(v) else None


def digitos(t: str | None) -> str | None:
    d = re.sub(r"\D", "", t or "")
    return d[:20] or None
