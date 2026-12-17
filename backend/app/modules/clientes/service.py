"""Clientes y sus VIN desde QBI, acotados a la marca del usuario.

En QBI el cliente no tiene marca; sus vehículos sí (des_marca). Por eso un cliente se muestra sólo si
tiene al menos un vehículo de la marca, y de él sólo se listan los vehículos de esa marca.
El superusuario sin marca ve todas.
"""

import asyncio
import re
import unicodedata
from urllib.parse import quote

from fastapi import HTTPException
from psycopg import Connection

from app.auth import SessionUser
from app.core import qbi
from app.core.db import fetch_all, fetch_one

LIMITE_BUSQUEDA = 50
VIN_RE = re.compile(r"^[A-HJ-NPR-Z0-9]{17}$")

_busquedas = qbi.Cache(segundos=300)
_vehiculos = qbi.Cache(segundos=300, maximo=2000)


def _norm(s: str | None) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", s).strip().upper()


def marca_de(conn: Connection, user: SessionUser, marca_id: int | None) -> str | None:
    """La marca que acota la búsqueda: la del usuario; sólo el superusuario puede elegir otra (o ninguna)."""
    if not user.es_superadmin:
        if not user.marca:
            raise HTTPException(403, "Tu usuario no tiene marca asignada.")
        return user.marca
    if marca_id is None:
        return user.marca
    m = fetch_one(conn, "SELECT nombre FROM marca WHERE id = %(id)s", {"id": marca_id})
    if not m:
        raise HTTPException(404, "Esa marca no existe.")
    return m["nombre"]


def mapa_modelos(conn: Connection, marca: str | None) -> dict[str, int]:
    """Nombre normalizado del modelo -> id del catálogo, para la marca dada.

    Sirve para resolver el modelo que trae QBI (texto) al modelo_id del catálogo,
    y así precargarlo en la solicitud y en el certificado. Sin marca, no resuelve.
    """
    if not marca:
        return {}
    filas = fetch_all(
        conn,
        """
        SELECT mo.id, mo.nombre
          FROM modelo mo
          JOIN marca m ON m.id = mo.marca_id
         WHERE m.nombre = %s AND mo.activo
        """,
        (marca,),
    )
    return {_norm(f["nombre"]): f["id"] for f in filas}


def _vehiculo(v: dict, modelos: dict[str, int] | None = None) -> dict:
    vin = (v.get("bastidor") or "").strip().upper()
    modelo = (v.get("des_modelo") or "").strip() or None
    return {
        "vin": vin or None,
        "vin_valido": bool(VIN_RE.match(vin)),
        "marca": (v.get("des_marca") or "").strip().title() or None,
        "modelo": modelo,
        # Resuelto contra el catálogo de la marca (coincidencia por nombre normalizado); None si no coincide
        "modelo_id": (modelos or {}).get(_norm(modelo)) if modelo else None,
        "anio": (v.get("anio_vehi") or "").strip() or None,
        "color": (v.get("des_color") or "").strip().title() or None,
        "placas": (v.get("matricula") or "").strip() or None,
    }


async def _vehiculos_de(cuenta: str) -> list[dict]:
    hit = _vehiculos.get(cuenta)
    if hit is not None:
        return hit
    r = await qbi.get(f"/clientes/{quote(cuenta, safe='')}/vehiculos", {"limit": 100})
    datos = (r or {}).get("data") or []
    _vehiculos.put(cuenta, datos)
    return datos


def _de_marca(vehiculos: list[dict], marca: str | None, modelos: dict[str, int] | None = None) -> list[dict]:
    objetivo = _norm(marca) if marca else None
    out = [
        _vehiculo(v, modelos) for v in vehiculos
        if v.get("_ac_vigente", True) is not False and (objetivo is None or _norm(v.get("des_marca")) == objetivo)
    ]
    # Sin VIN no sirve para la solicitud; los VIN válidos primero, los más recientes arriba
    out = [v for v in out if v["vin"]]
    return sorted(out, key=lambda v: (not v["vin_valido"], -(int(v["anio"]) if (v["anio"] or "").isdigit() else 0)))


def _cliente(c: dict, vehiculos: list[dict]) -> dict:
    nombre = (c.get("nombre") or c.get("nombre_comercial") or "").strip()
    return {
        "cuenta": str(c["cuenta"]).strip(),
        "nombre": re.sub(r"\s+", " ", nombre),
        "rfc": (c.get("dni") or "").strip() or None,
        "localidad": (c.get("des_delegacion") or c.get("localidad") or c.get("municipio") or "").strip().title() or None,
        "vehiculos": vehiculos,
    }


async def buscar(texto: str, marca: str | None, modelos: dict[str, int] | None = None) -> dict:
    q = re.sub(r"\s+", " ", texto).strip()
    if len(q) < 3:
        raise HTTPException(422, "Escribe al menos 3 letras del nombre, RFC o teléfono.")
    clave = (_norm(q), _norm(marca))
    hit = _busquedas.get(clave)
    if hit is not None:
        return hit

    r = await qbi.get("/clientes/buscar", {"q": q, "limit": LIMITE_BUSQUEDA})
    candidatos = [c for c in (r or {}).get("data") or [] if c.get("cuenta") and c.get("_ac_vigente", True) is not False]

    sem = asyncio.Semaphore(12)

    async def con_vehiculos(c: dict) -> dict | None:
        async with sem:
            vs = _de_marca(await _vehiculos_de(str(c["cuenta"]).strip()), marca, modelos)
        return _cliente(c, vs) if vs else None

    clientes = [x for x in await asyncio.gather(*(con_vehiculos(c) for c in candidatos)) if x]
    res = {
        "marca": marca,
        "clientes": clientes,
        "revisados": len(candidatos),
        # QBI devolvió el máximo: puede haber más; conviene afinar la búsqueda
        "hay_mas": len(candidatos) >= LIMITE_BUSQUEDA,
    }
    _busquedas.put(clave, res)
    return res


async def vehiculos(cuenta: str, marca: str | None, modelos: dict[str, int] | None = None) -> dict:
    cuenta = cuenta.strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,20}", cuenta):
        raise HTTPException(422, "Cuenta no válida.")
    return {"cuenta": cuenta, "marca": marca, "vehiculos": _de_marca(await _vehiculos_de(cuenta), marca, modelos)}
