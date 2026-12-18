from sqlalchemy import Boolean, Column, Date, Integer, Numeric, String

from config.database import Base


class GastoDB(Base):  # Gastos de la báscula (luz, sueldos, combustible...): se restan de la facturación
    __tablename__ = "gastos"

    id = Column(Integer, primary_key=True, autoincrement=True)
    fecha = Column(Date, nullable=False, index=True)
    categoria = Column(String(50), nullable=False)
    monto = Column(Numeric(12, 2, asdecimal=False), nullable=False)
    descripcion = Column(String(200), nullable=True)
    periodo = Column(String(7), nullable=True)  # "YYYY-MM": el mes que paga una factura mensual (luz, internet)
    numero_factura = Column(String(50), nullable=True)
    vencimiento = Column(Date, nullable=True)
    pagado = Column(Boolean, nullable=False, default=False, server_default="0")
    metodo_pago = Column(String(50), nullable=True)
