from dataclasses import dataclass, field
from enum import Enum
from typing import Optional

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import relationship

from config.database import Base

class Rol(str, Enum):
    ADMIN = "admin"
    CLIENTE = "cliente"
    EMPLEADO = "empleado"  # entra a la pantalla del admin, pero solo carga y cierra tickets

@dataclass
class User:
    #Entidad pura de dominio
    username: str
    password_hash: str
    rol: Rol
    supplier_ids: list[int] = field(default_factory=list)  # empresas que ve un cliente; vacía en admin y empleado
    id: Optional[int] = None
    activo: bool = True  # baja lógica: False no puede entrar


class UserDB(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key= True, autoincrement=True)
    username = Column(String(50), unique= True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    rol = Column(String(10), nullable= False)
    activo = Column(Boolean, nullable=False, default=True, server_default="1")

    empresas = relationship("UserSupplierDB", cascade="all, delete-orphan", lazy="selectin",
                            order_by="UserSupplierDB.supplier_id")


class UserSupplierDB(Base):
    """Una empresa (proveedor) que un cliente puede ver."""
    __tablename__ = "user_suppliers"

    user_id = Column(Integer, ForeignKey("users.id"), primary_key=True)
    supplier_id = Column(Integer, ForeignKey("suppliers.id"), primary_key=True)

@dataclass
class UsuarioActual:
    username: str
    rol: Rol
    supplier_ids: list[int] = field(default_factory=list)

class IntentoLoginDB(Base):
    """Un intento fallido de login o de cambio de contraseña, por IP + usuario."""
    __tablename__ = "intentos_login"

    id = Column(Integer, primary_key=True, autoincrement=True)
    clave = Column(String(120), nullable=False, index=True)
    momento = Column(DateTime, nullable=False)
