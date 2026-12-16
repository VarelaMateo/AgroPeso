from typing import Optional

from sqlalchemy import Column, Integer, Numeric

from config.database import Base

PRODUCTO_HACIENDA = "Hacienda"  # se reconoce por el nombre exacto del producto


class TarifaDB(Base):  # Una sola fila (id 1): los precios predeterminados de cada pesada
    __tablename__ = "tarifas"

    id = Column(Integer, primary_key=True)
    normal = Column(Numeric(12, 2, asdecimal=False), nullable=False)
    mas_de_55 = Column(Numeric(12, 2, asdecimal=False), nullable=False)  # bruto > 55.000 kg
    mas_de_60 = Column(Numeric(12, 2, asdecimal=False), nullable=False)  # bruto > 60.000 kg
    hacienda = Column(Numeric(12, 2, asdecimal=False), nullable=False)


def precio_predeterminado(tarifa: dict, peso_bruto: Optional[int], producto: Optional[str]) -> float:
    """Misma regla que precioPredeterminado() en frontend/js/facturas.js."""
    if producto == PRODUCTO_HACIENDA:
        return tarifa["hacienda"]
    bruto = peso_bruto or 0
    if bruto > 60000:
        return tarifa["mas_de_60"]
    if bruto > 55000:
        return tarifa["mas_de_55"]
    return tarifa["normal"]
