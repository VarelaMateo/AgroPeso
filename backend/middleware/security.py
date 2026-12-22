import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

from config.database import get_db
from models.user_model import Rol, UsuarioActual
from repository.user_repository import UserRepository
from services.auth_service import decode_access_token

COOKIE_TOKEN = "access_token"
# auto_error=False: si no viene el header Authorization se busca la cookie que deja el login
oauth2_scheme = OAuth2PasswordBearer(tokenUrl = "/auth/login", auto_error = False)

def  get_current_user(request: Request, token: str | None = Depends(oauth2_scheme), db: Session = Depends(get_db)) -> UsuarioActual:
    no_autorizado = HTTPException(
        status_code = status.HTTP_401_UNAUTHORIZED,
        detail = "Token invalido o vencido",
        headers = {"WWW-Authenticate": "Bearer"}
    )
    token = token or request.cookies.get(COOKIE_TOKEN)
    if not token:
        raise no_autorizado
    try:
        username = decode_access_token(token)["username"]
    except (jwt.PyJWTError, KeyError, ValueError):
        raise no_autorizado from None
    # Se consulta la base en cada pedido: la baja de un cliente corta su sesión en el momento
    user = UserRepository(db).get_user_by_username(username)
    if user is None or not user.activo:
        raise no_autorizado
    return UsuarioActual(username = user.username, rol = user.rol, supplier_ids = user.supplier_ids)

def exigir_admin(user: UsuarioActual) -> None:
    if user.rol != Rol.ADMIN:
        raise HTTPException(
            status_code = status.HTTP_403_FORBIDDEN,
            detail = "No tienes permisos para esta accion",
        )   

def exigir_cliente(user: UsuarioActual) -> None:
    if user.rol != Rol.CLIENTE:
        raise HTTPException(
            status_code = status.HTTP_403_FORBIDDEN,
            detail = "No tienes permisos para esta accion",
        )

# Admin y empleado: cargar y cerrar tickets. Todo lo demás sigue siendo solo del admin (exigir_admin)
def exigir_operador(user: UsuarioActual) -> None:
    if user.rol not in (Rol.ADMIN, Rol.EMPLEADO):
        raise HTTPException(
            status_code = status.HTTP_403_FORBIDDEN,
            detail = "No tienes permisos para esta accion",
        )
