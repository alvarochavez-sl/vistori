from fastapi import HTTPException, status
from psycopg import Connection

from app.auth import SessionUser
from app.core import auditoria
from app.modules.catalogos.service import marca_alcance
from app.modules.usuarios import repository as repo
from app.modules.usuarios.schema import RolesIn, UsuarioIn, UsuarioPatch


def _en_alcance(conn: Connection, user_id: int, actor: SessionUser) -> dict:
    usuario = repo.obtener(conn, user_id)
    if not usuario or (not actor.es_superadmin and usuario["marca_id"] != actor.marca_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Usuario no encontrado.")
    return usuario


def listar(conn: Connection, actor: SessionUser) -> list[dict]:
    return repo.listar(conn, marca_alcance(actor))


def crear(conn: Connection, datos: UsuarioIn, actor: SessionUser) -> dict:
    valores = datos.model_dump()
    valores["nombre"] = " ".join(valores["nombre"].split())
    if not actor.es_superadmin:
        # Un administrador de marca da de alta usuarios de su propia marca
        valores["marca_id"] = actor.marca_id
        valores["es_superadmin"] = False
    if not valores["es_superadmin"] and not valores["marca_id"]:
        raise HTTPException(422, "Elige la marca del usuario.")
    user_id = repo.crear(conn, valores)
    auditoria.registrar(conn, actor.id, "usuario", user_id, "crear", {"correo": valores["correo"]})
    return repo.obtener(conn, user_id) or {}


def actualizar(conn: Connection, user_id: int, datos: UsuarioPatch, actor: SessionUser) -> dict:
    actual = _en_alcance(conn, user_id, actor)
    cambios = datos.model_dump(exclude_unset=True)
    if "nombre" in cambios and cambios["nombre"]:
        cambios["nombre"] = " ".join(cambios["nombre"].split())
    if not actor.es_superadmin:
        cambios.pop("es_superadmin", None)
        cambios.pop("marca_id", None)
    if user_id == actor.id and cambios.get("activo") is False:
        raise HTTPException(422, "No puedes desactivar tu propio usuario.")
    if user_id == actor.id and cambios.get("es_superadmin") is False:
        raise HTTPException(422, "No puedes quitarte el acceso de superusuario.")
    es_super = cambios.get("es_superadmin", actual["es_superadmin"])
    marca = cambios.get("marca_id", actual["marca_id"])
    if not es_super and not marca:
        raise HTTPException(422, "Un usuario que no es superusuario necesita una marca.")
    repo.actualizar(conn, user_id, cambios)
    auditoria.registrar(conn, actor.id, "usuario", user_id, "editar", cambios)
    return repo.obtener(conn, user_id) or {}


def asignar_roles(conn: Connection, user_id: int, datos: RolesIn, actor: SessionUser) -> dict:
    _en_alcance(conn, user_id, actor)
    validos = repo.roles_validos(conn)
    vistos: set[int] = set()
    roles = []
    for r in datos.roles:
        if r.rol_id not in validos:
            raise HTTPException(422, "Uno de los roles no existe.")
        if r.rol_id in vistos:
            raise HTTPException(422, "Un rol sólo se asigna una vez por usuario.")
        if validos[r.rol_id] == "ADMIN" and not actor.es_superadmin:
            raise HTTPException(403, "Sólo el superusuario asigna el rol de administrador.")
        vistos.add(r.rol_id)
        roles.append(r.model_dump())
    if user_id == actor.id and actor.es_admin and not actor.es_superadmin:
        if not any(validos[r["rol_id"]] == "ADMIN" for r in roles):
            raise HTTPException(422, "No puedes quitarte el rol de administrador.")
    repo.reemplazar_roles(conn, user_id, roles)
    auditoria.registrar(conn, actor.id, "usuario_rol", user_id, "asignar_rol", {"roles": roles})
    return repo.obtener(conn, user_id) or {}
