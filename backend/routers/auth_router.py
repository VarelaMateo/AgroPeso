import threading
import time

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session

from config.database import get_db
from middleware.security import get_current_user
from models.user_model import UsuarioActual
from repository.supplier_repository import SupplierRepository
from repository.user_repository import UserRepository
from schemas.user_schema import CambioPassword
from services.auth_service import authenticate_user, create_access_token
from services.user_service import UserService
from utils.exceptions import ReglaNegocioError

router = APIRouter(prefix="/auth", tags=["auth"])

# Freno a la fuerza bruta: después de MAX_FALLIDOS errores para un usuario en VENTANA_SEGUNDOS, se bloquea
# ese usuario hasta que pase la ventana (aunque la contraseña sea correcta).
# shortcut: en memoria y por proceso; si la API corre con varias réplicas o workers, pasarlo a la base o a Redis.
MAX_FALLIDOS = 5
VENTANA_SEGUNDOS = 15 * 60
_fallidos: dict[str, list[float]] = {}
_candado = threading.Lock()


def _fallos_recientes(clave: str) -> list[float]:
    limite = time.monotonic() - VENTANA_SEGUNDOS
    recientes = [t for t in _fallidos.get(clave, []) if t > limite]
    _fallidos[clave] = recientes
    return recientes

@router.post("/login")
def login(form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    clave = form.username.strip().lower()
    with _candado:
        fallos = _fallos_recientes(clave)
        if len(fallos) >= MAX_FALLIDOS:
            espera = int(fallos[0] + VENTANA_SEGUNDOS - time.monotonic()) + 1
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Demasiados intentos fallidos. Probá de nuevo en {espera // 60 + 1} minutos",
                headers={"Retry-After": str(espera)},
            )

    user = authenticate_user(UserRepository(db), form.username, form.password)
    if user is None:
        with _candado:
            _fallos_recientes(clave).append(time.monotonic())
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuario o contrasenia incorrectos",
            headers={"WWW-Authenticate": "Bearer"}
        )

    with _candado:
        _fallidos.pop(clave, None)

    token = create_access_token(
        {"username": user.username,
         "rol": user.rol.value,
         "supplier_id": user.supplier_id}
    )

    return {"access_token": token, "token_type": "bearer"}


@router.put("/password", status_code=204)
def cambiar_password(datos: CambioPassword, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    """Cualquier usuario logueado cambia su propia contraseña. La actual cuenta en el mismo freno que el login."""
    clave = user.username.strip().lower()
    with _candado:
        if len(_fallos_recientes(clave)) >= MAX_FALLIDOS:
            raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                                detail="Demasiados intentos fallidos. Probá de nuevo más tarde")
    service = UserService(UserRepository(db), SupplierRepository(db))
    try:
        ok = service.cambiar_password(user.username, datos.actual, datos.nueva)
    except ReglaNegocioError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if not ok:
        with _candado:
            _fallos_recientes(clave).append(time.monotonic())
        raise HTTPException(status_code=400, detail="La contraseña actual es incorrecta")
    with _candado:
        _fallidos.pop(clave, None)
