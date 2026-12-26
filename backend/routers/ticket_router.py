from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from config.database import get_db
from models.ticket_model import Ticket, EstadoTicket
from repository.product_repository import ProductRepository
from repository.supplier_repository import SupplierRepository
from repository.ticket_repository import TicketRepository
from schemas.ticket_schema import TicketAnular, TicketCambioResponse, TicketClose, TicketCreate, TicketPago, TicketPrecio, TicketResponse, TicketResumen, TicketUpdate
from services.ticket_service import TicketService
from utils.exceptions import (ReferenciaNoEncontradaError, ReglaNegocioError, TicketDuplicadoError, TicketFacturadoError,
                              TicketNoEncontradoError)

from middleware.security import exigir_admin, exigir_operador, get_current_user
from models.user_model import Rol, UsuarioActual

router = APIRouter(prefix="/tickets", tags=["Tickets"])

def crear_servicio(db: Session) -> TicketService:
    return TicketService(TicketRepository(db), SupplierRepository(db), ProductRepository(db))

# El cliente ve el motivo de la anulación, pero no el usuario interno del admin que la hizo
def para_el_usuario(ticket: Ticket, user: UsuarioActual) -> TicketResponse:
    respuesta = TicketResponse.model_validate(ticket)
    if user.rol == Rol.CLIENTE:
        respuesta.anulado_por = None
    return respuesta

@router.post("/", response_model=TicketResponse, status_code=201)
def create_ticket(datos: TicketCreate, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_operador(user)
    service = crear_servicio(db)
    ticket = Ticket(**datos.model_dump()) # esquema -> entidad pura
    #datos.model_dump() lo convierte en un diccionario, y Ticket(**...) lo desarma como argumentos con nombre para crear la entidad.
    
    try:
        return service.registrar_pesada(ticket)
    except ReglaNegocioError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except TicketDuplicadoError as e:
        raise HTTPException(status_code=409, detail=str(e))

# Filtros comunes del listado y del resumen; los vacíos no filtran.
# supplier_id se puede repetir (?supplier_id=1&supplier_id=2) para ver varias empresas a la vez
def filtros_de_tickets(estado: Optional[EstadoTicket] = None, supplier_id: Optional[list[int]] = Query(None, max_length=200),
                       product_id: Optional[int] = None, facturado: Optional[bool] = None,
                       desde: Optional[date] = None, hasta: Optional[date] = None,
                       buscar: Optional[str] = Query(None, max_length=100),
                       numero: Optional[int] = Query(None, ge=1)) -> dict:
    return {"estado": estado, "supplier_id": supplier_id, "product_id": product_id, "facturado": facturado,
            "desde": desde, "hasta": hasta, "buscar": buscar, "numero": numero}

# Sin limit trae todo lo que coincide (exportar); las tablas piden de a una página con limit y offset
@router.get("/", response_model=list[TicketResponse])
def listar_ticket(filtros: dict = Depends(filtros_de_tickets), limit: Optional[int] = Query(None, ge=1, le=500),
                  offset: int = Query(0, ge=0), db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    service = crear_servicio(db)
    return [para_el_usuario(t, user) for t in service.obtener_todos_los_tickets(user, limit=limit, offset=offset, **filtros)]

@router.get("/resumen", response_model=TicketResumen)
def resumen_tickets(filtros: dict = Depends(filtros_de_tickets), db: Session = Depends(get_db),
                    user: UsuarioActual = Depends(get_current_user)):
    service = crear_servicio(db)
    return service.resumen_de_tickets(user, **filtros)

@router.get("/{ticket_id}", response_model=TicketResponse)
def obtener_ticket(ticket_id: int, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    service = crear_servicio(db)

    try:
        return para_el_usuario(service.obtener_ticket_de_usuario(ticket_id, user), user)
    except TicketNoEncontradoError as e:
        raise HTTPException(status_code = 404, detail = str(e))

# Quién cambió qué en el ticket, del cambio más nuevo al más viejo (admin y empleado)
@router.get("/{ticket_id}/cambios", response_model=list[TicketCambioResponse])
def cambios_de_ticket(ticket_id: int, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_operador(user)
    try:
        return crear_servicio(db).cambios_de_ticket(ticket_id)
    except TicketNoEncontradoError as e:
        raise HTTPException(status_code=404, detail=str(e))

@router.patch("/{ticket_id}/cerrar", response_model = TicketResponse)
def cerrar_ticket(ticket_id: int, datos: TicketClose, db: Session=Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_operador(user)
    service = crear_servicio(db)

    try:
        return service.cerrar_ticket(ticket_id, datos.peso_bruto)
    except TicketNoEncontradoError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except ReglaNegocioError as e:
        raise HTTPException(status_code=400, detail=str(e))

@router.put("/{ticket_id}", response_model=TicketResponse)
def editar_ticket(ticket_id: int, datos: TicketUpdate, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_operador(user)
    service = crear_servicio(db)

    try:
        return service.editar_ticket(ticket_id, **datos.model_dump(), usuario=user.username)
    except (TicketNoEncontradoError, ReferenciaNoEncontradaError) as e:
        raise HTTPException(status_code=404, detail=str(e))
    except TicketFacturadoError as e:
        raise HTTPException(status_code=409, detail=str(e))
    except ReglaNegocioError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except TicketDuplicadoError as e:
        raise HTTPException(status_code=409, detail=str(e))

# Anula un ticket cargado por error: queda guardado (nunca se borra), pero no suma ni se factura
@router.patch("/{ticket_id}/anular", response_model=TicketResponse)
def anular_ticket(ticket_id: int, datos: TicketAnular, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_operador(user)
    try:
        return crear_servicio(db).anular_ticket(ticket_id, datos.motivo, user.username)
    except TicketNoEncontradoError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except TicketFacturadoError as e:
        raise HTTPException(status_code=409, detail=str(e))
    except ReglaNegocioError as e:
        raise HTTPException(status_code=400, detail=str(e))

# Pago por separado de una pesada sin facturar (pantalla de facturas, solo admin)
@router.patch("/{ticket_id}/precio", response_model=TicketResponse)
def fijar_precio(ticket_id: int, datos: TicketPrecio, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    try:
        return crear_servicio(db).fijar_precio(ticket_id, datos.precio)
    except TicketNoEncontradoError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except TicketFacturadoError as e:
        raise HTTPException(status_code=409, detail=str(e))
    except ReglaNegocioError as e:
        raise HTTPException(status_code=400, detail=str(e))

@router.patch("/{ticket_id}/pago", response_model=TicketResponse)
def registrar_pago(ticket_id: int, datos: TicketPago, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    try:
        return crear_servicio(db).registrar_pago(ticket_id, datos.pagado, datos.metodo_pago, datos.monto)
    except TicketNoEncontradoError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except TicketFacturadoError as e:
        raise HTTPException(status_code=409, detail=str(e))
    except ReglaNegocioError as e:
        raise HTTPException(status_code=400, detail=str(e))
