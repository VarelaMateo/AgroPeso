from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from models.gasto_model import GastoDB

CAMPOS = ("fecha", "categoria", "monto", "descripcion", "periodo", "numero_factura", "vencimiento",
          "pagado", "metodo_pago")


class GastoRepository:
    def __init__(self, session: Session):
        self.session = session

    def listar(self) -> list[GastoDB]:
        """Del más nuevo al más viejo."""
        return list(self.session.scalars(select(GastoDB).order_by(GastoDB.fecha.desc(), GastoDB.id.desc())))

    def obtener(self, gasto_id: int) -> Optional[GastoDB]:
        return self.session.get(GastoDB, gasto_id)

    def crear(self, datos: dict) -> GastoDB:
        gasto = GastoDB(**{c: datos[c] for c in CAMPOS})
        self.session.add(gasto)
        self.session.commit()
        self.session.refresh(gasto)
        return gasto

    def actualizar(self, gasto_id: int, datos: dict) -> Optional[GastoDB]:
        gasto = self.obtener(gasto_id)
        if gasto is None:
            return None
        for campo in CAMPOS:
            if campo in datos:
                setattr(gasto, campo, datos[campo])
        self.session.commit()
        self.session.refresh(gasto)
        return gasto

    def borrar(self, gasto_id: int) -> bool:
        gasto = self.obtener(gasto_id)
        if gasto is None:
            return False
        self.session.delete(gasto)
        self.session.commit()
        return True
