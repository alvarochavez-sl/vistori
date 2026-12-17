"""Autenticación: Google OAuth, cookie de sesión con JWT y permisos por rol.

El usuario debe existir y estar activo en la tabla `usuario`: Google sólo
confirma la identidad; quién entra y con qué roles lo decide el sistema.
"""

import hashlib
import hmac
import os
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated
from urllib.parse import urlencode

import httpx
import jwt
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import RedirectResponse
from psycopg import Connection
from pydantic import BaseModel, EmailStr

from app.core.config import get_settings
from app.core.db import fetch_all, fetch_one, get_conn
from app.modules.bandeja.repository import aprueba

router = APIRouter(prefix="/api/auth", tags=["auth"])

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"
STATE_COOKIE = "vistori_oauth_state"
JWT_ALG = "HS256"

# Parámetros de scrypt (RFC 7914). Coste razonable para un login interactivo.
_SCRYPT_N, _SCRYPT_R, _SCRYPT_P, _SCRYPT_DKLEN = 2**14, 8, 1, 32


def hash_clave(clave: str) -> str:
    """Devuelve `scrypt$<sal_hex>$<hash_hex>` con una sal nueva por contraseña."""
    salt = os.urandom(16)
    dk = hashlib.scrypt(clave.encode(), salt=salt, n=_SCRYPT_N, r=_SCRYPT_R, p=_SCRYPT_P, dklen=_SCRYPT_DKLEN)
    return f"scrypt${salt.hex()}${dk.hex()}"


def firma_clave_valida(clave: str | None) -> bool:
    """SIMULACIÓN de firma: la contraseña tecleada al aprobar debe coincidir con la de soporte.

    Temporal, hasta conectar Google re-auth o TOTP. Comparación en tiempo constante.
    """
    esperada = get_settings().soporte_clave
    if not esperada:
        return True  # no configurada: no se exige (falla abierto para no bloquear aprobaciones)
    return bool(clave) and hmac.compare_digest(clave, esperada)


def verifica_clave(clave: str, almacenado: str | None) -> bool:
    """Comprueba la contraseña contra el hash guardado, en tiempo constante."""
    if not almacenado:
        return False
    try:
        algo, salt_hex, hash_hex = almacenado.split("$")
        if algo != "scrypt":
            return False
        dk = hashlib.scrypt(
            clave.encode(), salt=bytes.fromhex(salt_hex),
            n=_SCRYPT_N, r=_SCRYPT_R, p=_SCRYPT_P, dklen=_SCRYPT_DKLEN,
        )
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(dk, bytes.fromhex(hash_hex))


# ---------------------------------------------------------------------------
# Usuario de la sesión
# ---------------------------------------------------------------------------
class SessionUser(BaseModel):
    id: int
    nombre: str
    correo: str
    avatar_url: str | None
    agencia_id: int | None
    agencia: str | None
    marca_id: int | None
    marca: str | None
    es_superadmin: bool
    roles: list[dict]
    aprueba: bool = False  # tiene (o suple) un rol con pasos de aprobación: ve la bandeja

    @property
    def claves(self) -> set[str]:
        return {r["clave"] for r in self.roles}

    @property
    def es_admin(self) -> bool:
        return self.es_superadmin or "ADMIN" in self.claves

    @property
    def puede_suplentes(self) -> bool:
        # Regla de roles 3: el Gerente General define los suplentes
        return self.es_admin or "GG" in self.claves

    @property
    def ve_reportes(self) -> bool:
        # Reportes: administración, Gerencia General y Dirección (pendiente de confirmar en docs/pendientes.md)
        return self.es_admin or bool(self.claves & {"GG", "DIRECCION"})

    def to_public(self) -> dict:
        data = self.model_dump()
        data["permisos"] = {"admin": self.es_admin, "suplentes": self.puede_suplentes, "bandeja": self.aprueba,
                            "reportes": self.ve_reportes, "firma_clave": get_settings().firma_requiere_clave}
        return data


def load_user(conn: Connection, user_id: int) -> SessionUser | None:
    row = fetch_one(
        conn,
        """
        SELECT u.id, u.nombre, u.correo, u.avatar_url, u.agencia_id, a.nombre AS agencia,
               u.marca_id, m.nombre AS marca, u.es_superadmin
          FROM usuario u
          LEFT JOIN agencia a ON a.id = u.agencia_id
          LEFT JOIN marca m   ON m.id = u.marca_id
         WHERE u.id = %s AND u.activo
        """,
        (user_id,),
    )
    if not row:
        return None
    roles = fetch_all(
        conn,
        """
        SELECT r.clave, r.nombre, ur.agencia_id, a.nombre AS agencia
          FROM usuario_rol ur
          JOIN rol r ON r.id = ur.rol_id
          LEFT JOIN agencia a ON a.id = ur.agencia_id
         WHERE ur.usuario_id = %s
         ORDER BY r.id
        """,
        (user_id,),
    )
    return SessionUser(**row, roles=roles, aprueba=aprueba(conn, user_id))


def _issue_session(response: Response, user_id: int) -> None:
    s = get_settings()
    exp = datetime.now(UTC) + timedelta(hours=s.session_hours)
    token = jwt.encode({"sub": str(user_id), "exp": exp}, s.jwt_secret, algorithm=JWT_ALG)
    response.set_cookie(
        s.session_cookie,
        token,
        max_age=s.session_hours * 3600,
        httponly=True,
        secure=s.cookie_secure,
        samesite="lax",
        path="/",
    )


def current_user(request: Request, conn: Annotated[Connection, Depends(get_conn, scope="function")]) -> SessionUser:
    s = get_settings()
    token = request.cookies.get(s.session_cookie)
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Inicia sesión para continuar.")
    try:
        payload = jwt.decode(token, s.jwt_secret, algorithms=[JWT_ALG])
    except jwt.PyJWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "La sesión expiró.") from None
    user = load_user(conn, int(payload["sub"]))
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "El usuario no está activo.")
    return user


CurrentUser = Annotated[SessionUser, Depends(current_user)]


def require_admin(user: CurrentUser) -> SessionUser:
    if not user.es_admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Sólo el administrador puede hacer esto.")
    return user


def require_suplentes(user: CurrentUser) -> SessionUser:
    if not user.puede_suplentes:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Sólo Gerencia General o el administrador definen suplentes.")
    return user


AdminUser = Annotated[SessionUser, Depends(require_admin)]
SuplentesUser = Annotated[SessionUser, Depends(require_suplentes)]


def _login_redirect(error: str) -> RedirectResponse:
    return RedirectResponse(f"{get_settings().frontend_url}/login?error={error}", status_code=302)


def _touch_login(conn: Connection, user_id: int, sub: str | None = None, avatar: str | None = None) -> None:
    conn.execute(
        """
        UPDATE usuario
           SET ultimo_acceso = now(),
               google_sub = COALESCE(%s, google_sub),
               avatar_url = COALESCE(%s, avatar_url)
         WHERE id = %s
        """,
        (sub, avatar, user_id),
    )


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@router.get("/config")
def auth_config(conn: Annotated[Connection, Depends(get_conn, scope="function")]):
    s = get_settings()
    data: dict = {"google": s.google_enabled, "dev_login": s.dev_login_enabled, "acceso_local": s.soporte_enabled}
    if s.dev_login_enabled:
        data["dev_usuarios"] = fetch_all(
            conn,
            """
            SELECT u.correo, u.nombre,
                   COALESCE(string_agg(r.nombre, ', ' ORDER BY r.id), 'Sin rol') AS roles
              FROM usuario u
              LEFT JOIN usuario_rol ur ON ur.usuario_id = u.id
              LEFT JOIN rol r ON r.id = ur.rol_id
             WHERE u.activo
             GROUP BY u.id
             ORDER BY u.es_superadmin DESC, u.nombre
            """,
        )
    return data


@router.get("/google/login")
def google_login():
    s = get_settings()
    if not s.google_enabled:
        return _login_redirect("google_no_configurado")
    state = secrets.token_urlsafe(24)
    params = {
        "client_id": s.google_client_id,
        "redirect_uri": s.google_redirect_uri,
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "prompt": "select_account",
    }
    if s.google_hosted_domain:
        params["hd"] = s.google_hosted_domain
    resp = RedirectResponse(f"{GOOGLE_AUTH_URL}?{urlencode(params)}", status_code=302)
    resp.set_cookie(STATE_COOKIE, state, max_age=600, httponly=True, secure=s.cookie_secure, samesite="lax")
    return resp


@router.get("/google/callback")
def google_callback(
    request: Request,
    conn: Annotated[Connection, Depends(get_conn, scope="function")],
    code: str | None = None,
    state: str | None = None,
):
    s = get_settings()
    expected = request.cookies.get(STATE_COOKIE)
    if not code or not state or not expected or not secrets.compare_digest(state, expected):
        return _login_redirect("estado_invalido")

    try:
        with httpx.Client(timeout=10) as client:
            token = client.post(
                GOOGLE_TOKEN_URL,
                data={
                    "code": code,
                    "client_id": s.google_client_id,
                    "client_secret": s.google_client_secret,
                    "redirect_uri": s.google_redirect_uri,
                    "grant_type": "authorization_code",
                },
            )
            token.raise_for_status()
            info = client.get(
                GOOGLE_USERINFO_URL,
                headers={"Authorization": f"Bearer {token.json()['access_token']}"},
            )
            info.raise_for_status()
            profile = info.json()
    except httpx.HTTPError:
        return _login_redirect("google_error")

    email = (profile.get("email") or "").lower()
    if not profile.get("email_verified") or not email:
        return _login_redirect("correo_no_verificado")
    if s.google_hosted_domain and not email.endswith("@" + s.google_hosted_domain):
        return _login_redirect("dominio_no_permitido")

    row = fetch_one(conn, "SELECT id FROM usuario WHERE lower(correo) = %s AND activo", (email,))
    if not row:
        return _login_redirect("no_registrado")

    _touch_login(conn, row["id"], profile.get("sub"), profile.get("picture"))
    resp = RedirectResponse(s.frontend_url + "/", status_code=302)
    resp.delete_cookie(STATE_COOKIE)
    _issue_session(resp, row["id"])
    return resp


class DevLoginIn(BaseModel):
    correo: EmailStr


@router.post("/dev-login")
def dev_login(body: DevLoginIn, response: Response, conn: Annotated[Connection, Depends(get_conn, scope="function")]):
    if not get_settings().dev_login_enabled:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    row = fetch_one(conn, "SELECT id FROM usuario WHERE lower(correo) = %s AND activo", (body.correo.lower(),))
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ese correo no está registrado.")
    _touch_login(conn, row["id"])
    _issue_session(response, row["id"])
    user = load_user(conn, row["id"])
    assert user
    return user.to_public()


@router.get("/dev-login")
def dev_login_link(correo: str, conn: Annotated[Connection, Depends(get_conn, scope="function")], next: str = "/"):
    """Sólo desarrollo: abre sesión con un enlace (para pruebas y capturas automáticas)."""
    if not get_settings().dev_login_enabled:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    row = fetch_one(conn, "SELECT id FROM usuario WHERE lower(correo) = %s AND activo", (correo.lower(),))
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ese correo no está registrado.")
    destino = next if next.startswith("/") and not next.startswith("//") else "/"
    response = RedirectResponse(destino, status_code=303)
    _touch_login(conn, row["id"])
    _issue_session(response, row["id"])
    return response


class AccesoIn(BaseModel):
    usuario: str
    clave: str


# Hash señuelo (contraseña imposible) para igualar el tiempo cuando el usuario no existe
_DUMMY_HASH = hash_clave(secrets.token_urlsafe(16))


@router.post("/acceso")
def acceso_local(body: AccesoIn, response: Response, conn: Annotated[Connection, Depends(get_conn, scope="function")]):
    """Acceso alterno a Google con usuario y contraseña (también en producción)."""
    if not get_settings().soporte_enabled:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    row = fetch_one(
        conn,
        "SELECT id, clave_hash FROM usuario WHERE lower(usuario_acceso) = lower(%s) AND activo",
        (body.usuario.strip(),),
    )
    # Verifica siempre (incluso sin fila) para no filtrar qué usuarios existen por el tiempo de respuesta
    if not verifica_clave(body.clave, row["clave_hash"] if row else _DUMMY_HASH) or not row:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Usuario o contraseña incorrectos.")
    _touch_login(conn, row["id"])
    _issue_session(response, row["id"])
    user = load_user(conn, row["id"])
    assert user
    return user.to_public()


@router.get("/me")
def me(user: CurrentUser):
    return user.to_public()


@router.post("/logout", status_code=204)
def logout(response: Response):
    response.delete_cookie(get_settings().session_cookie, path="/")


# ---------------------------------------------------------------------------
# Arranque: asegura a los administradores iniciales
# ---------------------------------------------------------------------------
def bootstrap_admins(conn: Connection) -> None:
    emails = get_settings().admin_emails
    if not emails:
        return
    for email in emails:
        row = fetch_one(conn, "SELECT id FROM usuario WHERE lower(correo) = %s", (email,))
        if row:
            user_id = row["id"]
            conn.execute("UPDATE usuario SET es_superadmin = true, activo = true WHERE id = %s", (user_id,))
        else:
            nombre = email.split("@")[0].replace(".", " ").title()
            created = fetch_one(
                conn,
                "INSERT INTO usuario (nombre, correo, es_superadmin) VALUES (%s, %s, true) RETURNING id",
                (nombre, email),
            )
            assert created
            user_id = created["id"]
        conn.execute(
            """
            INSERT INTO usuario_rol (usuario_id, rol_id)
            SELECT %s, id FROM rol WHERE clave = 'ADMIN'
            ON CONFLICT DO NOTHING
            """,
            (user_id,),
        )
    conn.commit()


def bootstrap_soporte(conn: Connection) -> None:
    """Crea o actualiza la cuenta de acceso local (usuario/contraseña) desde .env.

    La contraseña se guarda con hash; el valor en claro sólo existe en la variable
    de entorno. Si SOPORTE_USUARIO o SOPORTE_CLAVE están vacíos, no hace nada.
    """
    s = get_settings()
    if not s.soporte_enabled:
        return
    clave_hash = hash_clave(s.soporte_clave)
    row = fetch_one(conn, "SELECT id FROM usuario WHERE lower(usuario_acceso) = lower(%s)", (s.soporte_usuario,))
    if row:
        conn.execute(
            "UPDATE usuario SET clave_hash = %s, nombre = %s, es_superadmin = true, activo = true WHERE id = %s",
            (clave_hash, s.soporte_nombre, row["id"]),
        )
        user_id = row["id"]
    else:
        created = fetch_one(
            conn,
            """
            INSERT INTO usuario (nombre, correo, usuario_acceso, clave_hash, es_superadmin)
            VALUES (%s, %s, %s, %s, true)
            RETURNING id
            """,
            (s.soporte_nombre, s.soporte_correo.lower(), s.soporte_usuario, clave_hash),
        )
        assert created
        user_id = created["id"]
    conn.execute(
        """
        INSERT INTO usuario_rol (usuario_id, rol_id)
        SELECT %s, id FROM rol WHERE clave = 'ADMIN'
        ON CONFLICT DO NOTHING
        """,
        (user_id,),
    )
    conn.commit()
