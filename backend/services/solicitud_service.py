from typing import Optional

from models.solicitud_model import EstadoSolicitud, SolicitudDB, TipoSolicitud
from models.ticket_model import EstadoTicket
from models.user_model import UsuarioActual
from repository.solicitud_repository import SolicitudRepository
from services.ticket_service import TicketService
from utils.exceptions import (ReferenciaNoEncontradaError, ReglaNegocioError, SolicitudDuplicadaError,
                              TicketFacturadoError, TicketNoEncontradoError)
from utils.hora_local import ahora


class SolicitudService:
    def __init__(self, repository: SolicitudRepository, ticket_service: TicketService):
        self.repository = repository
        self.ticket_service = ticket_service

    def crear(self, user: UsuarioActual, ticket_id: int, tipo: TipoSolicitud, supplier_id: Optional[int],
              mensaje: Optional[str]) -> SolicitudDB:
        ticket = self.repository.bloquear_ticket(ticket_id)
        if ticket is None or ticket.supplier_id not in user.supplier_ids:  # ajeno: igual que si no existiera
            raise TicketNoEncontradoError(f"No existe el ticket con id {ticket_id}")
        if tipo == TipoSolicitud.CAMBIO_EMPRESA:
            if ticket.estado == EstadoTicket.ANULADO.value:
                raise ReglaNegocioError("La pesada está anulada: no se puede cambiar de empresa")
            if ticket.facturado:
                raise TicketFacturadoError("La pesada ya está facturada: mandá una consulta")
            if supplier_id not in user.supplier_ids:
                raise ReglaNegocioError("Solo podés pedir una de tus empresas")
            if supplier_id == ticket.supplier_id:
                raise ReglaNegocioError("La pesada ya es de esa empresa")
        if self.repository.hay_pendiente(user.username, ticket_id, tipo.value):
            raise SolicitudDuplicadaError("Ya mandaste una solicitud por esta pesada que está pendiente")
        return self.repository.guardar(SolicitudDB(
            ticket_id=ticket_id, usuario=user.username, tipo=tipo.value, supplier_id=supplier_id, mensaje=mensaje,
            creada_en=ahora().replace(microsecond=0)))

    def resolver(self, solicitud_id: int, estado: EstadoSolicitud, respuesta: Optional[str], admin: str) -> SolicitudDB:
        solicitud = self.repository.bloquear(solicitud_id)
        if solicitud is None:
            raise ReferenciaNoEncontradaError(f"No existe la solicitud con id {solicitud_id}")
        if solicitud.estado != EstadoSolicitud.PENDIENTE.value:
            raise SolicitudDuplicadaError("Esa solicitud ya está resuelta")
        if (estado == EstadoSolicitud.RESPONDIDA) != (solicitud.tipo == TipoSolicitud.CONSULTA.value):
            raise ReglaNegocioError("Una consulta se responde; un cambio de empresa se aprueba o se rechaza")

        solicitud.estado = estado.value
        solicitud.respuesta = respuesta
        solicitud.resuelta_por = admin
        solicitud.resuelta_en = ahora().replace(microsecond=0)
        if estado == EstadoSolicitud.APROBADA:
            self._cambiar_empresa(solicitud, admin)
        return self.repository.guardar(solicitud)

    def _cambiar_empresa(self, solicitud: SolicitudDB, admin: str) -> None:
        """Usa la edición de siempre (mismas reglas e historial). Su commit guarda también la solicitud: van juntas o ninguna."""
        t = self.repository.bloquear_ticket(solicitud.ticket_id)
        try:
            self.ticket_service.editar_ticket(
                t.id, chofer=t.chofer, patente=t.patente, peso_tara=t.peso_tara, peso_bruto=t.peso_bruto,
                supplier_id=solicitud.supplier_id, product_id=t.product_id, numero_ticket=t.numero_ticket, usuario=admin)
        except Exception:
            self.repository.deshacer()  # la solicitud vuelve a quedar pendiente
            raise
