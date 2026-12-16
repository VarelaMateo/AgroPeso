from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from config.database import get_db
from middleware.security import exigir_admin, get_current_user
from models.user_model import UsuarioActual
from repository.estadisticas_repository import EstadisticasRepository
from services.estadisticas_service import EstadisticasService
from utils.hora_local import hoy

router = APIRouter(prefix="/estadisticas", tags=["Estadísticas"])


@router.get("/")
def obtener_estadisticas(anio: Optional[int] = Query(None, ge=2000, le=2100), db: Session = Depends(get_db),
                         user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    return EstadisticasService(EstadisticasRepository(db)).resumen(anio or hoy().year)
