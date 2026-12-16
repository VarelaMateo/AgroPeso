import math
import os
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session

from config.database import get_db
from middleware.security import COOKIE_TOKEN, get_current_user
from models.user_model import Rol, UsuarioActual
from repository.supplier_repository import SupplierRepository
from repository.user_repository import UserRepository
from schemas.user_schema import CambioPassword
from services.auth_service import authenticate_user, create_access_token
from services.user_service import UserService
from utils.exceptions import ReglaNegocioError
from utils.hora_local import ahora

router = APIRouter(prefix="/auth", tags=["auth"])

# Freno a la fuerza bruta, guardado en la base (sobrevive reinicios y sirve con varios workers).
# Se cuenta por IP + usuario: desde otra IP nadie puede trabar la cuenta del admin.
# Después de MAX_FALLIDOS errores en VENTANA_SEGUNDOS no hay bloqueo duro sino un retardo que se duplica
# con cada fallo (30 s, 1 min, 2 min...) hasta un máximo de VENTANA_SEGUNDOS desde el último intento.
MAX_FALLIDOS = 5
VENTANA_SEGUNDOS = 15 * 60
RETARDO_INICIAL = 30


def _clave(request: Request, usuario: str) -> str:
    # Detrás de un proxy (Railway) la IP real llega solo si uvicorn confía en él: FORWARDED_ALLOW_IPS
    ip = request.client.host if request.client else "?"
    return f"{ip}|{usuario.strip().lower()[:50]}"


def _segundos_de_espera(fallos: list) -> int:
    """0 si puede intentar; si no, cuánto falta. `fallos` viene ordenado del más viejo al más nuevo."""
    if len(fallos) < MAX_FALLIDOS:
        return 0
    retardo = min(RETARDO_INICIAL * 2 ** (len(fallos) - MAX_FALLIDOS), VENTANA_SEGUNDOS)
    return max(0, math.ceil((fallos[-1] + timedelta(seconds=retardo) - ahora()).total_seconds()))


def _frenar_si_corresponde(repo: UserRepository, clave: str) -> None:
    espera = _segundos_de_espera(repo.fallos_desde(clave, ahora() - timedelta(seconds=VENTANA_SEGUNDOS)))
    if espera:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Demasiados intentos fallidos. Probá de nuevo en {math.ceil(espera / 60)} minuto(s)",
            headers={"Retry-After": str(espera)},
        )


def _registrar_fallo(repo: UserRepository, clave: str) -> None:
    momento = ahora()
    repo.registrar_fallo(clave, momento, momento - timedelta(seconds=VENTANA_SEGUNDOS))


@router.post("/login")
def login(request: Request, response: Response, form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    repo = UserRepository(db)
    clave = _clave(request, form.username)
    _frenar_si_corresponde(repo, clave)

    user = authenticate_user(repo, form.username, form.password)
    if user is None:
        _registrar_fallo(repo, clave)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuario o contrasenia incorrectos",
            headers={"WWW-Authenticate": "Bearer"}
        )

    repo.borrar_fallos(clave)

    token = create_access_token(
        {"username": user.username,
         "rol": user.rol.value,
         "supplier_id": user.supplier_id}
    )

    # Las pantallas usan la cookie: HttpOnly para que un script inyectado (XSS) no pueda leer el token.
    # El JSON sigue para /docs y otros clientes de la API, que mandan el header Authorization
    response.set_cookie(
        COOKIE_TOKEN, token,
        max_age=int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60")) * 60,
        httponly=True,
        secure=request.url.scheme == "https",  # en Railway llega https por el proxy (FORWARDED_ALLOW_IPS)
        samesite="strict",  # otro sitio no puede usar la sesión (CSRF)
    )
    return {"access_token": token, "token_type": "bearer"}


@router.post("/logout", status_code=204)
def logout(response: Response):
    # La cookie es HttpOnly: el navegador no la puede borrar desde JS
    response.delete_cookie(COOKIE_TOKEN, httponly=True, samesite="strict")


@router.put("/password", status_code=204)
def cambiar_password(request: Request, datos: CambioPassword, db: Session = Depends(get_db),
                     user: UsuarioActual = Depends(get_current_user)):
    """Cualquier usuario logueado cambia su propia contraseña. La actual cuenta en el mismo freno que el login."""
    # La clave del empleado la maneja el admin: esconder el botón no alcanza, se corta acá
    if user.rol == Rol.EMPLEADO:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Tu contraseña la cambia el administrador")
    repo = UserRepository(db)
    clave = _clave(request, user.username)
    _frenar_si_corresponde(repo, clave)
    service = UserService(repo, SupplierRepository(db))
    try:
        ok = service.cambiar_password(user.username, datos.actual, datos.nueva)
    except ReglaNegocioError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if not ok:
        _registrar_fallo(repo, clave)
        raise HTTPException(status_code=400, detail="La contraseña actual es incorrecta")
    repo.borrar_fallos(clave)
