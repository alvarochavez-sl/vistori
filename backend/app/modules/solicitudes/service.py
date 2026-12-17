"""Reglas de captura (Fase 2).

- Captura quien tiene el rol Solicitante; la solicitud queda a su nombre, con
  su agencia y su marca (regla de roles 4).
- Sólo el solicitante edita, y sólo en Borrador o Devuelta (reglas de estado 1).
- Enviar valida con fn_campos_faltantes y arma la ruta con fn_enviar_solicitud.
- Ve una solicitud su solicitante, el administrador de su marca y quien tenga
  (o cubra como suplente) un rol de su ruta.
"""

from datetime import date
from decimal import Decimal

from fastapi import HTTPException, UploadFile
from fastapi.responses import FileResponse
from psycopg import Connection

from app.auth import SessionUser
from app.modules.catalogos.service import marca_alcance
from app.modules.matriz.router import _matriz
from app.modules.solicitudes import archivos as almacen
from app.modules.solicitudes import repository as repo
from app.modules.solicitudes.schema import (
    COLUMNAS, ETIQUETAS, TIPOS_ARCHIVO, NuevaSolicitudIn, SolicitudIn,
)

EDITABLES = ("borrador", "devuelta")
CANCELABLES = ("borrador", "en_aprobacion", "devuelta")

# Campo -> tabla del catálogo que lo respalda
REFERENCIAS = {
    "modelo_id": "modelo",
    "version_id": "version_unidad",
    "servicio_km_id": "servicio_km",
    "garantia_tipo_id": "garantia_tipo",
    "tipo_descuento_id": "tipo_descuento",
    "departamento_id": "departamento",
    "origen_id": "agencia",
    "destino_id": "agencia",
}


class CamposInvalidos(HTTPException):
    """422 con el mensaje general y el error de cada campo."""

    def __init__(self, campos: dict[str, str], mensaje: str | None = None):
        primero = next(iter(campos.values()))
        super().__init__(422, {"mensaje": mensaje or primero, "campos": campos})


# ---------------------------------------------------------------------------
# Qué se captura en cada caso
# ---------------------------------------------------------------------------
def columnas_del_caso(caso: dict) -> set[str]:
    cols = {"cliente_nombre", "cliente_cuenta"}
    if caso["requiere_vin"]:
        cols.add("vin")
        # El modelo se deriva del VIN (lo resuelve QBI): se guarda aunque el caso no lo pida
        # como campo visible, para que llegue solo al certificado (p. ej. Mazda Care).
        cols.add("modelo_id")
    if caso["pide_departamento"]:
        cols.add("departamento_id")
    if not caso["calcula_total"]:
        cols.add("costo_total")
    cols |= {c["campo"] for c in caso["campos"] if c["campo"] in COLUMNAS}
    return cols


def archivos_del_caso(caso: dict) -> list[str]:
    tipos = [c["campo"].split(":", 1)[1] for c in caso["campos"] if c["campo"].startswith("archivo:")]
    return [*tipos, "otro"]


def _limite_monto(conn: Connection) -> Decimal | None:
    valor = repo.parametro(conn, "monto_limite_gg")
    return Decimal(valor) if valor else None


def _valores(conn: Connection, caso: dict, data: SolicitudIn, marca_id: int | None,
             actual: dict | None, fecha_base: date) -> dict:
    """Valores a guardar, sólo los del caso, con las reglas que cruzan campos."""
    enviados = data.model_dump(exclude_unset=True, exclude={"accesorios", "caso_id", "marca_id"})
    permitidas = columnas_del_caso(caso)
    valores = {k: v for k, v in enviados.items() if k in permitidas}
    errores: dict[str, str] = {}

    for campo, tabla in REFERENCIAS.items():
        v = valores.get(campo)
        if v is not None and not repo.activo(conn, tabla, v):
            errores[campo] = "Esa opción ya no está disponible."
    if valores.get("modelo_id") and "modelo_id" not in errores:
        if not repo.pertenece_a_marca(conn, "modelo", valores["modelo_id"], marca_id):
            errores["modelo_id"] = "Ese modelo no es de la marca de la solicitud."

    if caso["permite_costo_cero"]:
        valores["costo_total"] = Decimal("0")  # Lavado: no pide costo, se guarda en 0
    costo = valores.get("costo_total")
    if costo is not None and costo == 0 and not caso["permite_costo_cero"]:
        errores["costo_total"] = "El costo debe ser mayor que 0."

    fecha = valores.get("fecha_instalacion")
    if fecha is not None and fecha < fecha_base:
        errores["fecha_instalacion"] = "La fecha de instalación no puede ser anterior a la solicitud."

    origen = valores.get("origen_id", actual.get("origen_id") if actual else None)
    destino = valores.get("destino_id", actual.get("destino_id") if actual else None)
    if origen is not None and origen == destino:
        errores["destino_id"] = "El destino debe ser distinto del origen."

    if errores:
        raise CamposInvalidos(errores)
    return valores


def _accesorios(caso: dict, data: SolicitudIn) -> list[dict] | None:
    if data.accesorios is None or not caso["calcula_total"]:
        return None
    return [a.model_dump() for a in data.accesorios]


# ---------------------------------------------------------------------------
# Permisos
# ---------------------------------------------------------------------------
def _puede_ver(conn: Connection, s: dict, user: SessionUser) -> bool:
    if s["solicitante_id"] == user.id:
        return True
    if user.es_admin and (user.es_superadmin or s["marca_id"] == user.marca_id):
        return True
    return repo.participa(conn, s["id"], user.id)


def _visible(conn: Connection, solicitud_id: int, user: SessionUser) -> dict:
    s = repo.base(conn, solicitud_id)
    if not s or not _puede_ver(conn, s, user):
        raise HTTPException(404, "Solicitud no encontrada.")
    return s


def _editable(conn: Connection, solicitud_id: int, user: SessionUser) -> dict:
    s = _visible(conn, solicitud_id, user)
    if s["solicitante_id"] != user.id:
        raise HTTPException(403, "Sólo quien la capturó puede modificarla.")
    if s["estado"] not in EDITABLES:
        raise HTTPException(409, f"La solicitud {s['folio']} ya fue enviada y no se puede modificar.")
    return s


# ---------------------------------------------------------------------------
# Casos y opciones para el formulario
# ---------------------------------------------------------------------------
def opciones(conn: Connection, user: SessionUser) -> dict:
    marca = marca_alcance(user)
    casos = []
    for c in _matriz(conn, user):
        if not c["activo"]:
            continue
        caso = repo.caso(conn, c["id"])
        assert caso
        casos.append({
            "id": c["id"], "clave": c["clave"], "subtipo": c["subtipo"],
            "tipo_clave": c["tipo_clave"], "tipo": c["tipo"],
            "requiere_vin": c["requiere_vin"], "pide_departamento": c["pide_departamento"],
            "permite_costo_cero": c["permite_costo_cero"], "calcula_total": c["calcula_total"],
            "hist_solicitudes": c["hist_solicitudes"],
            "campos": [x["campo"] for x in caso["campos"]],
            "archivos": archivos_del_caso(caso),
            "pasos": c["pasos"], "faltan": c["faltan"], "listo": c["listo"],
        })
    return {
        "casos": casos,
        "catalogos": repo.opciones(conn, marca),
        "parametros": {
            "monto_limite_gg": repo.parametro(conn, "monto_limite_gg"),
            "motivo_min_caracteres": int(repo.parametro(conn, "motivo_min_caracteres") or 10),
            "archivo_max_mb": int(repo.parametro(conn, "archivo_max_mb") or 10),
            "dias_duplicado": int(repo.parametro(conn, "dias_duplicado") or 30),
        },
        "etiquetas": ETIQUETAS,
        "tipos_archivo": TIPOS_ARCHIVO,
        "puede_capturar": "SOLICITANTE" in user.claves,
        "elige_marca": user.marca_id is None,
    }


# ---------------------------------------------------------------------------
# Crear, guardar, enviar, cancelar
# ---------------------------------------------------------------------------
def crear(conn: Connection, data: NuevaSolicitudIn, user: SessionUser) -> dict:
    if "SOLICITANTE" not in user.claves:
        raise HTTPException(403, "Sólo quien tiene el rol Solicitante captura solicitudes.")
    caso = repo.caso(conn, data.caso_id)
    if not caso or not caso["activo"]:
        raise HTTPException(422, "Ese tipo de solicitud no está disponible.")
    marca_id = user.marca_id or data.marca_id
    if not marca_id:
        raise CamposInvalidos({"marca_id": "Elige la marca de la solicitud."})
    if not repo.activo(conn, "marca", marca_id):
        raise CamposInvalidos({"marca_id": "Esa marca no está activa."})

    valores = _valores(conn, caso, data, marca_id, None, date.today())
    if caso["permite_costo_cero"] and valores.get("costo_total") is None:
        valores["costo_total"] = Decimal("0")
    valores.update(caso_id=caso["id"], solicitante_id=user.id, agencia_id=user.agencia_id, marca_id=marca_id)
    solicitud_id = repo.crear(conn, valores)
    accesorios = _accesorios(caso, data)
    if accesorios is not None:
        repo.reemplazar_accesorios(conn, solicitud_id, accesorios)
    repo.historial(conn, solicitud_id, user.id, "crear", None, "borrador")
    return detalle(conn, solicitud_id, user)


def guardar(conn: Connection, solicitud_id: int, data: SolicitudIn, user: SessionUser) -> dict:
    s = _editable(conn, solicitud_id, user)
    caso = repo.caso(conn, s["caso_id"])
    assert caso
    valores = _valores(conn, caso, data, s["marca_id"], s, s["creado_en"].date())
    repo.actualizar(conn, solicitud_id, valores)
    accesorios = _accesorios(caso, data)
    if accesorios is not None:
        repo.reemplazar_accesorios(conn, solicitud_id, accesorios)
    return detalle(conn, solicitud_id, user)


def enviar(conn: Connection, solicitud_id: int, user: SessionUser) -> dict:
    s = _editable(conn, solicitud_id, user)
    faltan = repo.faltantes(conn, solicitud_id)
    if faltan:
        nombres = [ETIQUETAS.get(f, f) for f in faltan]
        campos = {f: "Falta este dato." for f in faltan}
        if "motivo" in faltan:
            minimo = repo.parametro(conn, "motivo_min_caracteres")
            campos["motivo"] = f"Escribe el motivo con al menos {minimo} caracteres."
        raise CamposInvalidos(campos, mensaje=f"Falta completar: {', '.join(nombres)}.")

    # El primer paso que aplica necesita a alguien que lo atienda
    limite = _limite_monto(conn)
    costo = s["costo_total"] or Decimal("0")
    for paso in repo.ruta_prevista(conn, s["caso_id"], s["agencia_id"], user.id):
        if paso["usa_limite_monto"] and limite is not None and costo <= limite:
            continue
        if not paso["personas"]:
            raise HTTPException(
                409,
                f"Nadie puede atender el primer paso ({paso['rol_nombre']}). Pide al administrador que asigne un titular.",
            )
        break

    # Facturación con Mazda Care: el folio debe valer para este VIN y este servicio
    if s.get("valida_certificado"):
        v = repo.validar_folio_mc(conn, solicitud_id)
        if v and not v["ok"]:
            raise CamposInvalidos({"folio_mazda_care": v["mensaje"]})

    conn.execute("SELECT fn_enviar_solicitud(%s, %s)", (solicitud_id, user.id))
    return detalle(conn, solicitud_id, user)


def cancelar(conn: Connection, solicitud_id: int, comentario: str | None, user: SessionUser) -> dict:
    s = _visible(conn, solicitud_id, user)
    if s["solicitante_id"] != user.id:
        raise HTTPException(403, "Sólo quien la capturó puede cancelarla.")
    conn.execute("SELECT fn_cancelar(%s, %s, %s)", (solicitud_id, user.id, comentario))
    return detalle(conn, solicitud_id, user)


# ---------------------------------------------------------------------------
# Archivos
# ---------------------------------------------------------------------------
def subir_archivo(conn: Connection, solicitud_id: int, tipo: str, upload: UploadFile, user: SessionUser) -> dict:
    s = _editable(conn, solicitud_id, user)
    caso = repo.caso(conn, s["caso_id"])
    assert caso
    if tipo not in archivos_del_caso(caso):
        raise HTTPException(422, "Este tipo de solicitud no lleva ese documento.")
    actuales = [a for a in repo.archivos(conn, solicitud_id) if a["tipo"] == tipo]
    if tipo == "otro" and len(actuales) >= 10:
        raise HTTPException(422, "Se permiten hasta 10 documentos adicionales.")

    max_mb = int(repo.parametro(conn, "archivo_max_mb") or 10)
    info = almacen.guardar(solicitud_id, upload, max_mb)
    try:
        repo.crear_archivo(conn, {
            **info, "solicitud_id": solicitud_id, "tipo": tipo,
            "nombre": almacen.nombre_seguro(upload.filename), "subido_por": user.id,
        })
        # Un documento requerido se reemplaza; los adicionales se acumulan
        if tipo != "otro":
            for viejo in actuales:
                fila = repo.archivo(conn, viejo["id"])
                conn.execute("DELETE FROM solicitud_archivo WHERE id = %s", (viejo["id"],))
                if fila:
                    almacen.borrar(fila["ruta"])
    except BaseException:
        almacen.borrar(info["ruta"])
        raise
    return detalle(conn, solicitud_id, user)


def borrar_archivo(conn: Connection, solicitud_id: int, archivo_id: int, user: SessionUser) -> dict:
    _editable(conn, solicitud_id, user)
    fila = repo.archivo(conn, archivo_id)
    if not fila or fila["solicitud_id"] != solicitud_id:
        raise HTTPException(404, "Archivo no encontrado.")
    conn.execute("DELETE FROM solicitud_archivo WHERE id = %s", (archivo_id,))
    almacen.borrar(fila["ruta"])
    return detalle(conn, solicitud_id, user)


def descargar(conn: Connection, solicitud_id: int, archivo_id: int, user: SessionUser) -> FileResponse:
    _visible(conn, solicitud_id, user)
    fila = repo.archivo(conn, archivo_id)
    if not fila or fila["solicitud_id"] != solicitud_id:
        raise HTTPException(404, "Archivo no encontrado.")
    ruta = almacen.ruta_absoluta(fila["ruta"])
    if not ruta.exists():
        raise HTTPException(404, "El archivo ya no está en el almacenamiento.")
    return FileResponse(ruta, media_type=fila["mime"], filename=fila["nombre"], content_disposition_type="inline")


# ---------------------------------------------------------------------------
# Lectura
# ---------------------------------------------------------------------------
def listar(conn: Connection, user: SessionUser, alcance: str) -> list[dict]:
    if alcance == "todas":
        if not user.es_admin:
            raise HTTPException(403, "Sólo el administrador ve todas las solicitudes.")
        return repo.listar(conn, solicitante=None, marca=marca_alcance(user))
    return repo.listar(conn, solicitante=user.id, marca=None)


def detalle(conn: Connection, solicitud_id: int, user: SessionUser) -> dict:
    _visible(conn, solicitud_id, user)
    d = repo.detalle(conn, solicitud_id)
    assert d
    caso = repo.caso(conn, d["caso_id"])
    assert caso
    propia = d["solicitante_id"] == user.id
    editable = propia and d["estado"] in EDITABLES
    limite = _limite_monto(conn)

    d["campos"] = [x["campo"] for x in caso["campos"]]
    d["columnas"] = sorted(columnas_del_caso(caso))
    d["archivos_permitidos"] = archivos_del_caso(caso)
    d["accesorios"] = repo.accesorios(conn, solicitud_id)
    d["archivos"] = repo.archivos(conn, solicitud_id)
    d["pasos"] = repo.pasos(conn, solicitud_id)
    d["historial"] = repo.historial_de(conn, solicitud_id)
    d["faltan"] = repo.faltantes(conn, solicitud_id) if editable else []
    d["duplicados"] = repo.duplicados(conn, solicitud_id)
    d["limite_monto"] = limite
    d["ruta_prevista"] = None
    if editable:
        costo = d["costo_total"] or Decimal("0")
        ruta = repo.ruta_prevista(conn, d["caso_id"], d["agencia_id"], d["solicitante_id"])
        for p in ruta:
            p["aplica"] = not (p["usa_limite_monto"] and limite is not None and costo <= limite)
        d["ruta_prevista"] = ruta
    d["mi_paso"] = None if propia else repo.mi_paso(conn, solicitud_id, user.id)
    d["certificado"] = repo.certificado_de(conn, solicitud_id)
    d["validacion_folio"] = (
        repo.validar_folio_mc(conn, solicitud_id) if d["valida_certificado"] and d["folio_mazda_care"] else None
    )
    d["puede"] = {
        "editar": editable,
        "enviar": editable,
        "cancelar": propia and d["estado"] in CANCELABLES,
        "resolver": d["mi_paso"] is not None,
    }
    return d
