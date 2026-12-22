from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from config.database import get_db
from middleware.security import exigir_admin, exigir_cliente, get_current_user
from models.solicitud_model import EstadoSolicitud
from models.user_model import UsuarioActual
from repository.solicitud_repository import SolicitudRepository
from routers.ticket_router import crear_servicio as crear_servicio_de_tickets
from schemas.solicitud_schema import SolicitudAdminResponse, SolicitudCreate, SolicitudResolver, SolicitudResponse
from services.solicitud_service import SolicitudService
from utils.exceptions import (ReferenciaNoEncontradaError, ReglaNegocioError, SolicitudDuplicadaError,
                              TicketFacturadoError, TicketNoEncontradoError)

router = APIRouter(prefix="/solicitudes", tags=["Solicitudes"])


def crear_servicio(db: Session) -> SolicitudService:
    return SolicitudService(SolicitudRepository(db), crear_servicio_de_tickets(db))


@router.post("/", response_model=SolicitudResponse, status_code=201)
def crear_solicitud(datos: SolicitudCreate, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_cliente(user)
    try:
        return crear_servicio(db).crear(user, **datos.model_dump())
    except TicketNoEncontradoError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except (SolicitudDuplicadaError, TicketFacturadoError) as e:
        raise HTTPException(status_code=409, detail=str(e))
    except ReglaNegocioError as e:
        raise HTTPException(status_code=400, detail=str(e))


# Las que mandó este cliente, con su respuesta (no las de otro usuario de la misma empresa)
@router.get("/mias", response_model=list[SolicitudResponse])
def mis_solicitudes(db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_cliente(user)
    return SolicitudRepository(db).de_usuario(user.username)


@router.get("/pendientes", response_model=list[SolicitudAdminResponse])
def solicitudes_pendientes(db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    return SolicitudRepository(db).pendientes()


@router.patch("/{solicitud_id}", response_model=SolicitudAdminResponse)
def resolver_solicitud(solicitud_id: int, datos: SolicitudResolver, db: Session = Depends(get_db),
                       user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    try:
        return crear_servicio(db).resolver(solicitud_id, EstadoSolicitud(datos.estado), datos.respuesta, user.username)
    except (ReferenciaNoEncontradaError, TicketNoEncontradoError) as e:
        raise HTTPException(status_code=404, detail=str(e))
    except (SolicitudDuplicadaError, TicketFacturadoError) as e:
        raise HTTPException(status_code=409, detail=str(e))
    except ReglaNegocioError as e:
        raise HTTPException(status_code=400, detail=str(e))
