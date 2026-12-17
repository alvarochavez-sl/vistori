"""Migración del histórico de Jotform (Fase 5, regla de reporte 7).

Flujo: cargar el archivo -> revisar (qué caso le toca a cada renglón, quién lo pidió, qué se
descarta) -> asignar a mano los Tipo/Subtipo que no coinciden -> importar. Un lote importado se
puede deshacer. Sólo el administrador.

Decisiones:
- Todo entra Cerrada, salvo el Status de Jotform que diga "Rechaz..." (entra Rechazada, para que
  no sume a los montos). El Status original queda en `solicitud.jotform_status`.
- Los renglones de prueba (cliente o motivo "PRUEBA") no se importan.
- Un solicitante que no existe se crea inactivo (`usuario.origen_dato = 'jotform'`): aparece en los
  reportes con su nombre, pero no puede entrar.
- Sin "Submission ID" se usa una huella del renglón, así que cargar el mismo archivo dos veces no
  duplica nada.
"""

import hashlib
import re
from collections import Counter, defaultdict
from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import HTTPException, UploadFile
from psycopg import Connection

from app.auth import SessionUser
from app.modules.migracion import lector
from app.modules.migracion import repository as repo

ZONA = ZoneInfo("America/Tijuana")
MAX_MB = 20

# Tipo como viene escrito en Jotform -> clave de tipo_solicitud
TIPOS = {
    "cortesia": "CORTESIA", "cortesias": "CORTESIA",
    "facturacion orden interna": "FACT_OI", "facturacion": "FACT_OI", "orden interna": "FACT_OI",
    "ordenes internas": "FACT_OI", "internas": "FACT_OI", "facturacion de orden interna": "FACT_OI",
    "traslado": "TRASLADO", "traslados": "TRASLADO",
    "accesorios para venta": "ACC_VENTA", "venta de accesorios": "ACC_VENTA",
}


def _permiso(user: SessionUser) -> None:
    if not user.es_admin:
        raise HTTPException(403, "La migración es sólo para el administrador.")


def texto_caso(datos: dict) -> tuple[str, str, str]:
    """(tipo, subtipo, clave normalizada 'tipo|subtipo'). Acepta 'Cortesía · Descuento' en una sola columna."""
    tipo, subtipo = datos.get("tipo", ""), datos.get("subtipo", "")
    if not subtipo:
        partes = re.split(r"\s*(?:·|\||/| - )\s*", tipo, maxsplit=1)
        if len(partes) == 2:
            tipo, subtipo = partes
    return tipo.strip(), subtipo.strip(), f"{lector.normalizar(tipo)}|{lector.normalizar(subtipo)}"


class Contexto:
    """Catálogos cargados una vez por revisión o importación."""

    def __init__(self, conn: Connection):
        self.casos = repo.casos(conn)
        self.alias = repo.alias(conn)
        self.por_tipo: dict[str, list[dict]] = defaultdict(list)
        for c in self.casos:
            self.por_tipo[c["tipo_clave"]].append(c)
        self.usuarios_correo = {u["correo"]: u for u in repo.usuarios(conn)}
        self.usuarios_nombre: dict[str, dict] = {}
        for u in self.usuarios_correo.values():
            self.usuarios_nombre.setdefault(lector.normalizar(u["nombre"]), u)
        self.agencias = {lector.normalizar(x): a["id"] for a in repo.catalogo(conn, "agencia") for x in (a["clave"], a["nombre"])}
        self.deptos = {lector.normalizar(x): d["id"] for d in repo.catalogo(conn, "departamento") for x in (d["clave"], d["nombre"])}

    def caso(self, datos: dict) -> dict | None:
        tipo, subtipo, clave = texto_caso(datos)
        if clave in self.alias:
            return next((c for c in self.casos if c["id"] == self.alias[clave]), None)
        nt, ns = lector.normalizar(tipo), lector.normalizar(subtipo)
        tipo_clave = TIPOS.get(nt)
        candidatos = self.por_tipo.get(tipo_clave, []) if tipo_clave else self.casos
        if not ns:
            sin_subtipo = [c for c in candidatos if not c["subtipo"]]
            if tipo_clave and len(candidatos) == 1:
                return candidatos[0]
            return sin_subtipo[0] if len(sin_subtipo) == 1 and tipo_clave else None
        exactos = [c for c in candidatos if lector.normalizar(c["subtipo"]) == ns]
        if len(exactos) == 1:
            return exactos[0]
        # "Mazda Care" en Cortesía es "Solicitar Mazda Care"; "Garantía" es "Garantía Extendida"
        parecidos = [c for c in candidatos if c["subtipo"] and (ns in lector.normalizar(c["subtipo"]) or lector.normalizar(c["subtipo"]) in ns)]
        return parecidos[0] if len(parecidos) == 1 else None

    def solicitante(self, datos: dict) -> dict | None:
        correo = (datos.get("correo") or "").strip().lower()
        if correo and correo in self.usuarios_correo:
            return self.usuarios_correo[correo]
        nombre = lector.normalizar(datos.get("solicitante"))
        return self.usuarios_nombre.get(nombre) if nombre else None


def huella(datos: dict) -> str:
    if datos.get("jotform_id"):
        return str(datos["jotform_id"])[:80]
    base = "|".join(lector.normalizar(datos.get(k)) for k in ("fecha", "correo", "solicitante", "cliente", "tipo", "subtipo", "costo", "vin"))
    return "h:" + hashlib.sha1(base.encode()).hexdigest()[:24]


def es_prueba(datos: dict) -> bool:
    return any(re.search(r"\bprueba\b", lector.normalizar(datos.get(k))) for k in ("cliente", "motivo", "solicitante"))


def _evaluar(conn: Connection, lote: dict, ctx: Contexto) -> list[dict]:
    """Cada renglón con lo que se haría al importarlo."""
    filas = repo.filas(conn, lote["id"])
    huellas = {f["fila"]: huella(f["datos"]) for f in filas}
    previas = repo.ya_importados(conn, list(huellas.values()))
    vistas: set[str] = set()
    salida = []
    for f in filas:
        d = f["datos"]
        r = {"fila": f["fila"], "datos": d, "huella": huellas[f["fila"]], "solicitud_id": f["solicitud_id"], "avisos": []}
        r["fecha"] = lector.fecha(d.get("fecha"))
        r["caso"] = ctx.caso(d)
        r["usuario"] = ctx.solicitante(d)
        if f["solicitud_id"]:
            r["resultado"] = "importada"
        elif r["huella"] in previas or r["huella"] in vistas:
            r["resultado"] = "duplicada"
        elif es_prueba(d):
            r["resultado"] = "prueba"
        elif r["fecha"] is None:
            r["resultado"] = "error"
            r["error"] = "Sin fecha válida" if not d.get("fecha") else f"Fecha no válida: {d['fecha']}"
        elif r["caso"] is None:
            r["resultado"] = "sin_caso"
        elif not (d.get("correo") or d.get("solicitante")):
            r["resultado"] = "error"
            r["error"] = "Sin solicitante"
        else:
            r["resultado"] = "lista"
        vistas.add(r["huella"])
        if d.get("vin") and not lector.vin(d["vin"]):
            r["avisos"].append("vin")
        if d.get("costo") and lector.monto(d["costo"]) is None:
            r["avisos"].append("costo")
        if not d.get("costo"):
            r["avisos"].append("sin_costo")
        if d.get("departamento") and lector.normalizar(d["departamento"]) not in ctx.deptos:
            r["avisos"].append("departamento")
        if d.get("agencia") and lector.normalizar(d["agencia"]) not in ctx.agencias:
            r["avisos"].append("agencia")
        r["estado"] = "rechazada" if "rechaz" in lector.normalizar(d.get("status")) else "cerrada"
        salida.append(r)
    return salida


def _nombre_caso(c: dict) -> str:
    return f"{c['tipo']} · {c['subtipo']}" if c["subtipo"] else c["tipo"]


def resumen(conn: Connection, lote_id: int, user: SessionUser) -> dict:
    _permiso(user)
    lote = repo.lote(conn, lote_id)
    if not lote:
        raise HTTPException(404, "Lote no encontrado.")
    # [[encabezado, campo], ...]; los primeros lotes lo guardaron como objeto
    columnas = list(lote["columnas"].items()) if isinstance(lote["columnas"], dict) else lote["columnas"]
    ctx = Contexto(conn)
    filas = _evaluar(conn, lote, ctx)
    cuenta = Counter(r["resultado"] for r in filas)
    listas = [r for r in filas if r["resultado"] in ("lista", "importada")]

    por_caso: dict[int, dict] = {}
    for r in listas:
        c = r["caso"]
        x = por_caso.setdefault(c["id"], {"caso_id": c["id"], "caso": _nombre_caso(c), "activo": c["activo"], "filas": 0, "monto": 0})
        x["filas"] += 1
        x["monto"] += float(lector.monto(r["datos"].get("costo")) or 0)

    sin_caso: dict[str, dict] = {}
    for r in filas:
        if r["resultado"] == "sin_caso":
            tipo, subtipo, clave = texto_caso(r["datos"])
            x = sin_caso.setdefault(clave, {"texto": clave, "tipo": tipo, "subtipo": subtipo, "filas": 0, "ejemplo": r["fila"]})
            x["filas"] += 1

    nuevos: dict[str, dict] = {}
    for r in listas:
        if r["usuario"] is None and r["resultado"] == "lista":
            d = r["datos"]
            k = (d.get("correo") or "").lower() or lector.normalizar(d.get("solicitante"))
            x = nuevos.setdefault(k, {"nombre": d.get("solicitante") or d.get("correo", "").split("@")[0], "correo": d.get("correo"), "filas": 0})
            x["filas"] += 1
    existentes = len({r["usuario"]["id"] for r in listas if r["usuario"]})

    fechas = [r["fecha"] for r in listas if r["fecha"]]
    avisos = Counter(a for r in listas for a in r["avisos"])
    return {
        "lote": {k: lote[k] for k in ("id", "archivo", "marca", "agencia", "cargado_en", "importado_en", "importadas")},
        "columnas": [{"encabezado": h, "campo": c} for h, c in columnas],
        "faltan_campos": [c for c in lector.NECESARIOS if c not in {c for _, c in columnas}],
        "total": len(filas),
        "cuenta": {k: cuenta.get(k, 0) for k in ("lista", "importada", "sin_caso", "prueba", "duplicada", "error")},
        "estados": dict(Counter(r["estado"] for r in listas)),
        "desde": min(fechas) if fechas else None,
        "hasta": max(fechas) if fechas else None,
        "por_caso": sorted(por_caso.values(), key=lambda x: -x["filas"]),
        "sin_caso": sorted(sin_caso.values(), key=lambda x: -x["filas"]),
        "solicitantes": {"existentes": existentes, "nuevos": sorted(nuevos.values(), key=lambda x: -x["filas"])},
        "avisos": dict(avisos),
        "errores": [{"fila": r["fila"], "error": r["error"]} for r in filas if r["resultado"] == "error"][:50],
        "casos": [{"id": c["id"], "nombre": _nombre_caso(c), "activo": c["activo"]} for c in ctx.casos],
    }


async def cargar(conn: Connection, archivo: UploadFile, marca_id: int | None, agencia_id: int | None, user: SessionUser) -> dict:
    _permiso(user)
    contenido = await archivo.read(MAX_MB * 1024 * 1024 + 1)
    if len(contenido) > MAX_MB * 1024 * 1024:
        raise HTTPException(422, f"El archivo pasa de {MAX_MB} MB.")
    try:
        columnas, filas = lector.leer(archivo.filename or "archivo", contenido)
    except ValueError as e:
        raise HTTPException(422, str(e)) from None
    except Exception:  # openpyxl o csv con un archivo dañado
        raise HTTPException(422, "No se pudo leer el archivo. Expórtalo otra vez de Jotform como Excel o CSV.") from None
    if not filas:
        raise HTTPException(422, "El archivo no trae renglones con datos.")
    marca = marca_id or user.marca_id or 1
    agencia = agencia_id or user.agencia_id or 1
    lote_id = repo.crear_lote(conn, (archivo.filename or "archivo")[:160], marca, agencia, columnas, user.id)
    repo.guardar_filas(conn, lote_id, filas)
    return resumen(conn, lote_id, user)


def listar(conn: Connection, user: SessionUser) -> list[dict]:
    _permiso(user)
    return repo.lotes(conn)


def asignar(conn: Connection, texto: str, caso_id: int, user: SessionUser) -> None:
    _permiso(user)
    repo.guardar_alias(conn, texto, caso_id, user.id)


def _correo_historico(nombre: str, usados: set[str]) -> str:
    base = re.sub(r"[^a-z0-9]+", ".", lector.normalizar(nombre)).strip(".") or "solicitante"
    correo, n = f"jotform.{base}@historico.invalid", 1
    while correo in usados:
        n += 1
        correo = f"jotform.{base}.{n}@historico.invalid"
    usados.add(correo)
    return correo


def importar(conn: Connection, lote_id: int, user: SessionUser) -> dict:
    _permiso(user)
    lote = repo.lote(conn, lote_id)
    if not lote:
        raise HTTPException(404, "Lote no encontrado.")
    ctx = Contexto(conn)
    filas = [r for r in _evaluar(conn, lote, ctx) if r["resultado"] == "lista"]
    if not filas:
        raise HTTPException(409, "No hay renglones listos para importar en este lote.")
    filas.sort(key=lambda r: (r["fecha"], r["fila"]))  # el folio JF- sigue el orden de las fechas
    usados = set(ctx.usuarios_correo)
    creados: dict[str, int] = {}
    nuevas = 0
    for r in filas:
        d = r["datos"]
        if r["usuario"]:
            solicitante_id = r["usuario"]["id"]
        else:
            k = (d.get("correo") or "").lower() or "n:" + lector.normalizar(d.get("solicitante"))
            if k not in creados:
                nombre = (d.get("solicitante") or (d.get("correo") or "").split("@")[0] or "Solicitante")[:120]
                correo = (d.get("correo") or "").lower()
                if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", correo) or correo in usados:
                    correo = _correo_historico(nombre, usados)
                usados.add(correo)
                creados[k] = repo.crear_usuario(conn, nombre, correo, lote["agencia_id"], lote["marca_id"])
            solicitante_id = creados[k]
        fecha: datetime = r["fecha"]
        if fecha.tzinfo is None:
            fecha = fecha.replace(tzinfo=ZONA)
        solicitud_id, _ = repo.insertar_solicitud(conn, {
            "caso_id": r["caso"]["id"], "solicitante_id": solicitante_id,
            "agencia_id": ctx.agencias.get(lector.normalizar(d.get("agencia")), lote["agencia_id"]),
            "marca_id": lote["marca_id"],
            "departamento_id": ctx.deptos.get(lector.normalizar(d.get("departamento"))),
            "estado": r["estado"], "cliente": (d.get("cliente") or "")[:160] or None, "vin": lector.vin(d.get("vin")),
            "costo": lector.monto(d.get("costo")), "motivo": d.get("motivo"), "numero_orden": lector.digitos(d.get("numero_orden")),
            "fecha": fecha, "jotform_id": r["huella"], "lote_id": lote_id, "status": (d.get("status") or "")[:120] or None,
            "importado_por": user.id,
        })
        repo.marcar_fila(conn, lote_id, r["fila"], solicitud_id)
        nuevas += 1
    repo.cerrar_lote(conn, lote_id, user.id)
    return {"importadas": nuevas, "usuarios_creados": len(creados), "resumen": resumen(conn, lote_id, user)}


def deshacer(conn: Connection, lote_id: int, user: SessionUser) -> dict:
    _permiso(user)
    if not repo.lote(conn, lote_id):
        raise HTTPException(404, "Lote no encontrado.")
    n = repo.deshacer(conn, lote_id)
    repo.cerrar_lote(conn, lote_id, None)
    return {"borradas": n, "resumen": resumen(conn, lote_id, user)}


def borrar(conn: Connection, lote_id: int, user: SessionUser) -> None:
    _permiso(user)
    lote = repo.lote(conn, lote_id)
    if not lote:
        raise HTTPException(404, "Lote no encontrado.")
    if lote["importadas"]:
        raise HTTPException(409, "Deshaz la importación antes de borrar el lote.")
    repo.borrar_lote(conn, lote_id)
