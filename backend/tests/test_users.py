import pytest
from pydantic import ValidationError

from models.user_model import Rol, User
from repository.user_repository import UserRepository
from schemas.user_schema import UserCreate


def test_crear_y_buscar_cliente(session, proveedor):
    repo = UserRepository(session)
    creado = repo.create_user(
        User(username="cliente_test", password_hash="hash-falso", rol=Rol.CLIENTE, supplier_id=proveedor.id)
    )
    assert creado.id is not None

    encontrado = repo.get_user_by_username("cliente_test")
    assert encontrado.rol == Rol.CLIENTE
    assert encontrado.supplier_id == proveedor.id


def test_crear_admin_sin_proveedor(session):
    repo = UserRepository(session)
    creado = repo.create_user(User(username="admin_test", password_hash="hash-falso", rol=Rol.ADMIN))
    assert creado.supplier_id is None


def test_usuario_inexistente_devuelve_none(session):
    assert UserRepository(session).get_user_by_username("nadie") is None


def test_cliente_sin_proveedor_es_invalido():
    with pytest.raises(ValidationError):
        UserCreate(username="berg1", password="secreto1", rol="cliente")


def test_admin_con_proveedor_es_invalido():
    with pytest.raises(ValidationError):
        UserCreate(username="admin", password="secreto1", rol="admin", supplier_id=1)


def test_empleado_con_proveedor_es_invalido():
    with pytest.raises(ValidationError):
        UserCreate(username="empleado1", password="secreto1", rol="empleado", supplier_id=1)


def test_empleado_sin_proveedor_es_valido():
    assert UserCreate(username="empleado1", password="secreto1", rol="empleado").rol == "empleado"


def test_rol_desconocido_es_invalido():
    with pytest.raises(ValidationError):
        UserCreate(username="x1x", password="secreto1", rol="superman")

# --- AGROPESO-024: alta de clientes ---

from sqlalchemy.exc import IntegrityError

from models.suppliers import SupplierEntity
from schemas.user_schema import ClienteCreate, EmpleadoCreate
from services.auth_service import verify_password
from repository.supplier_repository import SupplierRepository
from services.user_service import UserService
from utils.exceptions import ReglaNegocioError, UsuarioDuplicadoError, UsuarioNoEncontradoError


def test_cliente_create_recorta_usuario_pero_no_la_contrasena():
    datos = ClienteCreate(username="  berg  ", password=" clave1 ", supplier_id=1)
    assert datos.username == "berg"
    assert datos.password == " clave1 "


@pytest.mark.parametrize("cambios", [
    {"username": "ab"},              # usuario corto
    {"username": "   ab   "},        # corto después de recortar
    {"username": "x" * 51},          # usuario largo
    {"password": "12345"},           # contraseña corta
    {"password": "ñ" * 37},          # 74 bytes: supera el límite de bcrypt
    {"supplier_id": 0},              # proveedor inválido
    {"rol": "admin"},                # el rol no se puede enviar
])
def test_cliente_create_rechaza_datos_invalidos(cambios):
    datos = {"username": "berg", "password": "clave123", "supplier_id": 1, **cambios}
    with pytest.raises(ValidationError):
        ClienteCreate(**datos)


@pytest.mark.parametrize("cambios", [
    {"username": "ab"},                         # usuario corto
    {"password": "12345"},                      # contraseña corta
    {"password": "ñ" * 37},                     # supera el límite de bcrypt
    {"password": "juanperez"},                  # igual al usuario
    {"supplier_id": 1},                         # un empleado no tiene proveedor
    {"rol": "admin"},                           # el rol no se puede enviar
])
def test_empleado_create_rechaza_datos_invalidos(cambios):
    datos = {"username": "juanperez", "password": "clave123", **cambios}
    with pytest.raises(ValidationError):
        EmpleadoCreate(**datos)


def test_empleado_create_valido():
    datos = EmpleadoCreate(username="  juan  ", password="clave123")
    assert datos.username == "juan"


class UsuariosEnMemoria:
    def __init__(self):
        self.usuarios = []

    def get_user_by_username(self, username):
        return next((u for u in self.usuarios if u.username.lower() == username.lower()), None)

    def create_user(self, user):
        user.id = len(self.usuarios) + 1
        self.usuarios.append(user)
        return user

    def update_user(self, user):
        return user  # el servicio ya modificó el mismo objeto de la lista


    def get_employees(self):
        return [u for u in self.usuarios if u.rol == Rol.EMPLEADO]


class ProveedoresEnMemoria:
    def get_supplier_by_id(self, supplier_id):
        return SupplierEntity(name="Berg", id=1) if supplier_id == 1 else None


@pytest.fixture
def user_service():
    return UserService(UsuariosEnMemoria(), ProveedoresEnMemoria())


def test_servicio_crea_cliente_con_hash(user_service):
    creado = user_service.crear_cliente("berg", "clave123", 1)
    assert creado.rol == Rol.CLIENTE
    assert creado.supplier_id == 1
    assert creado.password_hash != "clave123"
    assert verify_password("clave123", creado.password_hash)


@pytest.mark.parametrize("nombre", ["berg", "BERG"])
def test_servicio_rechaza_usuario_duplicado(user_service, nombre):
    user_service.crear_cliente("berg", "clave123", 1)
    with pytest.raises(UsuarioDuplicadoError):
        user_service.crear_cliente(nombre, "otraclave", 1)


def test_servicio_rechaza_proveedor_inexistente(user_service):
    with pytest.raises(ReglaNegocioError, match="proveedor"):
        user_service.crear_cliente("berg", "clave123", 999)


def test_servicio_modifica_clave_y_proveedor_de_cliente(user_service):
    user_service.crear_cliente("berg", "clave123", 1)
    modificado = user_service.modificar_cliente("BERG", "nuevaclave", 1)
    assert verify_password("nuevaclave", modificado.password_hash)
    assert not verify_password("clave123", modificado.password_hash)


def test_servicio_no_modifica_usuario_inexistente(user_service):
    with pytest.raises(UsuarioNoEncontradoError):
        user_service.modificar_cliente("nadie", "clave123", 1)


def test_servicio_no_modifica_admin(user_service):
    user_service.repository.create_user(User(username="admin", password_hash="h", rol=Rol.ADMIN))
    with pytest.raises(ReglaNegocioError, match="cliente"):
        user_service.modificar_cliente("admin", "clave123", 1)


def test_servicio_desactiva_cliente(user_service):
    user_service.crear_cliente("berg", "clave123", 1)
    user_service.desactivar_cliente("BERG", 1)
    assert user_service.repository.get_user_by_username("berg").activo is False


def test_servicio_no_desactiva_si_el_proveedor_no_coincide(user_service):
    user_service.crear_cliente("berg", "clave123", 1)
    with pytest.raises(ReglaNegocioError, match="proveedor"):
        user_service.desactivar_cliente("berg", 2)
    assert user_service.repository.get_user_by_username("berg").activo is True


def test_servicio_no_desactiva_admin_ni_inexistente(user_service):
    user_service.repository.create_user(User(username="admin", password_hash="h", rol=Rol.ADMIN))
    with pytest.raises(ReglaNegocioError, match="cliente"):
        user_service.desactivar_cliente("admin", 1)
    with pytest.raises(UsuarioNoEncontradoError):
        user_service.desactivar_cliente("nadie", 1)


def test_servicio_modificar_reactiva_cliente_desactivado(user_service):
    user_service.crear_cliente("berg", "clave123", 1)
    user_service.desactivar_cliente("berg", 1)
    assert user_service.modificar_cliente("berg", "nuevaclave", 1).activo is True


class SesionQueChocaConUnique:
    def __init__(self):
        self.hizo_rollback = False

    def add(self, objeto):
        pass

    def commit(self):
        raise IntegrityError("INSERT", {}, Exception("Duplicate entry"))

    def rollback(self):
        self.hizo_rollback = True


def test_repositorio_traduce_integrity_error_a_duplicado():
    sesion = SesionQueChocaConUnique()
    with pytest.raises(UsuarioDuplicadoError):
        UserRepository(sesion).create_user(User(username="berg", password_hash="h", rol=Rol.CLIENTE, supplier_id=1))
    assert sesion.hizo_rollback


# --- MejorasVentas-001: lista de clientes ---

def test_repositorio_lista_solo_clientes(session, proveedor):
    repo = UserRepository(session)
    repo.create_user(User(username="zz_cliente_test", password_hash="h", rol=Rol.CLIENTE, supplier_id=proveedor.id))
    repo.create_user(User(username="zz_admin_test", password_hash="h", rol=Rol.ADMIN))
    nombres = [u.username for u in repo.get_clients()]
    assert "zz_cliente_test" in nombres
    assert "zz_admin_test" not in nombres


# --- MejorasVentas-005: cada usuario cambia su propia contraseña ---

def _servicio_con_cliente(session, proveedor):
    servicio = UserService(UserRepository(session), SupplierRepository(session))
    servicio.crear_cliente("cliente_clave", "clave_vieja", proveedor.id)
    return servicio


def test_cambiar_password_con_la_actual_correcta(session, proveedor):
    servicio = _servicio_con_cliente(session, proveedor)
    assert servicio.cambiar_password("cliente_clave", "clave_vieja", "clave_nueva") is True
    guardado = UserRepository(session).get_user_by_username("cliente_clave")
    assert verify_password("clave_nueva", guardado.password_hash)
    assert not verify_password("clave_vieja", guardado.password_hash)


def test_cambiar_password_con_la_actual_mal_no_cambia_nada(session, proveedor):
    servicio = _servicio_con_cliente(session, proveedor)
    assert servicio.cambiar_password("cliente_clave", "otra_cosa", "clave_nueva") is False
    guardado = UserRepository(session).get_user_by_username("cliente_clave")
    assert verify_password("clave_vieja", guardado.password_hash)


def test_cambiar_password_rechaza_igual_al_usuario_o_a_la_actual(session, proveedor):
    servicio = _servicio_con_cliente(session, proveedor)
    with pytest.raises(ReglaNegocioError):
        servicio.cambiar_password("cliente_clave", "clave_vieja", "Cliente_Clave")
    with pytest.raises(ReglaNegocioError):
        servicio.cambiar_password("cliente_clave", "clave_vieja", "clave_vieja")


# --- MejorasVentas-016: alta de empleados ---

def test_servicio_crea_empleado_sin_proveedor(user_service):
    creado = user_service.crear_empleado("juan", "clave123")
    assert creado.rol == Rol.EMPLEADO and creado.supplier_id is None
    assert verify_password("clave123", creado.password_hash)
    assert user_service.listar_empleados() == [creado]
    with pytest.raises(UsuarioDuplicadoError):
        user_service.crear_empleado("JUAN", "otraclave")


def test_servicio_baja_y_reactivacion_de_empleado(user_service):
    user_service.crear_empleado("juan", "clave123")
    user_service.desactivar_empleado("JUAN")
    assert user_service.repository.get_user_by_username("juan").activo is False
    reactivado = user_service.modificar_empleado("juan", "nuevaclave")
    assert reactivado.activo is True
    assert verify_password("nuevaclave", reactivado.password_hash)


def test_servicio_no_toca_como_empleado_a_otros_roles_ni_inexistentes(user_service):
    user_service.repository.create_user(User(username="admin", password_hash="h", rol=Rol.ADMIN))
    user_service.crear_cliente("berg", "clave123", 1)
    for nombre in ("admin", "berg"):
        with pytest.raises(ReglaNegocioError, match="empleado"):
            user_service.modificar_empleado(nombre, "clave123")
        with pytest.raises(ReglaNegocioError, match="empleado"):
            user_service.desactivar_empleado(nombre)
    with pytest.raises(UsuarioNoEncontradoError):
        user_service.desactivar_empleado("nadie")
