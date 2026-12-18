from dataclasses import dataclass
from typing import Optional

from sqlalchemy import Column, Integer, String, Date, func
from sqlalchemy.orm import relationship

from config.database import Base


@dataclass
class SupplierEntity:
    name: str
    id: Optional[int] = None
    cuit: Optional[str] = None      # 11 números, sin guiones
    telefono: Optional[str] = None  # columna phone

class Supplier(Base):
    __tablename__ = "suppliers"

    id = Column(Integer, primary_key=True, autoincrement=True)
    name = Column(String(200), nullable=False, unique=True)
    cuit = Column(String(11), nullable=True, unique=True)
    phone = Column(String(20), nullable=True)
    fecha_alta = Column(Date, server_default=func.curdate(), nullable=False)

    tickets = relationship("TicketDB", back_populates="supplier")