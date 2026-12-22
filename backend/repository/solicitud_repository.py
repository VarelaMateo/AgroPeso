from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from models.solicitud_model import EstadoSolicitud, SolicitudDB
from models.ticket_model import TicketDB


class SolicitudRepository:
    def __init__(self, session: Session):
        self.session = session

    def pendientes(self) -> list[SolicitudDB]:
        """De la más vieja a la más nueva: la que más espera va primero."""
        return list(self.session.scalars(
            select(SolicitudDB).where(SolicitudDB.estado == EstadoSolicitud.PENDIENTE.value)
            .options(joinedload(SolicitudDB.ticket)).order_by(SolicitudDB.id)))

    def de_usuario(self, usuario: str) -> list[SolicitudDB]:
        return list(self.session.scalars(
            select(SolicitudDB).where(SolicitudDB.usuario == usuario).order_by(SolicitudDB.id.desc())))

    def bloquear_ticket(self, ticket_id: int) -> Optional[TicketDB]:
        """FOR UPDATE: hasta el commit nadie lo factura, lo edita ni le agrega otra solicitud."""
        return self.session.get(TicketDB, ticket_id, with_for_update=True)

    def bloquear(self, solicitud_id: int) -> Optional[SolicitudDB]:
        return self.session.get(SolicitudDB, solicitud_id, with_for_update=True)

    def hay_pendiente(self, usuario: str, ticket_id: int, tipo: str) -> bool:
        # FOR UPDATE también acá: lee lo último guardado, no la foto del inicio de la transacción
        return self.session.scalars(select(SolicitudDB).where(
            SolicitudDB.ticket_id == ticket_id, SolicitudDB.usuario == usuario, SolicitudDB.tipo == tipo,
            SolicitudDB.estado == EstadoSolicitud.PENDIENTE.value).with_for_update()).first() is not None

    def guardar(self, solicitud: SolicitudDB) -> SolicitudDB:
        self.session.add(solicitud)
        self.session.commit()
        self.session.refresh(solicitud)
        return solicitud

    def deshacer(self) -> None:
        self.session.rollback()
