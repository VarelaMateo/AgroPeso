"""Un cliente puede ver las pesadas de varias empresas, y solo de esas."""
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import select

from config.database import get_db
from main import app
from middleware.security import get_current_user
from models.suppliers import Supplier
from models.ticket_model import TicketDB
from models.user_model import Rol, UserSupplierDB, UsuarioActual
from repository.backup_repository import BackupRepository
from repository.user_repository import UserRepository
from schemas.user_schema import ClienteCreate, ClienteUpdate
from services.backup_service import BackupService

client = TestClient(app)
ADMIN = UsuarioActual(username="admin_test", rol=Rol.ADMIN)
JUAN = {"username": "juan_varias_test", "password": "clave123"}


def teardown_function():
    app.dependency_overrides.clear()
    client.cookies.clear()


@pytest.fixture
def empresas(session):
    """Tres empresas con una pesada cada una (netos 1000, 2000 y 3000)."""
    filas = [Supplier(name=f"ZZ Empresa {n}") for n in (1, 2, 3)]
    session.add_all(filas)
    session.commit()
    for n, empresa in enumerate(filas, start=1):
        session.add(TicketDB(chofer=f"Chofer {n}", peso_tara=1000, peso_bruto=1000 + n * 1000, peso_neto=n * 1000,
                             estado="cerrado", supplier_id=empresa.id))
    session.commit()
    return [e.id for e in filas]


def como_admin(session):
    app.dependency_overrides[get_current_user] = lambda: ADMIN
    app.dependency_overrides[get_db] = lambda: session


def entrar_como_juan():
    """Desde acá vale el token real, no el usuario simulado."""
    app.dependency_overrides.pop(get_current_user, None)
    assert client.post("/auth/login", data=JUAN).status_code == 200


def alta(session, ids):
    como_admin(session)
    r = client.post("/users/", json={**JUAN, "supplier_ids": ids})
    assert r.status_code == 201
    return r.json()


def test_ve_las_pesadas_de_sus_empresas_y_de_ninguna_otra(session, empresas):
    uno, dos, tres = empresas
    assert alta(session, [dos, uno, uno])["supplier_ids"] == [uno, dos]  # sin repetidos
    entrar_como_juan()

    assert {t["supplier_id"] for t in client.get("/tickets/").json()} == {uno, dos}
    assert client.get("/tickets/resumen").json()["neto_cerrado"] == 3000
    assert {s["id"] for s in client.get("/suppliers/").json()} == {uno, dos}


def test_filtra_por_una_empresa_propia_y_una_ajena_no_devuelve_nada(session, empresas):
    uno, dos, tres = empresas
    alta(session, [uno, dos])
    entrar_como_juan()

    assert [t["supplier_id"] for t in client.get(f"/tickets/?supplier_id={dos}").json()] == [dos]
    assert client.get(f"/tickets/?supplier_id={tres}").json() == []
    assert client.get(f"/tickets/resumen?supplier_id={tres}").json()["cantidad"] == 0
    assert client.get("/tickets/?buscar=ZZ Empresa 3").json() == []


def test_filtra_por_varias_empresas_y_descarta_las_ajenas(session, empresas):
    uno, dos, tres = empresas
    alta(session, [uno, dos])
    entrar_como_juan()

    ambas = f"supplier_id={uno}&supplier_id={dos}"
    assert {t["supplier_id"] for t in client.get(f"/tickets/?{ambas}").json()} == {uno, dos}
    assert client.get(f"/tickets/resumen?{ambas}").json()["neto_cerrado"] == 3000
    con_ajena = f"supplier_id={dos}&supplier_id={tres}"
    assert {t["supplier_id"] for t in client.get(f"/tickets/?{con_ajena}").json()} == {dos}
    assert client.get(f"/tickets/resumen?{con_ajena}").json()["neto_cerrado"] == 2000

    como_admin(session)  # el admin sí ve las dos, y no la que no pidió
    assert {t["supplier_id"] for t in client.get(f"/tickets/?{con_ajena}").json()} == {dos, tres}


def test_ticket_ajeno_por_id_responde_404(session, empresas):
    uno, dos, tres = empresas
    alta(session, [uno, dos])
    ids = {t.supplier_id: t.id for t in session.scalars(select(TicketDB).where(TicketDB.supplier_id.in_(empresas)))}
    entrar_como_juan()

    assert client.get(f"/tickets/{ids[dos]}").status_code == 200
    assert client.get(f"/tickets/{ids[tres]}").status_code == 404


def test_agregar_y_sacar_empresas_vale_en_el_momento_y_conserva_la_clave(session, empresas):
    uno, dos, tres = empresas
    alta(session, [uno, dos])
    r = client.put("/users/", json={"username": JUAN["username"], "supplier_ids": [dos, tres]})
    assert r.status_code == 200 and r.json()["supplier_ids"] == [dos, tres]
    entrar_como_juan()  # con la clave de siempre
    assert {t["supplier_id"] for t in client.get("/tickets/").json()} == {dos, tres}

    como_admin(session)
    assert client.put("/users/", json={"username": JUAN["username"], "supplier_ids": [tres]}).status_code == 200
    app.dependency_overrides.pop(get_current_user)  # misma sesión de Juan, sin volver a entrar
    assert {t["supplier_id"] for t in client.get("/tickets/").json()} == {tres}


def test_empresa_inexistente_no_cambia_nada(session, empresas):
    uno, dos, _ = empresas
    alta(session, [uno, dos])
    r = client.put("/users/", json={"username": JUAN["username"], "supplier_ids": [uno, 999999]})
    assert r.status_code == 400
    assert UserRepository(session).get_user_by_username(JUAN["username"]).supplier_ids == [uno, dos]


def test_cliente_no_puede_agregarse_empresas(session, empresas):
    alta(session, empresas[:1])
    entrar_como_juan()
    assert client.put("/users/", json={"username": JUAN["username"], "supplier_ids": empresas}).status_code == 403


def test_no_se_borra_un_proveedor_que_algun_cliente_ve(session):
    libre = Supplier(name="ZZ Sin pesadas")
    session.add(libre)
    session.commit()
    alta(session, [libre.id])
    assert client.delete(f"/suppliers/{libre.id}").status_code == 409


def test_cliente_sin_empresas_no_ve_nada(session, empresas):
    app.dependency_overrides[get_db] = lambda: session
    app.dependency_overrides[get_current_user] = lambda: UsuarioActual(username="c", rol=Rol.CLIENTE)
    assert client.get("/tickets/").json() == []
    assert client.get("/tickets/resumen").json()["cantidad"] == 0
    assert client.get("/suppliers/").json() == []


def test_backup_incluye_las_empresas_de_cada_cliente(session, empresas):
    alta(session, empresas[:2])
    sql = BackupService(BackupRepository(session)).generar_sql()
    assert sql.count("INSERT INTO user_suppliers") >= 2
    assert sql.index("INSERT INTO users") < sql.index("INSERT INTO user_suppliers")


@pytest.mark.parametrize("ids", [[], [0], [-1], ["x"], None])
def test_lista_de_empresas_invalida(ids):
    for esquema in (ClienteCreate, ClienteUpdate):
        with pytest.raises(ValidationError):
            esquema(username="juan", password="clave123", supplier_ids=ids)


def test_contrasena_obligatoria_en_el_alta_y_opcional_al_modificar():
    with pytest.raises(ValidationError):
        ClienteCreate(username="juan", supplier_ids=[1])
    assert ClienteUpdate(username="juan", supplier_ids=[1]).password is None
    for mala in ("corta", "ñ" * 37, "juanperez"):
        with pytest.raises(ValidationError):
            ClienteUpdate(username="juanperez", supplier_ids=[1], password=mala)
