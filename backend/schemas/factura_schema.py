from datetime import date, datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

from schemas.dinero import Monto, Pesos

MetodoPago = Literal["Efectivo", "Transferencia", "Cheque", "E-Cheq", "Cuenta Corriente"]


def _validar_pago(modelo):
    """Pagada exige método de pago; pendiente no lo guarda."""
    if modelo.pagado and modelo.metodo_pago is None:
        raise ValueError("Si la factura está pagada, el método de pago es obligatorio")
    if not modelo.pagado:
        modelo.metodo_pago = None
    return modelo


MAX_PESADAS_POR_FACTURA = 1000


class FacturaCreate(BaseModel):
    """Lo que el administrador envía para registrar una factura con las pesadas que eligió.
    El período (fecha_desde / fecha_hasta) lo calcula el servidor: de la primera a la última pesada."""
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
        json_schema_extra={"example": {
            "supplier_id": 1, "numero_factura": "0001-00000142", "fecha_factura": "2026-11-20",
            "ticket_ids": [101, 102, 115], "total": 1250000.50,
            "pagado": True, "metodo_pago": "Transferencia",
        }},
    )

    supplier_id: int = Field(gt=0)
    numero_factura: str = Field(min_length=1, max_length=50)
    fecha_factura: date
    # Las pesadas tildadas, con las que se calculó el total: si alguna ya no se puede facturar, se rechaza
    ticket_ids: list[int] = Field(min_length=1, max_length=MAX_PESADAS_POR_FACTURA)
    total: Monto
    pagado: bool = False
    metodo_pago: Optional[MetodoPago] = None

    @model_validator(mode="after")
    def validar(self):
        if len(set(self.ticket_ids)) != len(self.ticket_ids):
            raise ValueError("Hay pesadas repetidas en ticket_ids")
        return _validar_pago(self)


class FacturaPagoUpdate(BaseModel):
    """Registrar el cobro de una factura (o volverla a pendiente)."""
    model_config = ConfigDict(extra="forbid", json_schema_extra={"example": {"pagado": True, "metodo_pago": "Efectivo"}})

    pagado: bool
    metodo_pago: Optional[MetodoPago] = None

    @model_validator(mode="after")
    def validar(self):
        return _validar_pago(self)


class FacturaResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    numero_factura: str
    supplier_id: int
    fecha_factura: date
    fecha_desde: date
    fecha_hasta: date
    total: Pesos
    pagado: bool
    metodo_pago: Optional[str] = None
    cantidad_tickets: int
    anulada: bool = False
    motivo_anulacion: Optional[str] = None
    anulado_por: Optional[str] = None
    anulado_en: Optional[datetime] = None


class EstadoDeCuenta(BaseModel):
    """Las facturas vigentes del cliente y cuánto debe y cuánto pagó (sin las anuladas)."""
    facturas: list[FacturaResponse]
    total_pagado: Pesos
    total_adeudado: Pesos


class FacturaAnular(BaseModel):
    """Lo que el administrador envía para anular una factura."""
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True,
                              json_schema_extra={"example": {"motivo": "Total mal cargado"}})

    motivo: str = Field(min_length=3, max_length=200)
