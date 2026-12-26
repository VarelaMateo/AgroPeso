from datetime import date
from typing import Optional
from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from models.suppliers import Supplier
from models.ticket_model import EstadoTicket, Ticket, TicketCambioDB, TicketDB
from utils.exceptions import TicketDuplicadoError

class TicketRepository:
    def __init__(self, session: Session):
        self.session = session

    def create_ticket(self, ticket:Ticket) -> Ticket:
        ticket_db = self._to_db(ticket) #Convertis el ticket al objeto de la base de datos
        self.session.add(ticket_db)
        try:
            self.session.commit()
        except IntegrityError:
            # Proveedor y producto ya los validó el servicio: lo único que puede chocar es numero_ticket
            self.session.rollback()
            raise TicketDuplicadoError(f"Ya existe un ticket con el número {ticket.numero_ticket}")
        self.session.refresh(ticket_db)
        return self._to_entity(ticket_db) #Devolves el ticket de forma entidad Pura

    def get_ticket_by_id(self, ticket_id: int) -> Optional[Ticket]:
        ticket_db = self.session.get(TicketDB, ticket_id)
        if ticket_db is None:
            return None
        return self._to_entity(ticket_db)

    # Todos los filtros son opcionales y se combinan con AND (None o "" no filtra)
    def _filtrar(self, consulta, estado: Optional[EstadoTicket] = None,
                 supplier_id: Optional[list[int]] = None, product_id=None,
                 facturado: Optional[bool] = None, desde: Optional[date] = None, hasta: Optional[date] = None,
                 buscar: Optional[str] = None, numero: Optional[int] = None,
                 supplier_ids: Optional[list[int]] = None):
        # supplier_ids: las empresas permitidas al cliente. Se suma (AND) a las que haya elegido en supplier_id
        if supplier_ids is not None:
            consulta = consulta.where(TicketDB.supplier_id.in_(supplier_ids))
        if numero is not None:
            # El número que ve el usuario: el propio de la báscula, o el interno si no tiene
            consulta = consulta.where(or_(TicketDB.numero_ticket == numero,
                                          and_(TicketDB.numero_ticket.is_(None), TicketDB.id == numero)))
        if estado is not None:
            consulta = consulta.where(TicketDB.estado == estado.value)
        if supplier_id is not None:
            consulta = consulta.where(TicketDB.supplier_id.in_(supplier_id))
        if product_id is not None:
            consulta = consulta.where(TicketDB.product_id == product_id)
        if facturado is not None:
            consulta = consulta.where(TicketDB.facturado == facturado)
        if desde is not None:
            consulta = consulta.where(TicketDB.fecha >= desde)
        if hasta is not None:
            consulta = consulta.where(TicketDB.fecha <= hasta)
        if buscar:
            patron = f"%{buscar}%"
            consulta = consulta.join(Supplier, Supplier.id == TicketDB.supplier_id).where(or_(
                TicketDB.patente.ilike(patron), TicketDB.chofer.ilike(patron), Supplier.name.ilike(patron)))
        return consulta

    # limit=None trae todo lo que coincide (lo usa la exportación); las tablas piden de a una página
    def get_all_tickets(self, estado: Optional[EstadoTicket] = None, supplier_id: Optional[list[int]] = None,
                        limit: Optional[int] = None, offset: int = 0, **filtros) -> list[Ticket]:
        consulta = self._filtrar(select(TicketDB), estado, supplier_id, **filtros)
        consulta = consulta.order_by(TicketDB.fecha.desc(), TicketDB.hora.desc(), TicketDB.id.desc())
        consulta = consulta.limit(limit).offset(offset)
        return [self._to_entity(t) for t in self.session.scalars(consulta).all()]

    # Totales de los tickets que coinciden con los filtros, calculados en la base (sin traer las filas).
    # Los anulados no cuentan
    def resumen(self, **filtros) -> dict:
        cerrado = TicketDB.estado == EstadoTicket.CERRADO.value
        consulta = self._filtrar(select(
            func.count(TicketDB.id),
            func.coalesce(func.sum(case((cerrado, 1), else_=0)), 0),
            func.coalesce(func.sum(case((cerrado, TicketDB.peso_neto), else_=0)), 0),
        ).select_from(TicketDB).where(TicketDB.estado != EstadoTicket.ANULADO.value), **filtros)
        cantidad, cerrados, neto = self.session.execute(consulta).one()
        return {"cantidad": cantidad, "cerrados": int(cerrados), "abiertos": cantidad - int(cerrados),
                "neto_cerrado": int(neto)}

    # cambios: el registro de la edición; se guarda en el mismo commit, así no queda un cambio sin su ticket
    def update_ticket(self, ticket: Ticket, cambios: list[TicketCambioDB] = ()) -> Optional[Ticket]:
        ticket_db = self.session.get(TicketDB, ticket.id)
        if ticket_db is None:
            return None
        self.session.add_all(cambios)
        ticket_db.fecha = ticket.fecha
        ticket_db.hora = ticket.hora
        ticket_db.chofer = ticket.chofer
        ticket_db.patente = ticket.patente
        ticket_db.transporte = ticket.transporte
        ticket_db.supplier_id = ticket.supplier_id
        ticket_db.product_id = ticket.product_id
        ticket_db.peso_tara = ticket.peso_tara
        ticket_db.peso_bruto = ticket.peso_bruto
        ticket_db.peso_neto = ticket.peso_neto
        ticket_db.numero_ticket = ticket.numero_ticket
        ticket_db.estado = ticket.estado.value
        # facturado y factura_id no se escriben acá: solo los cambia FacturaRepository. Si se copiaran del
        # ticket leído antes, una factura generada mientras tanto perdería esta pesada (y se cobraría dos veces)
        ticket_db.motivo_anulacion = ticket.motivo_anulacion
        ticket_db.anulado_por = ticket.anulado_por
        ticket_db.anulado_en = ticket.anulado_en
        ticket_db.pagado = ticket.pagado
        ticket_db.metodo_pago = ticket.metodo_pago
        ticket_db.monto_pagado = ticket.monto_pagado
        ticket_db.precio = ticket.precio

        try:
            self.session.commit()
        except IntegrityError:
            self.session.rollback()
            raise TicketDuplicadoError(f"Ya existe un ticket con el número {ticket.numero_ticket}")
        self.session.refresh(ticket_db)
        return self._to_entity(ticket_db)

    def cambios_de_ticket(self, ticket_id: int) -> list[TicketCambioDB]:
        consulta = select(TicketCambioDB).where(TicketCambioDB.ticket_id == ticket_id)
        return list(self.session.scalars(consulta.order_by(TicketCambioDB.id.desc())).all())

    def _to_db (self, ticket: Ticket) -> TicketDB:
        return TicketDB(
            fecha = ticket.fecha,
            hora = ticket.hora,
            chofer = ticket.chofer,
            patente=ticket.patente,
            peso_tara=ticket.peso_tara,
            peso_bruto=ticket.peso_bruto,
            peso_neto=ticket.peso_neto,   # None mientras el ticket está abierto
            supplier_id=ticket.supplier_id,
            product_id=ticket.product_id,
            transporte=ticket.transporte,
            numero_ticket=ticket.numero_ticket,
            estado=ticket.estado.value,
            facturado=ticket.facturado,
            factura_id=ticket.factura_id,
        )

    def _to_entity (self, ticket_db: TicketDB) -> Ticket: #Recibis el ticket desde la bd y lo convertis a la entidad Pura
        return Ticket(
            id = ticket_db.id,
            fecha = ticket_db.fecha,
            hora = ticket_db.hora,
            chofer = ticket_db.chofer,
            patente = ticket_db.patente,
            peso_tara = ticket_db.peso_tara,
            peso_bruto = ticket_db.peso_bruto,
            supplier_id = ticket_db.supplier_id,
            product_id = ticket_db.product_id,
            transporte = ticket_db.transporte,
            numero_ticket = ticket_db.numero_ticket,
            estado = EstadoTicket(ticket_db.estado),
            facturado = bool(ticket_db.facturado),
            factura_id = ticket_db.factura_id,
            numero_factura = ticket_db.factura.numero_factura if ticket_db.factura else None,
            motivo_anulacion = ticket_db.motivo_anulacion,
            anulado_por = ticket_db.anulado_por,
            anulado_en = ticket_db.anulado_en,
            pagado = bool(ticket_db.pagado),
            metodo_pago = ticket_db.metodo_pago,
            monto_pagado = ticket_db.monto_pagado,
            precio = ticket_db.precio,
        )
