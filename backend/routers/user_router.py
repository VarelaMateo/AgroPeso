from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from config.database import get_db
from middleware.security import exigir_admin, get_current_user
from models.user_model import UsuarioActual
from repository.supplier_repository import SupplierRepository
from repository.user_repository import UserRepository
from schemas.user_schema import ClienteCreate, EmpleadoCreate, UserResponse
from services.user_service import UserService
from utils.exceptions import ReglaNegocioError, UsuarioDuplicadoError, UsuarioNoEncontradoError

router = APIRouter(prefix = "/users", tags = ["Users"])


@router.get("/", response_model = list[UserResponse])
def listar_clientes(db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    return UserService(UserRepository(db), SupplierRepository(db)).listar_clientes()


@router.post("/", response_model = UserResponse, status_code = 201)
def crear_cliente(datos: ClienteCreate, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    service = UserService(UserRepository(db), SupplierRepository(db))
    try:
        return service.crear_cliente(datos.username, datos.password, datos.supplier_id)
    except UsuarioDuplicadoError as e:
        raise HTTPException(status_code = 409, detail = str(e))
    except ReglaNegocioError as e:
        raise HTTPException(status_code = 400, detail = str(e))


@router.put("/", response_model = UserResponse)
def modificar_cliente(datos: ClienteCreate, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    """Mismo cuerpo que el alta: el cliente se busca por username y se le cambian contraseña y proveedor."""
    exigir_admin(user)
    service = UserService(UserRepository(db), SupplierRepository(db))
    try:
        return service.modificar_cliente(datos.username, datos.password, datos.supplier_id)
    except UsuarioNoEncontradoError as e:
        raise HTTPException(status_code = 404, detail = str(e))
    except ReglaNegocioError as e:
        raise HTTPException(status_code = 400, detail = str(e))


@router.delete("/{username}", status_code = 204)
def desactivar_cliente(username: str, supplier_id: int, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    """Baja lógica del cliente. Se pide el proveedor para confirmar que es el usuario correcto."""
    exigir_admin(user)
    service = UserService(UserRepository(db), SupplierRepository(db))
    try:
        service.desactivar_cliente(username, supplier_id)
    except UsuarioNoEncontradoError as e:
        raise HTTPException(status_code = 404, detail = str(e))
    except ReglaNegocioError as e:
        raise HTTPException(status_code = 400, detail = str(e))



# --- Empleados: solo el admin los da de alta, les cambia la contraseña y los da de baja ---
# Se declaran con /empleados para no chocar con las rutas de clientes

@router.get("/empleados", response_model = list[UserResponse])
def listar_empleados(db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    return UserService(UserRepository(db), SupplierRepository(db)).listar_empleados()


@router.post("/empleados", response_model = UserResponse, status_code = 201)
def crear_empleado(datos: EmpleadoCreate, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    try:
        return UserService(UserRepository(db), SupplierRepository(db)).crear_empleado(datos.username, datos.password)
    except UsuarioDuplicadoError as e:
        raise HTTPException(status_code = 409, detail = str(e))


@router.put("/empleados", response_model = UserResponse)
def modificar_empleado(datos: EmpleadoCreate, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    """Mismo cuerpo que el alta: cambia la contraseña y, si estaba dado de baja, lo reactiva."""
    exigir_admin(user)
    try:
        return UserService(UserRepository(db), SupplierRepository(db)).modificar_empleado(datos.username, datos.password)
    except UsuarioNoEncontradoError as e:
        raise HTTPException(status_code = 404, detail = str(e))
    except ReglaNegocioError as e:
        raise HTTPException(status_code = 400, detail = str(e))


@router.delete("/empleados/{username}", status_code = 204)
def desactivar_empleado(username: str, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    """Baja lógica del empleado: corta su sesión en el próximo pedido."""
    exigir_admin(user)
    try:
        UserService(UserRepository(db), SupplierRepository(db)).desactivar_empleado(username)
    except UsuarioNoEncontradoError as e:
        raise HTTPException(status_code = 404, detail = str(e))
    except ReglaNegocioError as e:
        raise HTTPException(status_code = 400, detail = str(e))
