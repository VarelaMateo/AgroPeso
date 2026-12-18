import re
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

class SupplierCreate (BaseModel):
    #"Lo que el cliente envia para crear un proveedor"
    model_config = ConfigDict(
        str_strip_whitespace = True,
        extra = "forbid",
        json_schema_extra = {"example": {"name": "berg"}},
    )

    name: str = Field(min_length = 1, max_length = 200)

class SupplierContacto(BaseModel):
    """Datos de contacto del proveedor (opcionales). Vacío o null borra el dato."""
    model_config = ConfigDict(
        str_strip_whitespace = True,
        extra = "forbid",
        json_schema_extra = {"example": {"cuit": "20-12345678-9", "telefono": "+54 9 341 555-1234"}},
    )

    cuit: Optional[str] = None
    telefono: Optional[str] = None

    @field_validator("cuit")
    @classmethod
    def validar_cuit(cls, v: Optional[str]) -> Optional[str]:
        """Acepta con o sin guiones/espacios y se guarda solo con los 11 números."""
        if v is None or v == "":
            return None
        if not re.fullmatch(r"[\d\s-]+", v):
            raise ValueError("El CUIT solo puede tener números y guiones")
        digitos = re.sub(r"\D", "", v)
        if len(digitos) != 11:
            raise ValueError("El CUIT tiene que tener 11 números")
        return digitos

    @field_validator("telefono")
    @classmethod
    def validar_telefono(cls, v: Optional[str]) -> Optional[str]:
        if v is None or v == "":
            return None
        if len(v) > 20:
            raise ValueError("El teléfono puede tener hasta 20 caracteres")
        if not re.fullmatch(r"[\d\s+()-]+", v) or not re.search(r"\d", v):
            raise ValueError("El teléfono solo puede tener números, espacios, +, - y paréntesis")
        return v


class SupplierResponse(BaseModel):
    #"Lo que la API devuelve"
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    cuit: Optional[str] = None
    telefono: Optional[str] = None
