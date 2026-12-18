from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy.orm import Session

from config.database import get_db
from middleware.security import exigir_admin, get_current_user
from models.user_model import UsuarioActual
from repository.gasto_repository import GastoRepository
from schemas.gasto_schema import GastoCreate, GastoPagoUpdate, GastoResponse

router = APIRouter(prefix="/gastos", tags=["Gastos"])

NO_EXISTE = "El gasto no existe"


def _o_404(gasto):
    if gasto is None:
        raise HTTPException(status_code=404, detail=NO_EXISTE)
    return gasto


@router.get("/", response_model=list[GastoResponse])
def listar_gastos(db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    return GastoRepository(db).listar()


@router.post("/", response_model=GastoResponse, status_code=201)
def crear_gasto(datos: GastoCreate, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    return GastoRepository(db).crear(datos.model_dump())


@router.put("/{gasto_id}", response_model=GastoResponse)
def editar_gasto(gasto_id: int, datos: GastoCreate, db: Session = Depends(get_db),
                 user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    return _o_404(GastoRepository(db).actualizar(gasto_id, datos.model_dump()))


@router.patch("/{gasto_id}/pago", response_model=GastoResponse)
def registrar_pago(gasto_id: int, datos: GastoPagoUpdate, db: Session = Depends(get_db),
                   user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    return _o_404(GastoRepository(db).actualizar(gasto_id, datos.model_dump()))


@router.delete("/{gasto_id}", status_code=204)
def borrar_gasto(gasto_id: int, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    if not GastoRepository(db).borrar(gasto_id):
        raise HTTPException(status_code=404, detail=NO_EXISTE)
    return Response(status_code=204)
