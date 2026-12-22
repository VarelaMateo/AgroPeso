"""El cliente pide cambiar una pesada de empresa o hace una consulta; el admin la resuelve."""
import pytest
from fastapi.testclient import TestClient

from config.database import get_db
from main import app
from middleware.security import get_current_user
from models.suppliers import Supplier
from models.ticket_model import TicketDB
from models.user_model import Rol, UsuarioActual
from repository.backup_repository import BackupRepository
from services.backup_service import BackupService

client = TestClient(app)
ADMIN = UsuarioActual(username="admin_test", rol=Rol.ADMIN)
EMPLEADO = UsuarioActual(username="empleado_test", rol=Rol.EMPLEADO)


def teardown_function():
    app.dependency_overrides.clear()


def como(user):
    app.dependency_overrides[get_current_user] = lambda: user


@pytest.fixture
def datos(session):
    """Tres empresas con una pesada cada una; Juan ve las dos primeras."""
    app.dependency_overrides[get_db] = lambda: session
    empresas = [Supplier(name=f"ZZ Empresa {n}") for n in (1, 2, 3)]
    session.add_all(empresas)
    session.commit()
    tickets = [TicketDB(chofer="Ivan", patente="AB123CD", peso_tara=1000, peso_bruto=3000, peso_neto=2000,
                        estado="cerrado", supplier_id=e.id) for e in empresas]
    session.add_all(tickets)
    session.commit()
    juan = UsuarioActual(username="juan_test", rol=Rol.CLIENTE, supplier_ids=[empresas[0].id, empresas[1].id])
    como(juan)
    return [e.id for e in empresas], tickets, juan


def pedir_cambio(ticket_id, supplier_id, **extra):
    return client.post("/solicitudes/", json={"ticket_id": ticket_id, "tipo": "cambio_empresa",
                                              "supplier_id": supplier_id, **extra})


def consultar(ticket_id, mensaje="¿Está bien el peso?"):
    return client.post("/solicitudes/", json={"ticket_id": ticket_id, "tipo": "consulta", "mensaje": mensaje})


def resolver(solicitud_id, **datos):
    como(ADMIN)
    return client.patch(f"/solicitudes/{solicitud_id}", json=datos)


def test_aprobar_cambia_la_empresa_y_queda_en_el_historial(session, datos):
    (uno, dos, _), (t, *_), juan = datos
    r = pedir_cambio(t.id, dos, mensaje="  Era de la otra  ")
    assert r.status_code == 201 and r.json()["mensaje"] == "Era de la otra"
    session.refresh(t)
    assert t.supplier_id == uno  # pedirlo no cambia nada

    como(ADMIN)
    pendiente = next(s for s in client.get("/solicitudes/pendientes").json() if s["id"] == r.json()["id"])
    assert (pendiente["usuario"], pendiente["ticket"]["id"], pendiente["supplier_id"]) == ("juan_test", t.id, dos)

    assert resolver(r.json()["id"], estado="aprobada").json()["ticket"]["supplier_id"] == dos
    session.refresh(t)
    assert (t.supplier_id, t.chofer, t.peso_neto, t.estado) == (dos, "Ivan", 2000, "cerrado")
    cambios = client.get(f"/tickets/{t.id}/cambios").json()
    assert [(c["usuario"], c["campo"], c["antes"], c["despues"]) for c in cambios] == \
        [("admin_test", "supplier_id", str(uno), str(dos))]
    assert r.json()["id"] not in [s["id"] for s in client.get("/solicitudes/pendientes").json()]
    assert resolver(r.json()["id"], estado="rechazada").status_code == 409  # ya resuelta


def test_rechazar_no_toca_la_pesada_y_el_cliente_ve_el_motivo_pero_no_quien(session, datos):
    (uno, dos, _), (t, *_), juan = datos
    sid = pedir_cambio(t.id, dos).json()["id"]
    assert resolver(sid, estado="rechazada", respuesta="El remito dice la primera").status_code == 200
    session.refresh(t)
    assert t.supplier_id == uno
    como(juan)
    mia = client.get("/solicitudes/mias").json()[0]
    assert (mia["estado"], mia["respuesta"]) == ("rechazada", "El remito dice la primera")
    assert not {"usuario", "resuelta_por", "ticket"} & mia.keys()
    assert pedir_cambio(t.id, dos).status_code == 201  # resuelta: se puede volver a pedir


def test_consulta_se_responde_y_solo_la_ve_quien_la_mando(datos):
    (uno, *_), (t, *_), juan = datos
    sid = consultar(t.id).json()["id"]
    assert resolver(sid, estado="aprobada").status_code == 400
    assert resolver(sid, estado="respondida").status_code == 422  # sin texto
    assert resolver(sid, estado="respondida", respuesta="Sí").status_code == 200
    como(juan)
    assert client.get("/solicitudes/mias").json()[0]["respuesta"] == "Sí"
    como(UsuarioActual(username="otro_test", rol=Rol.CLIENTE, supplier_ids=[uno]))
    assert client.get("/solicitudes/mias").json() == []


def test_un_cambio_no_se_responde_como_consulta(datos):
    (_, dos, _), (t, *_), _ = datos
    assert resolver(pedir_cambio(t.id, dos).json()["id"], estado="respondida", respuesta="x").status_code == 400


def test_no_se_repite_mientras_este_pendiente(datos):
    (_, dos, _), (t, *_), _ = datos
    assert consultar(t.id).status_code == 201
    assert consultar(t.id).status_code == 409
    assert pedir_cambio(t.id, dos).status_code == 201  # otro tipo: va aparte


def test_solo_pesadas_y_empresas_propias(datos):
    (uno, dos, tres), (propio, _, ajeno), _ = datos
    assert consultar(ajeno.id).status_code == 404
    assert pedir_cambio(ajeno.id, uno).status_code == 404
    assert consultar(99999999).status_code == 404
    assert pedir_cambio(propio.id, tres).status_code == 400
    assert pedir_cambio(propio.id, uno).status_code == 400  # ya es de esa


def test_facturada_o_anulada_solo_admite_consulta(session, datos):
    (_, dos, _), (facturada, anulada, _), _ = datos
    facturada.facturado = True
    anulada.estado = "anulado"
    session.commit()
    assert pedir_cambio(facturada.id, dos).status_code == 409
    assert pedir_cambio(anulada.id, datos[0][0]).status_code == 400
    assert consultar(facturada.id).status_code == consultar(anulada.id).status_code == 201


def test_si_se_facturo_despues_del_pedido_no_se_aprueba_y_sigue_pendiente(session, datos):
    (uno, dos, _), (t, *_), _ = datos
    sid = pedir_cambio(t.id, dos).json()["id"]
    t.facturado = True
    session.commit()
    assert resolver(sid, estado="aprobada").status_code == 409
    assert sid in [s["id"] for s in client.get("/solicitudes/pendientes").json()]
    session.refresh(t)
    assert t.supplier_id == uno
    assert resolver(sid, estado="rechazada").status_code == 200


def test_permisos(datos):
    (_, dos, _), (t, *_), juan = datos
    sid = consultar(t.id).json()["id"]
    cuerpo = {"estado": "respondida", "respuesta": "x"}
    for user in (juan, EMPLEADO):
        como(user)
        assert client.get("/solicitudes/pendientes").status_code == 403
        assert client.patch(f"/solicitudes/{sid}", json=cuerpo).status_code == 403
    for user in (ADMIN, EMPLEADO):
        como(user)
        assert consultar(t.id).status_code == 403
        assert client.get("/solicitudes/mias").status_code == 403
    assert resolver(99999999, **cuerpo).status_code == 404
    app.dependency_overrides.pop(get_current_user)
    assert client.get("/solicitudes/pendientes").status_code == 401


@pytest.mark.parametrize("cuerpo", [
    {"tipo": "cambio_empresa"}, {"tipo": "consulta"}, {"tipo": "consulta", "mensaje": "   "},
    {"tipo": "consulta", "mensaje": "x" * 501}, {"tipo": "consulta", "mensaje": "x", "supplier_id": 1},
    {"tipo": "otra", "mensaje": "x"}, {"tipo": "consulta", "mensaje": "x", "estado": "aprobada"},
])
def test_datos_invalidos(datos, cuerpo):
    assert client.post("/solicitudes/", json={"ticket_id": datos[1][0].id, **cuerpo}).status_code == 422


def test_backup_y_borrado_de_la_empresa_pedida(session, datos):
    (_, dos, _), (t, segundo, _), _ = datos
    pedir_cambio(t.id, dos, mensaje="ZZ mensaje")
    sql = BackupService(BackupRepository(session)).generar_sql()
    assert sql.index("INSERT INTO tickets") < sql.index("INSERT INTO ticket_solicitudes") < sql.index("'ZZ mensaje'") + 1
    session.delete(segundo)  # la empresa pedida queda sin pesadas, pero la solicitud la nombra
    session.commit()
    como(ADMIN)
    assert client.delete(f"/suppliers/{dos}").status_code == 409
