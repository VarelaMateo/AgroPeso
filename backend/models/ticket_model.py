from dataclasses import dataclass
from datetime import date, datetime, time
from enum import Enum
from typing import Optional

from sqlalchemy import Boolean, Column, DateTime, Index, Integer, Numeric, String, Date, Time, ForeignKey, func
from sqlalchemy.orm import relationship

from config.database import Base

class EstadoTicket(str, Enum):
    ABIERTO = "abierto"
    CERRADO = "cerrado"
    ANULADO = "anulado"  # cargado por error: no suma ni se factura, pero no se borra

@dataclass
class Ticket:  # Entidad pura
    fecha: date
    chofer: str
    patente: Optional[str]
    peso_tara: int
    peso_bruto: Optional[int]
    supplier_id: int
    product_id: Optional[int] = None
    transporte: str = "Equipo"
    numero_ticket: Optional[int] = None
    estado: EstadoTicket = EstadoTicket.ABIERTO
    id: Optional[int] = None
    facturado: bool = False  # todo ticket nace sin facturar
    factura_id: Optional[int] = None  # la factura que lo incluye
    numero_factura: Optional[str] = None  # solo lectura: el número de esa factura, para mostrarlo
    hora: Optional[time] = None  # hora de entrada; None en tickets anteriores a la columna
    motivo_anulacion: Optional[str] = None
    anulado_por: Optional[str] = None
    anulado_en: Optional[datetime] = None
    # Pago por separado: solo para pesadas que no entran en una factura
    pagado: bool = False
    metodo_pago: Optional[str] = None
    monto_pagado: Optional[float] = None
    precio: Optional[float] = None  # puesto a mano; None: usa la tarifa predeterminada

    @property
    def peso_neto(self) -> Optional[int]:
        if self.peso_bruto is None:
            return None
        return self.peso_bruto - self.peso_tara


class TicketDB(Base):  # Tabla de MySQL
    __tablename__ = "tickets"

    id = Column(Integer, primary_key=True, autoincrement=True)
    fecha = Column(Date, server_default=func.curdate(), nullable=False)
    hora = Column(Time, nullable=True)  # nullable: los tickets viejos no tienen hora

    chofer = Column(String(200), nullable=False)
    transporte = Column(String(50), default="Equipo")
    patente = Column(String(11), nullable=True)

    supplier_id = Column(Integer, ForeignKey("suppliers.id"), nullable=False)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=True)

    peso_tara = Column(Integer, nullable=False)
    peso_bruto = Column(Integer, nullable=True)
    peso_neto = Column(Integer, nullable=True)
    estado = Column(String(10), nullable=False, default="abierto", server_default="abierto")
    numero_ticket = Column(Integer, nullable=True, unique=True)
    facturado = Column(Boolean, nullable=False, default=False, server_default="0")
    factura_id = Column(Integer, ForeignKey("facturas.id"), nullable=True)
    motivo_anulacion = Column(String(200), nullable=True)
    anulado_por = Column(String(50), nullable=True)
    anulado_en = Column(DateTime, nullable=True)
    pagado = Column(Boolean, nullable=False, default=False, server_default="0")
    metodo_pago = Column(String(50), nullable=True)
    monto_pagado = Column(Numeric(12, 2, asdecimal=False), nullable=True)  # asdecimal=False: llega como float
    precio = Column(Numeric(12, 2, asdecimal=False), nullable=True)  # a mano; None: tarifa predeterminada

    supplier = relationship("Supplier", back_populates="tickets")
    product = relationship("Product", back_populates="tickets")
    factura = relationship("FacturaDB", lazy="joined")  # trae el número de factura en la misma consulta

    # Migración 0009: los listados ordenan por fecha, hora e id y filtran por rango de fechas
    __table_args__ = (Index("ix_tickets_fecha_hora_id", "fecha", "hora", "id"),)


class TicketCambioDB(Base):  # Un campo modificado al editar un ticket: no se edita ni se borra
    __tablename__ = "ticket_cambios"

    id = Column(Integer, primary_key=True, autoincrement=True)
    ticket_id = Column(Integer, ForeignKey("tickets.id"), nullable=False, index=True)
    fecha_hora = Column(DateTime, nullable=False)  # hora de Argentina, como la de los tickets
    usuario = Column(String(50), nullable=False)
    campo = Column(String(30), nullable=False)
    antes = Column(String(200), nullable=True)
    despues = Column(String(200), nullable=True)
