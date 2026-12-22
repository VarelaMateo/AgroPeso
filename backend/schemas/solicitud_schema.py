from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

from models.solicitud_model import EstadoSolicitud, TipoSolicitud
from schemas.ticket_schema import TicketResponse


class SolicitudCreate(BaseModel):
    """Lo que el cliente manda sobre una de sus pesadas."""
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, json_schema_extra={
        "example": {"ticket_id": 1, "tipo": "cambio_empresa", "supplier_id": 2, "mensaje": "Era de la otra empresa"}})

    ticket_id: int = Field(gt=0)
    tipo: TipoSolicitud
    supplier_id: Optional[int] = Field(default=None, gt=0)
    mensaje: Optional[str] = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def validar(self):
        if self.tipo == TipoSolicitud.CAMBIO_EMPRESA and self.supplier_id is None:
            raise ValueError("Falta elegir la empresa")
        if self.tipo == TipoSolicitud.CONSULTA:
            if not self.mensaje:
                raise ValueError("La consulta no puede estar vacía")
            if self.supplier_id is not None:
                raise ValueError("Una consulta no lleva empresa")
        self.mensaje = self.mensaje or None
        return self


class SolicitudResolver(BaseModel):
    """Lo que el admin decide: aprobar o rechazar un cambio de empresa, o responder una consulta."""
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True,
                              json_schema_extra={"example": {"estado": "respondida", "respuesta": "Está bien así"}})

    estado: Literal["aprobada", "rechazada", "respondida"]
    respuesta: Optional[str] = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def validar(self):
        self.respuesta = self.respuesta or None
        if self.estado == "respondida" and self.respuesta is None:
            raise ValueError("La respuesta no puede estar vacía")
        return self


class SolicitudResponse(BaseModel):
    """Lo que ve el cliente: sin el usuario interno del admin que la resolvió."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    ticket_id: int
    tipo: TipoSolicitud
    supplier_id: Optional[int] = None
    mensaje: Optional[str] = None
    creada_en: datetime
    estado: EstadoSolicitud
    respuesta: Optional[str] = None
    resuelta_en: Optional[datetime] = None


class SolicitudAdminResponse(SolicitudResponse):
    usuario: str
    ticket: TicketResponse  # la pesada puede no estar en la tabla del panel
