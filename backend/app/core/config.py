"""Configuración leída de variables de entorno (archivo .env en la raíz)."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "dev"  # dev | prod
    database_url: str = "postgresql://vistori:vistori@db:5432/vistori"
    migrations_dir: str = "/srv/db"
    archivos_dir: str = "/srv/archivos"  # adjuntos de las solicitudes (volumen)

    # Sesión
    jwt_secret: str = "cambia-este-secreto"
    session_cookie: str = "vistori_session"
    session_hours: int = 12
    cookie_secure: bool = False

    # Google OAuth
    google_client_id: str = ""
    google_client_secret: str = ""
    google_redirect_uri: str = "http://localhost:5173/api/auth/google/callback"
    google_hosted_domain: str = ""  # p. ej. autopasion.com.mx; vacío = cualquier dominio
    frontend_url: str = "http://localhost:5173"

    # Acceso de desarrollo sin Google (nunca en producción)
    dev_login: bool = False

    # Acceso local con usuario y contraseña (alterno a Google, también en producción).
    # Al arrancar se crea/actualiza una cuenta superusuario con estos datos. Deja
    # SOPORTE_USUARIO o SOPORTE_CLAVE vacíos para apagarlo. La contraseña se guarda
    # SIEMPRE con hash (scrypt + sal); el valor en claro sólo vive en .env.
    soporte_usuario: str = ""
    soporte_clave: str = ""
    soporte_correo: str = "soporte@vistori.local"
    soporte_nombre: str = "Soporte"

    # Correo de avisos (vacío = sin correo; los avisos quedan en la app)
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = ""
    smtp_tls: bool = True

    # Cada cuántos segundos corren recordatorios, escalamiento y envío de correo (0 = apagado)
    tareas_segundos: int = 60

    # API de QBI: clientes y vehículos (vacío = el cliente se escribe a mano)
    qbi_api_url: str = ""
    qbi_api_key: str = ""
    qbi_timeout: float = 20.0

    # Correos que al iniciar se aseguran como superusuarios con rol ADMIN
    bootstrap_admin_emails: str = ""

    @property
    def is_dev(self) -> bool:
        return self.app_env == "dev"

    @property
    def google_enabled(self) -> bool:
        return bool(self.google_client_id and self.google_client_secret)

    @property
    def qbi_enabled(self) -> bool:
        return bool(self.qbi_api_url and self.qbi_api_key)

    @property
    def dev_login_enabled(self) -> bool:
        return self.dev_login and self.is_dev

    @property
    def soporte_enabled(self) -> bool:
        return bool(self.soporte_usuario and self.soporte_clave)

    @property
    def firma_requiere_clave(self) -> bool:
        # SIMULACIÓN temporal de la firma: mientras no haya Google re-auth / TOTP, se confirma
        # cada aprobación con la contraseña de soporte. Si no hay contraseña, no se exige (falla abierto).
        return bool(self.soporte_clave)

    @property
    def admin_emails(self) -> list[str]:
        return [e.strip().lower() for e in self.bootstrap_admin_emails.split(",") if e.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
