from sqlalchemy.orm import Session

from models.tarifa_model import TarifaDB

CAMPOS = ("normal", "mas_de_55", "mas_de_60", "hacienda")


class TarifaRepository:
    def __init__(self, session: Session):
        self.session = session

    def obtener(self) -> dict:
        tarifa = self.session.get(TarifaDB, 1)  # la crea la migración 0008
        return {c: getattr(tarifa, c) for c in CAMPOS}

    def guardar(self, precios: dict) -> dict:
        tarifa = self.session.get(TarifaDB, 1)
        for campo in CAMPOS:
            setattr(tarifa, campo, precios[campo])
        self.session.commit()
        return self.obtener()
