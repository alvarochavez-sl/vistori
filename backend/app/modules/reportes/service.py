"""Reportes (Fase 5): indicadores, series, tabla de control con semáforo y exportación a Excel.

- Ve los reportes el administrador, Gerencia General y Dirección (`SessionUser.ve_reportes`),
  siempre dentro de su marca.
- Sin filtro de estado, los montos cuentan En cumplimiento y Cerradas; Rechazadas y Canceladas
  se informan aparte (regla de reporte 2). Con filtro de estado, cuenta lo que se pidió.
"""

from datetime import datetime
from io import BytesIO

from fastapi import HTTPException
from fastapi.responses import StreamingResponse
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from psycopg import Connection

from app.auth import SessionUser
from app.modules.catalogos.service import marca_alcance
from app.modules.reportes import repository as repo
from app.modules.reportes.repository import CONTADOS, Filtro

ESTADOS = {
    "borrador": "Borrador", "en_aprobacion": "En aprobación", "en_cumplimiento": "En cumplimiento",
    "cerrada": "Cerrada", "devuelta": "Devuelta", "rechazada": "Rechazada", "cancelada": "Cancelada",
}


def _permiso(user: SessionUser) -> None:
    if not user.ve_reportes:
        raise HTTPException(403, "Los reportes son para administración, Gerencia General y Dirección.")


def _filtro(user: SessionUser, **kw) -> Filtro:
    estados = [e for e in (kw.pop("estados") or []) if e in ESTADOS and e != "borrador"]
    f = Filtro(**kw, estados=estados, marca_id=marca_alcance(user))
    if f.desde and f.hasta and f.desde > f.hasta:
        raise HTTPException(422, {"mensaje": "La fecha inicial es posterior a la final.", "campos": {"desde": "Revisa el rango."}})
    return f


def opciones(conn: Connection, user: SessionUser) -> dict:
    _permiso(user)
    return repo.opciones(conn, marca_alcance(user))


def tablero(conn: Connection, user: SessionUser, **kw) -> dict:
    _permiso(user)
    f = _filtro(user, **kw)
    estados = f.estados or list(CONTADOS)
    sem = repo.opciones(conn, f.marca_id)["semaforo"] or {}
    amarillo, rojo = sem.get("amarillo") or 2, sem.get("rojo") or 5
    abiertas = repo.abiertas(conn, f)
    for a in abiertas:
        d = a["dias"] or 0
        a["nivel"] = "rojo" if d >= rojo else "amarillo" if d >= amarillo else "verde"
    return {
        "estados_contados": estados,
        "indicadores": repo.indicadores(conn, f, estados),
        "por_estado": repo.por_estado(conn, f),
        "por_mes": repo.por_mes(conn, f, estados),
        "por_agencia": repo.por_agencia(conn, f, estados),
        "cortesias": repo.cortesias(conn, f, estados),
        "internas": repo.internas(conn, f, estados),
        "abiertas": abiertas,
        "semaforo": {"amarillo": amarillo, "rojo": rojo},
    }


def exportar(conn: Connection, user: SessionUser, **kw) -> StreamingResponse:
    """Excel con las columnas de la pestaña Datos. Sin filtro de estado incluye todos (salvo borradores)."""
    _permiso(user)
    f = _filtro(user, **kw)
    filas = repo.exportar(conn, f, f.estados or None)

    wb = Workbook()
    ws = wb.active
    ws.title = "Datos"
    encabezado = ["Fecha", "Folio", "Solicitante", "Cliente", "Tipo", "Costo", "Agencia", "Departamento", "Estatus", "Origen"]
    ws.append(encabezado)
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="1D1F20")
        c.alignment = Alignment(vertical="center")
    for r in filas:
        ws.append([
            r["fecha"], r["folio"], r["solicitante"], r["cliente"], r["tipo"],
            float(r["costo"]) if r["costo"] is not None else None, r["agencia"], r["departamento"],
            ESTADOS.get(r["estado"], r["estado"]), "Jotform" if r["origen_dato"] == "jotform" else "Vistori",
        ])
    for fila in ws.iter_rows(min_row=2):
        fila[0].number_format = "dd/mm/yyyy"
        fila[5].number_format = '"$"#,##0.00'
    anchos = [12, 12, 28, 32, 34, 14, 14, 16, 16, 10]
    for i, w in enumerate(anchos, start=1):
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(encabezado))}{max(len(filas) + 1, 1)}"

    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)
    nombre = f"vistori-datos-{datetime.now():%Y%m%d-%H%M}.xlsx"
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{nombre}"'},
    )

