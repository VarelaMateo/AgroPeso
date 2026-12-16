from dataclasses import replace
from datetime import date, datetime, time, timedelta
from typing import Optional

from repository.product_repository import ProductRepository
from repository.supplier_repository import SupplierRepository
from repository.ticket_repository import TicketRepository
from models.ticket_model import EstadoTicket, Ticket, TicketCambioDB
from models.user_model import Rol
from utils.hora_local import ahora, hoy
from utils.exceptions import ReferenciaNoEncontradaError, ReglaNegocioError, TicketFacturadoError, TicketNoEncontradoError


# Lo que se compara al editar; el neto no hace falta: sale de bruto y tara
CAMPOS_AUDITADOS = ("fecha", "hora", "numero_ticket", "chofer", "patente", "supplier_id", "product_id",
                    "peso_tara", "peso_bruto", "estado")


def _como_texto(valor) -> Optional[str]:
    if valor is None:
        return None
    return valor.value if isinstance(valor, EstadoTicket) else str(valor)


class TicketService:
    def __init__(self, repository: TicketRepository, supplier_repository: SupplierRepository,
                 product_repository: ProductRepository):
        self.repository = repository
        self.supplier_repository = supplier_repository
        self.product_repository = product_repository

    def registrar_pesada(self, ticket: Ticket) -> Ticket:
        self.validar_fecha(ticket.fecha)
        self.validar_hora(ticket.fecha, ticket.hora)
        self.validar_proveedor(ticket.supplier_id)
        self.validar_producto(ticket.product_id)
        if (ticket.peso_bruto is None):
            ticket.estado = EstadoTicket.ABIERTO
        else:
            self.validar_pesos(ticket.peso_tara, ticket.peso_bruto)
            ticket.estado = EstadoTicket.CERRADO
        return self.repository.create_ticket(ticket)

    def cerrar_ticket(self, ticket_id: int, peso_bruto: int) -> Ticket:
        ticket = self.obtener_ticket(ticket_id)
        self._no_anulado(ticket)
        
        if ticket.estado == EstadoTicket.CERRADO:
            raise ReglaNegocioError(f"El ticket {ticket_id} ya esta cerrado")
        
        self.validar_pesos(ticket.peso_tara, peso_bruto)

        ticket.peso_bruto = peso_bruto
        ticket.estado = EstadoTicket.CERRADO

        actualizado = self.repository.update_ticket(ticket)
        if actualizado is None:
            raise TicketNoEncontradoError(f"No existe el ticket con id {ticket_id}")
        return actualizado

    def editar_ticket(self, ticket_id: int, chofer: str, patente: Optional[str], peso_tara: int,
                      peso_bruto: Optional[int], supplier_id: int, product_id: Optional[int],
                      fecha: Optional[date] = None, hora: Optional[time] = None,
                      numero_ticket: Optional[int] = None, usuario: str = "") -> Ticket:
        ticket = self.obtener_ticket(ticket_id)
        self._no_anulado(ticket)
        if ticket.facturado:  # la factura quedaría incoherente con sus pesadas
            raise TicketFacturadoError(f"El ticket {ticket_id} ya esta facturado: para corregirlo hay que anular la factura primero")
        original = replace(ticket)  # copia: para registrar qué valores tenía antes
        if fecha is not None:
            self.validar_fecha(fecha)
        # Se valida con lo que va a quedar guardado: el ticket todavía no se modificó
        self.validar_hora(fecha or ticket.fecha, hora or ticket.hora)

        if self.supplier_repository.get_supplier_by_id(supplier_id) is None:
            raise ReferenciaNoEncontradaError(f"No existe el proveedor con id {supplier_id}")
        if product_id is not None and self.product_repository.get_product_by_id(product_id) is None:
            raise ReferenciaNoEncontradaError(f"No existe el producto con id {product_id}")

        if peso_bruto is None:
            # Un ticket cerrado no se puede reabrir quitándole el bruto
            if ticket.estado == EstadoTicket.CERRADO:
                raise ReglaNegocioError(f"El ticket {ticket_id} esta cerrado: el peso bruto es obligatorio")
            estado = EstadoTicket.ABIERTO
        else:
            # Cerrado, o abierto al que se le carga el bruto: se valida y queda cerrado
            self.validar_pesos(peso_tara, peso_bruto)
            estado = EstadoTicket.CERRADO

        if fecha is not None:  # sin fecha se conserva la que tenía
            ticket.fecha = fecha
        if hora is not None:  # sin hora se conserva la que tenía
            ticket.hora = hora
        ticket.chofer = chofer
        ticket.patente = patente
        ticket.peso_tara = peso_tara
        ticket.peso_bruto = peso_bruto  # el neto se recalcula solo (bruto - tara)
        ticket.supplier_id = supplier_id
        ticket.product_id = product_id
        ticket.estado = estado
        ticket.numero_ticket = numero_ticket

        momento = ahora().replace(microsecond=0)
        cambios = [TicketCambioDB(ticket_id=ticket_id, fecha_hora=momento, usuario=usuario, campo=campo,
                                  antes=_como_texto(getattr(original, campo)),
                                  despues=_como_texto(getattr(ticket, campo)))
                   for campo in CAMPOS_AUDITADOS if getattr(original, campo) != getattr(ticket, campo)]

        actualizado = self.repository.update_ticket(ticket, cambios)
        if actualizado is None:
            raise TicketNoEncontradoError(f"No existe el ticket con id {ticket_id}")
        return actualizado

    def anular_ticket(self, ticket_id: int, motivo: str, usuario: str) -> Ticket:
        """Marca el ticket como anulado (nunca se borra): deja de sumar en el resumen y no se factura."""
        ticket = self.obtener_ticket(ticket_id)
        self._no_anulado(ticket)
        if ticket.facturado:
            raise TicketFacturadoError(f"El ticket {ticket_id} ya esta facturado: para anularlo hay que anular la factura primero")
        momento = ahora().replace(microsecond=0)
        cambios = [TicketCambioDB(ticket_id=ticket_id, fecha_hora=momento, usuario=usuario, campo="estado",
                                  antes=ticket.estado.value, despues=EstadoTicket.ANULADO.value),
                   TicketCambioDB(ticket_id=ticket_id, fecha_hora=momento, usuario=usuario,
                                  campo="motivo_anulacion", antes=None, despues=motivo)]
        ticket.estado = EstadoTicket.ANULADO
        ticket.motivo_anulacion = motivo
        ticket.anulado_por = usuario
        ticket.anulado_en = momento
        actualizado = self.repository.update_ticket(ticket, cambios)
        if actualizado is None:
            raise TicketNoEncontradoError(f"No existe el ticket con id {ticket_id}")
        return actualizado

    def registrar_pago(self, ticket_id: int, pagado: bool, metodo_pago: Optional[str], monto: Optional[float]) -> Ticket:
        """Pago por separado de una pesada cerrada que no está en una factura (la factura se paga completa)."""
        ticket = self.obtener_ticket(ticket_id)
        self._no_anulado(ticket)
        if ticket.facturado:
            raise TicketFacturadoError(f"El ticket {ticket_id} ya esta facturado: se paga con su factura")
        if ticket.estado != EstadoTicket.CERRADO:
            raise ReglaNegocioError(f"El ticket {ticket_id} esta abierto: solo se pagan pesadas cerradas")
        ticket.pagado = pagado
        ticket.metodo_pago = metodo_pago
        ticket.monto_pagado = monto
        actualizado = self.repository.update_ticket(ticket)
        if actualizado is None:
            raise TicketNoEncontradoError(f"No existe el ticket con id {ticket_id}")
        return actualizado

    def fijar_precio(self, ticket_id: int, precio: Optional[float]) -> Ticket:
        ticket = self.obtener_ticket(ticket_id)
        self._no_anulado(ticket)
        if ticket.facturado:  # la factura quedaría distinta de sus pesadas
            raise TicketFacturadoError(f"El ticket {ticket_id} ya esta facturado: para cambiar el precio hay que anular la factura primero")
        ticket.precio = None if precio is None else round(precio, 2)
        actualizado = self.repository.update_ticket(ticket)
        if actualizado is None:
            raise TicketNoEncontradoError(f"No existe el ticket con id {ticket_id}")
        return actualizado

    def _no_anulado(self, ticket: Ticket) -> None:
        if ticket.estado == EstadoTicket.ANULADO:
            raise ReglaNegocioError(f"El ticket {ticket.id} esta anulado: no se puede modificar")

    def cambios_de_ticket(self, ticket_id: int) -> list[TicketCambioDB]:
        self.obtener_ticket(ticket_id)  # 404 si no existe
        return self.repository.cambios_de_ticket(ticket_id)

    def obtener_ticket (self, ticket_id: int) -> Ticket:
        ticket_encontrado = self.repository.get_ticket_by_id(ticket_id) 
        if(ticket_encontrado is None):
            raise TicketNoEncontradoError(f"No existe el ticket con id {ticket_id}")     
        return ticket_encontrado

    def obtener_ticket_de_usuario(self, ticket_id: int, user) -> Ticket:
        ticket = self.obtener_ticket(ticket_id)
        if user.rol == Rol.CLIENTE and ticket.supplier_id != user.supplier_id:
            raise TicketNoEncontradoError(f"No existe el ticket con id {ticket_id}")
        return ticket
    
    # Un cliente solo ve lo de su proveedor, aunque pida otro supplier_id; sin proveedor no ve nada (None)
    def _filtros_de_usuario(self, user, filtros: dict) -> Optional[dict]:
        if user.rol == Rol.CLIENTE:
            if user.supplier_id is None:
                return None
            return {**filtros, "supplier_id": user.supplier_id}
        return filtros

    def obtener_todos_los_tickets (self, user, estado: Optional[EstadoTicket] = None, **filtros) -> list[Ticket]:
        filtros = self._filtros_de_usuario(user, {"estado": estado, **filtros})
        if filtros is None:
            return [] #Un cliente sin proveedor no debe nada
        return self.repository.get_all_tickets(**filtros)

    def resumen_de_tickets(self, user, **filtros) -> dict:
        filtros = self._filtros_de_usuario(user, filtros)
        if filtros is None:
            return {"cantidad": 0, "cerrados": 0, "abiertos": 0, "neto_cerrado": 0}
        return self.repository.resumen(**filtros)

    def validar_proveedor(self, supplier_id: int) -> None:
        if self.supplier_repository.get_supplier_by_id(supplier_id) is None:
            raise ReglaNegocioError(f"No existe el proveedor con id {supplier_id}")

    def validar_producto(self, product_id: Optional[int]) -> None:
        # El producto es opcional: solo se valida si viene
        if product_id is not None and self.product_repository.get_product_by_id(product_id) is None:
            raise ReglaNegocioError(f"No existe el producto con id {product_id}")

    def validar_fecha(self, fecha: date) -> None:
        # Se pueden cargar tickets viejos, pero no con fecha futura
        if fecha > hoy():
            raise ReglaNegocioError(f"La fecha ({fecha.strftime('%d/%m/%Y')}) no puede ser posterior a hoy")

    def validar_hora(self, fecha: date, hora: Optional[time]) -> None:
        # Margen de 5 minutos: el reloj de la PC del panel puede estar un poco adelantado respecto del servidor
        if hora is not None and datetime.combine(fecha, hora) > ahora() + timedelta(minutes=5):
            raise ReglaNegocioError(f"La hora ({hora.strftime('%H:%M')}) no puede ser posterior a la actual")

    def validar_pesos (self, peso_tara: int, peso_bruto: int) -> None:
        if peso_tara >= peso_bruto:
            raise ReglaNegocioError(f"El peso bruto ({peso_bruto}) debe ser mayor a la tara ({peso_tara})")
           