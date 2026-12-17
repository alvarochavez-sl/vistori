from pydantic import BaseModel, EmailStr, Field


class UsuarioIn(BaseModel):
    nombre: str = Field(min_length=3, max_length=120)
    correo: EmailStr
    agencia_id: int | None = None
    marca_id: int | None = None
    es_superadmin: bool = False


class UsuarioPatch(BaseModel):
    nombre: str | None = Field(default=None, min_length=3, max_length=120)
    agencia_id: int | None = None
    marca_id: int | None = None
    activo: bool | None = None
    es_superadmin: bool | None = None


class RolAsignado(BaseModel):
    rol_id: int
    agencia_id: int | None = None  # None = todas las agencias


class RolesIn(BaseModel):
    roles: list[RolAsignado]
