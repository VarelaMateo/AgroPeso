from getpass import getpass

from config.database import SessionLocal
from models.user_model import Rol, User
from repository.user_repository import UserRepository
from services.auth_service import get_password_hash

username = input("Usuario: ").strip()
password = getpass("Contraseña (mínimo 8 caracteres): ")

if not 3 <= len(username) <= 50:
    raise SystemExit("El usuario debe tener entre 3 y 50 caracteres")
if len(password) < 8:
    raise SystemExit("La contraseña debe tener al menos 8 caracteres")
if len(password.encode("utf-8")) > 72:
    raise SystemExit("La contraseña puede tener hasta 72 bytes (límite de bcrypt)")
if password.strip().lower() == username.lower():
    raise SystemExit("La contraseña no puede ser igual al usuario")
if getpass("Repetir contraseña: ") != password:
    raise SystemExit("Las contraseñas no coinciden")

session = SessionLocal()
try:
    repo = UserRepository(session)
    existente = repo.get_user_by_username(username)
    if existente is None:
        repo.create_user(User(username=username, password_hash=get_password_hash(password), rol=Rol.ADMIN))
        print("Usuario admin creado.")
    elif existente.rol != Rol.ADMIN:
        raise SystemExit(f"'{username}' es un cliente: su contraseña la cambia el admin desde la pantalla de clientes")
    elif input(f"El admin '{username}' ya existe. ¿Resetear su contraseña? (s/n): ").strip().lower() == "s":
        existente.password_hash = get_password_hash(password)
        existente.activo = True
        repo.update_user(existente)
        print("Contraseña del admin reseteada.")
    else:
        print("No se cambió nada.")
finally:
    session.close()
