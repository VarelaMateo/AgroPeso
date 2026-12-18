from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from middleware.security import exigir_admin, exigir_operador, get_current_user
from config.database import get_db

from models.user_model import UsuarioActual
from models.suppliers import SupplierEntity
from repository.supplier_repository import SupplierRepository
from schemas.supplier_schema import SupplierContacto, SupplierCreate, SupplierResponse
from services.supplier_service import SupplierService
from utils.exceptions import ProveedorDuplicadoError, ReferenciaNoEncontradaError, ReglaNegocioError

router = APIRouter(prefix = "/suppliers", tags=["Suppliers"])

@router.get("/", response_model = list[SupplierResponse])
def listar_proveedores(db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    service = SupplierService(SupplierRepository(db))
    return service.obtener_todos_los_proveedores(user)

@router.post("/",  response_model = SupplierResponse, status_code = 201)
def crear_proveedor(datos: SupplierCreate, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_operador(user)
    service = SupplierService(SupplierRepository(db))
    proveedor = SupplierEntity(**datos.model_dump()) #esquema -> entidad pura
    try:
        return service.crear_proveedor(proveedor)
    except ProveedorDuplicadoError as e:
        raise HTTPException(status_code = 409, detail = str(e))


@router.put("/{supplier_id}", response_model = SupplierResponse)
def modificar_proveedor(supplier_id: int, datos: SupplierCreate, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    try:
        return SupplierService(SupplierRepository(db)).modificar_proveedor(supplier_id, datos.name)
    except ReferenciaNoEncontradaError as e:
        raise HTTPException(status_code = 404, detail = str(e))
    except ProveedorDuplicadoError as e:
        raise HTTPException(status_code = 409, detail = str(e))


@router.patch("/{supplier_id}/contacto", response_model = SupplierResponse)
def modificar_contacto(supplier_id: int, datos: SupplierContacto, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    """CUIT y teléfono del proveedor. Los dos son opcionales: vacío o null borra el dato."""
    exigir_admin(user)
    try:
        return SupplierService(SupplierRepository(db)).modificar_contacto(supplier_id, datos.cuit, datos.telefono)
    except ReferenciaNoEncontradaError as e:
        raise HTTPException(status_code = 404, detail = str(e))
    except ProveedorDuplicadoError as e:
        raise HTTPException(status_code = 409, detail = str(e))


@router.delete("/{supplier_id}", status_code = 204)
def eliminar_proveedor(supplier_id: int, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    try:
        SupplierService(SupplierRepository(db)).eliminar_proveedor(supplier_id)
    except ReferenciaNoEncontradaError as e:
        raise HTTPException(status_code = 404, detail = str(e))
    except ReglaNegocioError as e:
        raise HTTPException(status_code = 409, detail = str(e))
