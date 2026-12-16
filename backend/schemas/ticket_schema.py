from datetime import date, datetime, time
from typing import Optional
from pydantic import BaseModel, Field, ConfigDict, model_validator

from models.ticket_model import EstadoTicket, Ticket
from schemas.factura_schema import MetodoPago
from utils.hora_local import hoy, hora_actual

"""
Field(gt=0): el número tiene que ser mayor que 0.

Field(min_length=1): el texto no puede ser vacío.

max_length: usé los mismos largos que tus columnas de MySQL (String(200), String(11), String(50)). 
Así, un texto demasiado largo se rechaza en la API con un error claro, y no explota después en la base.

= None o default=...: el campo es opcional, igual que en tu entidad.

Optional[...] indica que el valor puede ser None. """

MAX_INT = 2_147_483_647  # tope de una columna INT de MySQL

class TicketBase(BaseModel): 
    """Campos comunes a lo que entra y a lo que sale."""
    model_config = ConfigDict(str_strip_whitespace=True)

    chofer: str = Field(min_length=1, max_length=200)
    patente: Optional[str] = Field(default=None, max_length=11)
    peso_tara: int = Field(gt=0, le=MAX_INT)
    peso_bruto: Optional[int] = Field(default=None, gt=0, le=MAX_INT)
    supplier_id: int = Field(gt=0)
    product_id: Optional[int] = Field(default=None, gt=0)
    transporte: str = Field(default="Equipo", max_length=50)
    numero_ticket: Optional[int] = Field(default=None, gt=0, le=MAX_INT)

class TicketCreate(TicketBase):
    """Lo que el cliente envía para registrar una pesada."""
    model_config = ConfigDict(
        extra="forbid", #Si alguien manda "id": 99 o "peso_neto": 5 en el JSON, on extra="forbid", la API responde un error 422 que dice cuál es el campo sobrante.
        json_schema_extra={
            "example": {
                "chofer": "Ivan Derio",
                "patente": "HKN279",
                "peso_tara": 15160,
                "peso_bruto": 48260,
                "supplier_id": 1,
            }
        },
    )

    # El panel manda fecha y hora locales; estas (de Argentina, no del servidor) son el respaldo
    fecha: date = Field(default_factory=hoy)
    hora: time = Field(default_factory=hora_actual)

class TicketClose (BaseModel):
    """Lo que el cliente envía para cerrar un ticket abierto (segunda pesada)."""
    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra = {"example": {"peso_bruto": 48260}}
    )

    peso_bruto: int = Field(gt=0, le=MAX_INT)

class TicketResponse(TicketBase):
    """Lo que la API devuelve."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    fecha: date
    hora: Optional[time] = None
    estado: EstadoTicket
    peso_neto: Optional[int] = None
    facturado: bool = False
    factura_id: Optional[int] = None
    motivo_anulacion: Optional[str] = None
    anulado_por: Optional[str] = None
    anulado_en: Optional[datetime] = None
    pagado: bool = False
    metodo_pago: Optional[str] = None
    monto_pagado: Optional[float] = None
    precio: Optional[float] = None

class TicketPrecio(BaseModel):
    """Precio a mano de una pesada; null vuelve a la tarifa predeterminada."""
    model_config = ConfigDict(extra="forbid", json_schema_extra={"example": {"precio": 20000}})

    precio: Optional[float] = Field(gt=0, le=9_999_999_999.99)  # entra en Numeric(12, 2)

class TicketPago(BaseModel):
    """Pagar por separado una pesada que no se factura (o volverla a pendiente)."""
    model_config = ConfigDict(extra="forbid",
                              json_schema_extra={"example": {"pagado": True, "metodo_pago": "Efectivo", "monto": 150000}})

    pagado: bool
    metodo_pago: Optional[MetodoPago] = None
    monto: Optional[float] = Field(default=None, gt=0, le=9_999_999_999.99)  # entra en Numeric(12, 2)

    @model_validator(mode="after")
    def validar(self):
        if self.pagado and (self.metodo_pago is None or self.monto is None):
            raise ValueError("Si la pesada está pagada, el método y el monto son obligatorios")
        if not self.pagado:
            self.metodo_pago = None
            self.monto = None
        elif self.monto is not None:
            self.monto = round(self.monto, 2)
        return self

class TicketAnular(BaseModel):
    """Lo que el administrador envía para anular un ticket cargado por error."""
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True,
                              json_schema_extra={"example": {"motivo": "Pesada duplicada"}})

    motivo: str = Field(min_length=3, max_length=200)

class TicketUpdate(BaseModel):
    """Lo que el administrador envía para editar un ticket (abierto o cerrado).
    Reemplaza todos los campos editables: los que no se mandan quedan en su valor por defecto."""
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
        json_schema_extra={
            "example": {
                "chofer": "Ivan Derio",
                "patente": "HKN279",
                "peso_tara": 15160,
                "peso_bruto": 48260,
                "supplier_id": 1,
                "product_id": None,
                "fecha": "2026-11-15",
                "hora": "08:30:00",
            }
        },
    )

    chofer: str = Field(min_length=1, max_length=200)
    patente: Optional[str] = Field(default=None, max_length=11)
    peso_tara: int = Field(gt=0, le=MAX_INT)
    peso_bruto: Optional[int] = Field(default=None, gt=0, le=MAX_INT)  # None: el ticket sigue (o queda) abierto
    supplier_id: int = Field(gt=0)
    product_id: Optional[int] = Field(default=None, gt=0)
    fecha: Optional[date] = None  # None: se conserva la fecha que tenía el ticket
    hora: Optional[time] = None  # None: se conserva la hora que tenía el ticket
    numero_ticket: Optional[int] = Field(default=None, gt=0, le=MAX_INT)  # numeración propia de la báscula


class TicketResumen(BaseModel):
    cantidad: int
    cerrados: int
    abiertos: int
    neto_cerrado: int


class TicketCambioResponse(BaseModel):
    """Un campo que cambió al editar un ticket: quién, cuándo y de qué valor a cuál."""
    model_config = ConfigDict(from_attributes=True)

    fecha_hora: datetime
    usuario: str
    campo: str
    antes: Optional[str] = None
    despues: Optional[str] = None
