import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from config.database import get_db
from main import app
from middleware.security import get_current_user
from models.user_model import Rol, UsuarioActual
from schemas.gasto_schema import GastoCreate, GastoPagoUpdate

client = TestClient(app)

ADMIN = UsuarioActual(username="admin_test", rol=Rol.ADMIN)
CLIENTE = UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[1])
EMPLEADO = UsuarioActual(username="e", rol=Rol.EMPLEADO)
GASTO = {"fecha": "2026-12-05", "categoria": "Luz", "monto": 185000.5}


def como(usuario):
    app.dependency_overrides[get_current_user] = lambda: usuario


def admin_con_base(session):
    como(ADMIN)
    app.dependency_overrides[get_db] = lambda: session


def teardown_function():
    app.dependency_overrides.clear()


# --- Esquema ---

def test_solo_fecha_categoria_y_monto_son_obligatorios():
    g = GastoCreate(**GASTO)
    assert (g.categoria, float(g.monto), g.pagado, g.periodo, g.numero_factura) == ("Luz", 185000.5, False, None, None)
    for falta in GASTO:
        with pytest.raises(ValidationError):
            GastoCreate(**{k: v for k, v in GASTO.items() if k != falta})


def test_textos_vacios_quedan_en_none_y_se_recortan():
    g = GastoCreate(**GASTO, descripcion="  ", periodo="", numero_factura="", vencimiento="", metodo_pago="")
    assert (g.descripcion, g.periodo, g.numero_factura, g.vencimiento, g.metodo_pago) == (None, None, None, None, None)
    assert GastoCreate(**{**GASTO, "categoria": "  Sueldos "}).categoria == "Sueldos"


@pytest.mark.parametrize("periodo", ["2026-13", "2026-1", "11/2026", "2026-00"])
def test_periodo_invalido(periodo):
    with pytest.raises(ValidationError):
        GastoCreate(**GASTO, periodo=periodo)


@pytest.mark.parametrize("monto", [0, -5, 10_000_000_000])
def test_monto_invalido(monto):
    with pytest.raises(ValidationError):
        GastoCreate(**{**GASTO, "monto": monto})


def test_pagado_exige_metodo_y_pendiente_no_lo_guarda():
    with pytest.raises(ValidationError, match="método de pago"):
        GastoCreate(**GASTO, pagado=True)
    with pytest.raises(ValidationError):
        GastoCreate(**GASTO, pagado=True, metodo_pago="Bitcoin")
    assert GastoCreate(**GASTO, pagado=False, metodo_pago="Efectivo").metodo_pago is None
    assert GastoPagoUpdate(pagado=False, metodo_pago="Cheque").metodo_pago is None
    with pytest.raises(ValidationError):
        GastoPagoUpdate(pagado=True)


def test_rechaza_campos_extra():
    with pytest.raises(ValidationError):
        GastoCreate(**GASTO, proveedor="EPE")


# --- Seguridad (sin base) ---

def test_sin_token_responde_401():
    assert client.get("/gastos/").status_code == 401
    assert client.post("/gastos/", json=GASTO).status_code == 401


@pytest.mark.parametrize("usuario", [CLIENTE, EMPLEADO])
def test_cliente_y_empleado_reciben_403(usuario):
    como(usuario)
    assert client.get("/gastos/").status_code == 403
    assert client.post("/gastos/", json=GASTO).status_code == 403
    assert client.put("/gastos/1", json=GASTO).status_code == 403
    assert client.patch("/gastos/1/pago", json={"pagado": True, "metodo_pago": "Efectivo"}).status_code == 403
    assert client.delete("/gastos/1").status_code == 403


# --- Con base real (rollback al terminar) ---

def test_crear_listar_editar_pagar_y_borrar(session):
    admin_con_base(session)
    r = client.post("/gastos/", json={**GASTO, "periodo": "2026-11", "vencimiento": "2026-12-20"})
    assert r.status_code == 201
    gasto = r.json()
    assert gasto["monto"] == 185000.5 and gasto["pagado"] is False and gasto["metodo_pago"] is None
    assert gasto["periodo"] == "2026-11" and gasto["vencimiento"] == "2026-12-20"

    otro = client.post("/gastos/", json={**GASTO, "fecha": "2026-12-10", "categoria": "Combustible"}).json()
    ids = [g["id"] for g in client.get("/gastos/").json()]
    assert ids.index(otro["id"]) < ids.index(gasto["id"])  # el más nuevo primero

    r = client.put(f"/gastos/{gasto['id']}", json={**GASTO, "monto": 190000, "numero_factura": "0003-1"})
    assert r.status_code == 200
    assert (r.json()["monto"], r.json()["numero_factura"], r.json()["periodo"]) == (190000, "0003-1", None)

    r = client.patch(f"/gastos/{gasto['id']}/pago", json={"pagado": True, "metodo_pago": "Transferencia"})
    assert (r.json()["pagado"], r.json()["metodo_pago"], r.json()["monto"]) == (True, "Transferencia", 190000)
    r = client.patch(f"/gastos/{gasto['id']}/pago", json={"pagado": False, "metodo_pago": "Transferencia"})
    assert (r.json()["pagado"], r.json()["metodo_pago"]) == (False, None)

    assert client.delete(f"/gastos/{gasto['id']}").status_code == 204
    assert gasto["id"] not in [g["id"] for g in client.get("/gastos/").json()]


def test_gasto_inexistente_responde_404(session):
    admin_con_base(session)
    assert client.put("/gastos/999999", json=GASTO).status_code == 404
    assert client.patch("/gastos/999999/pago", json={"pagado": True, "metodo_pago": "Efectivo"}).status_code == 404
    assert client.delete("/gastos/999999").status_code == 404
