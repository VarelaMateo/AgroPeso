from datetime import date

from sqlalchemy import extract, select, union
from sqlalchemy.orm import Session

from models.factura_model import FacturaDB
from models.gasto_model import GastoDB
from models.products import Product
from models.suppliers import Supplier
from repository.tarifa_repository import TarifaRepository
from models.ticket_model import EstadoTicket, TicketDB


def _del_anio(columna, anio: int):
    # Rango de fechas y no extract(year): así la base puede usar el índice de la columna
    return columna.between(date(anio, 1, 1), date(anio, 12, 31))


class EstadisticasRepository:
    """Solo lee: trae las filas del año y el servicio hace las cuentas."""

    def __init__(self, session: Session):
        self.session = session

    def pesadas(self, anio: int) -> list[dict]:
        """Las no anuladas del año: las cerradas suman camiones y kilos; las abiertas, solo plata (se cobran igual)."""
        filas = self.session.execute(
            select(TicketDB.fecha, TicketDB.hora, TicketDB.estado, TicketDB.peso_neto, TicketDB.peso_bruto, TicketDB.facturado,
                   TicketDB.pagado, TicketDB.monto_pagado, TicketDB.precio,
                   Supplier.name.label("proveedor"), Product.name.label("producto"))
            .join(Supplier, TicketDB.supplier_id == Supplier.id)
            .outerjoin(Product, TicketDB.product_id == Product.id)
            .where(TicketDB.estado != EstadoTicket.ANULADO.value, _del_anio(TicketDB.fecha, anio))
        ).mappings()
        return [dict(f) for f in filas]

    def facturas(self, anio: int) -> list[dict]:
        filas = self.session.execute(
            select(FacturaDB.fecha_factura, FacturaDB.total, FacturaDB.pagado)
            .where(FacturaDB.anulada.is_(False), _del_anio(FacturaDB.fecha_factura, anio))
        ).mappings()
        return [dict(f) for f in filas]

    def gastos(self, anio: int) -> list[dict]:
        """Los gastos del año por su fecha, pagados y pendientes."""
        filas = self.session.execute(
            select(GastoDB.fecha, GastoDB.categoria, GastoDB.monto, GastoDB.pagado).where(_del_anio(GastoDB.fecha, anio))
        ).mappings()
        return [dict(f) for f in filas]

    def tarifas(self) -> dict:
        return TarifaRepository(self.session).obtener()

    def anios_con_datos(self) -> list[int]:
        anios = union(
            select(extract("year", TicketDB.fecha)).where(TicketDB.estado != EstadoTicket.ANULADO.value),
            select(extract("year", FacturaDB.fecha_factura)).where(FacturaDB.anulada.is_(False)),
            select(extract("year", GastoDB.fecha)),
        )
        return sorted((int(a) for a in self.session.scalars(anios) if a is not None), reverse=True)
