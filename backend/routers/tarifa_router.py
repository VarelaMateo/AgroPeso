from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from config.database import get_db
from middleware.security import exigir_admin, get_current_user
from models.user_model import UsuarioActual
from repository.tarifa_repository import TarifaRepository
from schemas.dinero import Monto

router = APIRouter(prefix="/tarifas", tags=["Tarifas"])

class Tarifas(BaseModel):
    """Precio predeterminado de una pesada según su peso bruto, o si es Hacienda."""
    model_config = ConfigDict(extra="forbid", json_schema_extra={"example": {
        "normal": 17000, "mas_de_55": 25000, "mas_de_60": 35000, "hacienda": 21000}})

    normal: Monto
    mas_de_55: Monto
    mas_de_60: Monto
    hacienda: Monto


@router.get("/", response_model=Tarifas)
def obtener_tarifas(db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    return TarifaRepository(db).obtener()


@router.put("/", response_model=Tarifas)
def guardar_tarifas(datos: Tarifas, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    return TarifaRepository(db).guardar(datos.model_dump())
