import pytest
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError

from models.suppliers import SupplierEntity
from repository.supplier_repository import SupplierRepository
from schemas.supplier_schema import SupplierCreate, SupplierResponse
from services.supplier_service import SupplierService
from models.user_model import Rol, UsuarioActual
from utils.exceptions import ProveedorDuplicadoError


# --- Esquemas ---

def test_supplier_create_limpia_espacios():
    assert SupplierCreate(name="  Berg  ").name == "Berg"


@pytest.mark.parametrize("nombre", ["", "   "])
def test_supplier_create_rechaza_nombre_vacio(nombre):
    with pytest.raises(ValidationError):
        SupplierCreate(name=nombre)


def test_supplier_create_rechaza_campos_extra():
    with pytest.raises(ValidationError):
        SupplierCreate(name="Berg", id=5)


def test_supplier_response_desde_entidad():
    respuesta = SupplierResponse.model_validate(SupplierEntity(name="Berg", id=3))
    assert (respuesta.id, respuesta.name) == (3, "Berg")


# --- Servicio (repositorio en memoria) ---

class RepositorioEnMemoria:
    def __init__(self):
        self.proveedores = []

    def create_supplier(self, supplier):
        supplier.id = len(self.proveedores) + 1
        self.proveedores.append(supplier)
        return supplier

    def get_all_suppliers(self):
        return list(self.proveedores)

    def get_supplier_by_name(self, name):
        return next((s for s in self.proveedores if s.name.lower() == name.lower()), None)


def test_servicio_crea_y_lista_proveedores():
    service = SupplierService(RepositorioEnMemoria())
    creado = service.crear_proveedor(SupplierEntity(name="Berg"))
    admin = UsuarioActual(username="admin_test", rol=Rol.ADMIN)
    assert creado.id == 1
    assert service.obtener_todos_los_proveedores(admin) == [creado]

def test_cliente_solo_ve_su_proveedor():
    service = SupplierService(RepositorioEnMemoria())
    service.crear_proveedor(SupplierEntity(name="Berg"))
    service.crear_proveedor(SupplierEntity(name="Otro"))
    cliente = UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[1])
    visibles = service.obtener_todos_los_proveedores(cliente)
    assert [s.id for s in visibles] == [1]
    
@pytest.mark.parametrize("nombre", ["Berg", "BERG", "berg"])
def test_servicio_rechaza_proveedor_duplicado(nombre):
    service = SupplierService(RepositorioEnMemoria())
    service.crear_proveedor(SupplierEntity(name="Berg"))
    with pytest.raises(ProveedorDuplicadoError):
        service.crear_proveedor(SupplierEntity(name=nombre))
    admin = UsuarioActual(username="admin_test", rol=Rol.ADMIN)
    assert len(service.obtener_todos_los_proveedores(admin)) == 1

# --- Repositorio (base real, se deshace con rollback) ---

def test_repositorio_crea_y_lista(session):
    repo = SupplierRepository(session)
    creado = repo.create_supplier(SupplierEntity(name="Proveedor Test"))
    assert creado.id is not None
    assert creado in repo.get_all_suppliers()


def test_repositorio_busca_por_id(session, proveedor):
    repo = SupplierRepository(session)
    assert repo.get_supplier_by_id(proveedor.id).name == "Proveedor de prueba"
    assert repo.get_supplier_by_id(999999) is None


def test_repositorio_busca_por_nombre_sin_distinguir_mayusculas(session, proveedor):
    repo = SupplierRepository(session)
    assert repo.get_supplier_by_name("PROVEEDOR DE PRUEBA").id == proveedor.id
    assert repo.get_supplier_by_name("No existe") is None


class SesionQueChocaConUnique:
    """Simula que otra petición insertó el mismo nombre justo antes del commit."""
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
    with pytest.raises(ProveedorDuplicadoError):
        SupplierRepository(sesion).create_supplier(SupplierEntity(name="Berg"))
    assert sesion.hizo_rollback


# --- MejorasVentas-001: editar y borrar proveedores (base real, se deshace con rollback) ---

from models.ticket_model import TicketDB
from utils.exceptions import ReferenciaNoEncontradaError, ReglaNegocioError


def test_servicio_renombra_proveedor(session, proveedor):
    service = SupplierService(SupplierRepository(session))
    assert service.modificar_proveedor(proveedor.id, "Nombre corregido").name == "Nombre corregido"
    # Cambiar solo mayúsculas del mismo proveedor no es duplicado
    assert service.modificar_proveedor(proveedor.id, "NOMBRE CORREGIDO").name == "NOMBRE CORREGIDO"


def test_servicio_no_renombra_a_nombre_de_otro(session, proveedor):
    service = SupplierService(SupplierRepository(session))
    service.crear_proveedor(SupplierEntity(name="Otro proveedor"))
    with pytest.raises(ProveedorDuplicadoError):
        service.modificar_proveedor(proveedor.id, "otro proveedor")


def test_servicio_borra_proveedor_sin_uso(session, proveedor):
    service = SupplierService(SupplierRepository(session))
    service.eliminar_proveedor(proveedor.id)
    assert SupplierRepository(session).get_supplier_by_id(proveedor.id) is None
    with pytest.raises(ReferenciaNoEncontradaError):
        service.eliminar_proveedor(proveedor.id)


def test_servicio_no_borra_proveedor_con_tickets(session, proveedor):
    session.add(TicketDB(chofer="Chofer", peso_tara=1000, supplier_id=proveedor.id))
    session.commit()
    with pytest.raises(ReglaNegocioError):
        SupplierService(SupplierRepository(session)).eliminar_proveedor(proveedor.id)


# --- MejorasVentas-042: CUIT y teléfono del proveedor ---

from schemas.supplier_schema import SupplierContacto


@pytest.mark.parametrize("cuit", ["20-12345678-9", "20123456789", " 20 12345678 9 "])
def test_contacto_guarda_el_cuit_solo_con_numeros(cuit):
    assert SupplierContacto(cuit=cuit).cuit == "20123456789"


@pytest.mark.parametrize("cuit", ["2012345678", "201234567890", "20-1234A678-9"])
def test_contacto_rechaza_cuit_invalido(cuit):
    with pytest.raises(ValidationError):
        SupplierContacto(cuit=cuit)


@pytest.mark.parametrize("telefono", ["+54 9 (341) 555-1234", "3415551234"])
def test_contacto_acepta_telefonos(telefono):
    assert SupplierContacto(telefono=telefono).telefono == telefono


@pytest.mark.parametrize("telefono", ["llamar a Juan", "123456789012345678901", "---"])
def test_contacto_rechaza_telefono_invalido(telefono):
    with pytest.raises(ValidationError):
        SupplierContacto(telefono=telefono)


def test_contacto_vacio_borra_los_datos():
    datos = SupplierContacto(cuit="  ", telefono="")
    assert (datos.cuit, datos.telefono) == (None, None)


def test_servicio_guarda_edita_y_borra_el_contacto(session, proveedor):
    service = SupplierService(SupplierRepository(session))
    guardado = service.modificar_contacto(proveedor.id, "20123456789", "341 555-1234")
    assert (guardado.cuit, guardado.telefono) == ("20123456789", "341 555-1234")
    # Cambia el responsable: nuevo teléfono
    assert service.modificar_contacto(proveedor.id, "20123456789", "341 666-0000").telefono == "341 666-0000"
    borrado = service.modificar_contacto(proveedor.id, None, None)
    assert (borrado.cuit, borrado.telefono) == (None, None)
    # Renombrar no pierde los datos
    service.modificar_contacto(proveedor.id, "20123456789", "341 555-1234")
    assert service.modificar_proveedor(proveedor.id, "Nuevo nombre").cuit == "20123456789"


def test_servicio_no_repite_cuit_de_otro_proveedor(session, proveedor):
    service = SupplierService(SupplierRepository(session))
    otro = service.crear_proveedor(SupplierEntity(name="Otro proveedor"))
    service.modificar_contacto(otro.id, "20123456789", None)
    with pytest.raises(ProveedorDuplicadoError):
        service.modificar_contacto(proveedor.id, "20123456789", None)
    # Volver a guardar su propio CUIT no es duplicado
    assert service.modificar_contacto(otro.id, "20123456789", "341").telefono == "341"


def test_servicio_contacto_de_proveedor_inexistente(session):
    with pytest.raises(ReferenciaNoEncontradaError):
        SupplierService(SupplierRepository(session)).modificar_contacto(999999, None, None)
