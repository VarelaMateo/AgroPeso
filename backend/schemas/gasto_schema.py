import re
from datetime import date
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from schemas.dinero import Monto, Pesos
from schemas.factura_schema import MetodoPago

PERIODO = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def _validar_pago(modelo):
    """Pagado exige con qué se pagó; pendiente no lo guarda."""
    if modelo.pagado and modelo.metodo_pago is None:
        raise ValueError("Si el gasto está pagado, el método de pago es obligatorio")
    if not modelo.pagado:
        modelo.metodo_pago = None
    return modelo


def _vacio_es_none(valor):
    return None if isinstance(valor, str) and not valor.strip() else valor


class GastoCreate(BaseModel):
    """Un gasto: fecha, categoría y monto son obligatorios; el resto es opcional.
    Se usa también para editarlo (PUT reemplaza todos los campos)."""
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
        json_schema_extra={"example": {
            "fecha": "2026-12-05", "categoria": "Luz", "monto": 185000.50, "descripcion": "EPE báscula",
            "periodo": "2026-11", "numero_factura": "0003-00012345", "vencimiento": "2026-12-20",
            "pagado": False, "metodo_pago": None,
        }},
    )

    fecha: date
    categoria: str = Field(min_length=1, max_length=50)
    monto: Monto
    descripcion: Optional[str] = Field(None, max_length=200)
    periodo: Optional[str] = Field(None, description="Mes que paga, si es una factura mensual: YYYY-MM")
    numero_factura: Optional[str] = Field(None, max_length=50)
    vencimiento: Optional[date] = None
    pagado: bool = False
    metodo_pago: Optional[MetodoPago] = None

    @field_validator("descripcion", "periodo", "numero_factura", "metodo_pago", "vencimiento", mode="before")
    @classmethod
    def vacio_es_none(cls, valor):
        return _vacio_es_none(valor)

    @field_validator("periodo")
    @classmethod
    def validar_periodo(cls, valor):
        if valor is not None and not PERIODO.match(valor):
            raise ValueError("El período tiene que ser un mes con formato YYYY-MM (ej. 2026-11)")
        return valor

    @model_validator(mode="after")
    def validar(self):
        return _validar_pago(self)


class GastoPagoUpdate(BaseModel):
    """Marcar un gasto como pagado (con qué se pagó) o volverlo a pendiente."""
    model_config = ConfigDict(extra="forbid", json_schema_extra={"example": {"pagado": True, "metodo_pago": "Efectivo"}})

    pagado: bool
    metodo_pago: Optional[MetodoPago] = None

    @model_validator(mode="after")
    def validar(self):
        return _validar_pago(self)


class GastoResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    fecha: date
    categoria: str
    monto: Pesos
    descripcion: Optional[str] = None
    periodo: Optional[str] = None
    numero_factura: Optional[str] = None
    vencimiento: Optional[date] = None
    pagado: bool
    metodo_pago: Optional[str] = None
