from typing import Annotated, Optional
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator, model_validator
from models.user_model import Rol

# Empresas de un cliente: al menos una, ids positivos y sin repetidos
Empresas = Annotated[
    list[Annotated[int, Field(gt=0)]],
    Field(min_length=1, max_length=200),
    AfterValidator(lambda ids: sorted(set(ids))),
]

class UserCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    username: str = Field(min_length=3, max_length=50)
    password: str = Field(min_length=6, max_length=128)
    rol: Rol
    supplier_ids: Optional[Empresas] = None

    @model_validator(mode="after")
    def validar_rol_y_proveedor(self):
        if self.rol == Rol.CLIENTE and self.supplier_ids is None:
            raise ValueError("Un usuario con el rol 'cliente' debe tener supplier_ids")
        if self.rol in (Rol.ADMIN, Rol.EMPLEADO) and self.supplier_ids is not None:
            raise ValueError(f"Un usuario con rol '{self.rol.value}' no puede tener supplier_ids")
        return self


class EmpleadoCreate(BaseModel):
    """Lo que el admin envía para dar de alta un empleado. El rol lo fija el servidor."""
    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra={"example": {"username": "juan", "password": "clave123"}},
    )

    username: str = Field(min_length=3, max_length=50)
    # La contraseña no se recorta: un espacio al final es parte de la clave
    password: str = Field(min_length=8)

    @field_validator("username")
    @classmethod
    def limpiar_username(cls, v: str) -> str:
        v = v.strip()
        if len(v) < 3:
            raise ValueError("El usuario debe tener al menos 3 caracteres")
        return v

    @field_validator("password")
    @classmethod
    def limite_de_bcrypt(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and len(v.encode("utf-8")) > 72:
            raise ValueError("La contraseña puede tener hasta 72 bytes (límite de bcrypt)")
        return v

    @model_validator(mode="after")
    def clave_distinta_del_usuario(self):
        if self.password is not None and self.password.strip().lower() == self.username.lower():
            raise ValueError("La contraseña no puede ser igual al usuario")
        return self


class ClienteCreate(EmpleadoCreate):
    """Lo que el admin envía para dar de alta un cliente: lo mismo que un empleado, más sus empresas."""
    model_config = ConfigDict(
        json_schema_extra={"example": {"username": "berg", "password": "clave123", "supplier_ids": [1, 2]}},
    )

    supplier_ids: Empresas


class ClienteUpdate(ClienteCreate):
    """Modificación de un cliente: si no viene la contraseña, conserva la que tiene."""
    model_config = ConfigDict(json_schema_extra={"example": {"username": "berg", "supplier_ids": [1, 2, 3]}})

    password: Optional[str] = Field(default=None, min_length=8)


class CambioPassword(BaseModel):
    """Lo que un usuario logueado envía para cambiar su propia contraseña."""
    model_config = ConfigDict(extra="forbid")

    actual: str = Field(min_length=1, max_length=128)
    nueva: str = Field(min_length=8)

    @field_validator("nueva")
    @classmethod
    def limite_de_bcrypt(cls, v: str) -> str:
        if len(v.encode("utf-8")) > 72:
            raise ValueError("La contraseña puede tener hasta 72 bytes (límite de bcrypt)")
        return v


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    rol: Rol
    supplier_ids: list[int] = []
    activo: bool = True
