from enum import Enum

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import relationship

from config.database import Base


class TipoSolicitud(str, Enum):
    CAMBIO_EMPRESA = "cambio_empresa"
    CONSULTA = "consulta"


class EstadoSolicitud(str, Enum):
    PENDIENTE = "pendiente"
    APROBADA = "aprobada"      # cambio de empresa hecho
    RECHAZADA = "rechazada"
    RESPONDIDA = "respondida"  # consulta contestada


class SolicitudDB(Base):  # Lo que un cliente pide o pregunta sobre una pesada; lo resuelve el admin
    __tablename__ = "ticket_solicitudes"

    id = Column(Integer, primary_key=True, autoincrement=True)
    ticket_id = Column(Integer, ForeignKey("tickets.id"), nullable=False, index=True)
    usuario = Column(String(50), nullable=False)
    tipo = Column(String(20), nullable=False)
    supplier_id = Column(Integer, ForeignKey("suppliers.id"), nullable=True)  # la empresa pedida; None en una consulta
    mensaje = Column(String(500), nullable=True)
    creada_en = Column(DateTime, nullable=False)  # hora de Argentina
    estado = Column(String(10), nullable=False, default="pendiente", server_default="pendiente")
    respuesta = Column(String(500), nullable=True)
    resuelta_por = Column(String(50), nullable=True)
    resuelta_en = Column(DateTime, nullable=True)

    ticket = relationship("TicketDB")
