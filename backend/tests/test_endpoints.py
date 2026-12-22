from datetime import date, timedelta

from fastapi.testclient import TestClient

from config.database import get_db
from main import app
from middleware.security import get_current_user
from models.user_model import Rol, UsuarioActual
from repository.user_repository import UserRepository
from utils.hora_local import hoy

client = TestClient(app)

TICKET = {"chofer": "Ivan Derio", "peso_tara": 15160, "supplier_id": 1}
CLIENTE = {"username": "cliente_api_test", "password": "clave123", "supplier_ids": [1]}


ADMIN_SIN_BD = UsuarioActual(username="admin_test", rol=Rol.ADMIN)


def como(usuario):
    app.dependency_overrides[get_current_user] = lambda: usuario


def teardown_function():
    app.dependency_overrides.clear()


def test_sin_token_responde_401():
    assert client.get("/tickets/").status_code == 401
    assert client.post("/tickets/", json=TICKET).status_code == 401
    assert client.get("/suppliers/").status_code == 401
    assert client.get("/products/").status_code == 401
    assert client.post("/products/", json={"name": "Soja"}).status_code == 401
    assert client.post("/users/", json=CLIENTE).status_code == 401
    assert client.put("/tickets/1", json=TICKET).status_code == 401


def test_token_invalido_responde_401():
    r = client.get("/tickets/", headers={"Authorization": "Bearer abc"})
    assert r.status_code == 401


def test_cliente_no_puede_crear_ticket():
    como(UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[1]))
    assert client.post("/tickets/", json=TICKET).status_code == 403


def test_cliente_no_puede_cerrar_ticket():
    como(UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[1]))
    assert client.patch("/tickets/1/cerrar", json={"peso_bruto": 48260}).status_code == 403


def test_cliente_no_puede_editar_ticket():
    como(UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[1]))
    assert client.put("/tickets/1", json=TICKET).status_code == 403


def test_editar_ticket_no_acepta_campos_extra():
    como(ADMIN_SIN_BD)
    assert client.put("/tickets/1", json={**TICKET, "peso_neto": 5}).status_code == 422


def test_cliente_no_puede_crear_proveedor():
    como(UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[1]))
    assert client.post("/suppliers/", json={"name": "Berg"}).status_code == 403


def test_cliente_no_puede_crear_usuarios():
    como(UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[1]))
    assert client.post("/users/", json=CLIENTE).status_code == 403
    assert client.put("/users/", json=CLIENTE).status_code == 403
    assert client.delete("/users/berg").status_code == 403


def test_alta_de_cliente_no_acepta_rol():
    como(ADMIN_SIN_BD)
    assert client.post("/users/", json={**CLIENTE, "rol": "admin"}).status_code == 422


def test_cliente_no_puede_crear_producto():
    como(UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[1]))
    assert client.post("/products/", json={"name": "Soja"}).status_code == 403


# --- Validaciones de proveedores (base real, se deshace con rollback) ---

ADMIN = UsuarioActual(username="admin_test", rol=Rol.ADMIN)


def usar_sesion(session):
    app.dependency_overrides[get_db] = lambda: session


def test_proveedor_duplicado_responde_409(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    r = client.post("/suppliers/", json={"name": "PROVEEDOR DE PRUEBA"})
    assert r.status_code == 409
    assert "Ya existe" in r.json()["detail"]


def test_ticket_con_proveedor_inexistente_responde_400(session):
    como(ADMIN)
    usar_sesion(session)
    r = client.post("/tickets/", json={**TICKET, "supplier_id": 999999})
    assert r.status_code == 400
    assert "proveedor" in r.json()["detail"]


def test_ticket_con_proveedor_existente_responde_201(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    r = client.post("/tickets/", json={**TICKET, "supplier_id": proveedor.id})
    assert r.status_code == 201
    assert r.json()["estado"] == "abierto"


def test_admin_edita_cuit_y_telefono_del_proveedor(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    r = client.patch(f"/suppliers/{proveedor.id}/contacto", json={"cuit": "20-12345678-9", "telefono": "341 555-1234"})
    assert r.status_code == 200
    assert (r.json()["cuit"], r.json()["telefono"]) == ("20123456789", "341 555-1234")
    listado = next(p for p in client.get("/suppliers/").json() if p["id"] == proveedor.id)
    assert listado["cuit"] == "20123456789"
    r = client.patch(f"/suppliers/{proveedor.id}/contacto", json={"cuit": None, "telefono": ""})
    assert (r.json()["cuit"], r.json()["telefono"]) == (None, None)


def test_contacto_del_proveedor_errores(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    otro = client.post("/suppliers/", json={"name": "Otro con CUIT"}).json()
    client.patch(f"/suppliers/{otro['id']}/contacto", json={"cuit": "20123456789"})
    assert client.patch(f"/suppliers/{proveedor.id}/contacto", json={"cuit": "20123456789"}).status_code == 409
    assert client.patch(f"/suppliers/{proveedor.id}/contacto", json={"cuit": "123"}).status_code == 422
    assert client.patch("/suppliers/999999/contacto", json={}).status_code == 404


# --- Productos (base real, se deshace con rollback) ---

def test_admin_crea_y_lista_productos(session):
    como(ADMIN)
    usar_sesion(session)
    r = client.post("/products/", json={"name": "  Maiz Test  "})
    assert r.status_code == 201
    assert r.json()["name"] == "Maiz Test"
    assert "Maiz Test" in [p["name"] for p in client.get("/products/").json()]


def test_cliente_puede_listar_productos(session, producto):
    como(UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[1]))
    usar_sesion(session)
    r = client.get("/products/")
    assert r.status_code == 200
    assert producto.id in [p["id"] for p in r.json()]


def test_producto_duplicado_responde_409(session, producto):
    como(ADMIN)
    usar_sesion(session)
    r = client.post("/products/", json={"name": "PRODUCTO DE PRUEBA"})
    assert r.status_code == 409
    assert "Ya existe" in r.json()["detail"]


def test_ticket_con_producto_inexistente_responde_400(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    r = client.post("/tickets/", json={**TICKET, "supplier_id": proveedor.id, "product_id": 999999})
    assert r.status_code == 400
    assert "producto" in r.json()["detail"]


def test_ticket_con_producto_existente_responde_201(session, proveedor, producto):
    como(ADMIN)
    usar_sesion(session)
    r = client.post("/tickets/", json={**TICKET, "supplier_id": proveedor.id, "product_id": producto.id})
    assert r.status_code == 201
    assert r.json()["product_id"] == producto.id


# --- Alta de clientes (base real, se deshace con rollback) ---

def test_admin_crea_cliente_y_el_cliente_puede_loguearse(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    r = client.post("/users/", json={**CLIENTE, "supplier_ids": [proveedor.id]})
    assert r.status_code == 201
    cuerpo = r.json()
    assert cuerpo["rol"] == "cliente"
    assert cuerpo["supplier_ids"] == [proveedor.id]
    assert "password" not in cuerpo and "password_hash" not in cuerpo

    login = client.post("/auth/login", data={"username": CLIENTE["username"], "password": CLIENTE["password"]})
    assert login.status_code == 200


def test_usuario_duplicado_responde_409(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    datos = {**CLIENTE, "supplier_ids": [proveedor.id]}
    assert client.post("/users/", json=datos).status_code == 201
    r = client.post("/users/", json={**datos, "username": CLIENTE["username"].upper()})
    assert r.status_code == 409


def test_cliente_con_proveedor_inexistente_responde_400(session):
    como(ADMIN)
    usar_sesion(session)
    r = client.post("/users/", json={**CLIENTE, "supplier_ids": [999999]})
    assert r.status_code == 400
    assert "proveedor" in r.json()["detail"]


def test_admin_modifica_clave_de_cliente_existente(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    datos = {**CLIENTE, "supplier_ids": [proveedor.id]}
    assert client.post("/users/", json=datos).status_code == 201
    r = client.put("/users/", json={**datos, "password": "otraclave9"})
    assert r.status_code == 200
    assert "password_hash" not in r.json()

    vieja = client.post("/auth/login", data={"username": CLIENTE["username"], "password": CLIENTE["password"]})
    nueva = client.post("/auth/login", data={"username": CLIENTE["username"], "password": "otraclave9"})
    assert vieja.status_code == 401 and nueva.status_code == 200


def test_modificar_cliente_inexistente_responde_404(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    r = client.put("/users/", json={**CLIENTE, "username": "no_existe_test", "supplier_ids": [proveedor.id]})
    assert r.status_code == 404


def test_admin_desactiva_cliente_y_queda_en_la_base(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    assert client.post("/users/", json={**CLIENTE, "supplier_ids": [proveedor.id]}).status_code == 201

    r = client.delete(f"/users/{CLIENTE['username']}")
    assert r.status_code == 204

    desactivado = UserRepository(session).get_user_by_username(CLIENTE["username"])
    assert desactivado is not None and desactivado.activo is False


def test_cliente_desactivado_no_entra_y_modificar_lo_reactiva(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    datos = {**CLIENTE, "supplier_ids": [proveedor.id]}
    credenciales = {"username": CLIENTE["username"], "password": CLIENTE["password"]}
    assert client.post("/users/", json=datos).status_code == 201
    assert client.delete(f"/users/{CLIENTE['username']}").status_code == 204

    assert client.post("/auth/login", data=credenciales).status_code == 401
    assert client.put("/users/", json=datos).status_code == 200
    assert client.post("/auth/login", data=credenciales).status_code == 200


def test_desactivar_cliente_inexistente_responde_404(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    assert client.delete(f"/users/no_existe_test").status_code == 404


# --- Edición de tickets (base real, se deshace con rollback) ---

def crear_ticket_api(proveedor, **extra):
    r = client.post("/tickets/", json={**TICKET, "supplier_id": proveedor.id, **extra})
    assert r.status_code == 201
    return r.json()


def test_editar_ticket_abierto_responde_200(session, proveedor, producto):
    como(ADMIN)
    usar_sesion(session)
    ticket = crear_ticket_api(proveedor)
    r = client.put(f"/tickets/{ticket['id']}", json={
        "chofer": "  Juan Perez  ", "patente": "AB123CD", "peso_tara": 15000,
        "supplier_id": proveedor.id, "product_id": producto.id})
    assert r.status_code == 200
    cuerpo = r.json()
    assert cuerpo["chofer"] == "Juan Perez"
    assert (cuerpo["patente"], cuerpo["peso_tara"], cuerpo["product_id"]) == ("AB123CD", 15000, producto.id)
    assert (cuerpo["estado"], cuerpo["peso_neto"]) == ("abierto", None)


def test_editar_ticket_cerrado_recalcula_neto_en_la_base(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    ticket = crear_ticket_api(proveedor, peso_bruto=48260)
    r = client.put(f"/tickets/{ticket['id']}", json={
        **TICKET, "supplier_id": proveedor.id, "peso_tara": 16000, "peso_bruto": 50000})
    assert r.status_code == 200
    assert (r.json()["estado"], r.json()["peso_neto"]) == ("cerrado", 34000)
    assert client.get(f"/tickets/{ticket['id']}").json()["peso_neto"] == 34000


def test_editar_con_bruto_menor_a_la_tara_responde_400(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    ticket = crear_ticket_api(proveedor, peso_bruto=48260)
    r = client.put(f"/tickets/{ticket['id']}", json={**TICKET, "supplier_id": proveedor.id, "peso_bruto": 15160})
    assert r.status_code == 400
    assert "bruto" in r.json()["detail"]


def test_editar_ticket_inexistente_responde_404(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    r = client.put("/tickets/999999", json={**TICKET, "supplier_id": proveedor.id})
    assert r.status_code == 404


def test_editar_con_proveedor_o_producto_inexistente_responde_404(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    ticket = crear_ticket_api(proveedor)
    r = client.put(f"/tickets/{ticket['id']}", json={**TICKET, "supplier_id": 999999})
    assert r.status_code == 404
    assert "proveedor" in r.json()["detail"]
    r = client.put(f"/tickets/{ticket['id']}", json={**TICKET, "supplier_id": proveedor.id, "product_id": 999999})
    assert r.status_code == 404
    assert "producto" in r.json()["detail"]


def test_editar_deja_registro_de_cambios_con_usuario_y_valores_anteriores(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    ticket = crear_ticket_api(proveedor, peso_bruto=48260)
    assert client.get(f"/tickets/{ticket['id']}/cambios").json() == []
    r = client.put(f"/tickets/{ticket['id']}", json={
        **TICKET, "supplier_id": proveedor.id, "fecha": ticket["fecha"], "hora": ticket["hora"],
        "peso_bruto": 47000, "patente": "AB123CD"})
    assert r.status_code == 200
    cambios = client.get(f"/tickets/{ticket['id']}/cambios").json()
    assert {(c["campo"], c["antes"], c["despues"]) for c in cambios} == {
        ("peso_bruto", "48260", "47000"), ("patente", None, "AB123CD")}
    assert {c["usuario"] for c in cambios} == {"admin_test"}


def test_cambios_de_ticket_solo_admin_y_404(session):
    como(UsuarioActual(username="cliente_test", rol=Rol.CLIENTE, supplier_ids=[1]))
    assert client.get("/tickets/1/cambios").status_code == 403
    como(ADMIN)
    usar_sesion(session)
    assert client.get("/tickets/999999/cambios").status_code == 404


# --- Fecha del ticket (base real, se deshace con rollback) ---

def test_crear_ticket_con_fecha_vieja_responde_201(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    ticket = crear_ticket_api(proveedor, fecha="2025-03-10")
    assert ticket["fecha"] == "2025-03-10"


def test_crear_ticket_sin_fecha_usa_la_de_hoy(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    assert crear_ticket_api(proveedor)["fecha"] == hoy().isoformat()


def test_crear_ticket_con_fecha_futura_responde_400(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    manana = (hoy() + timedelta(days=1)).isoformat()
    r = client.post("/tickets/", json={**TICKET, "supplier_id": proveedor.id, "fecha": manana})
    assert r.status_code == 400
    assert "fecha" in r.json()["detail"]


def test_editar_fecha_del_ticket(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    ticket = crear_ticket_api(proveedor)
    r = client.put(f"/tickets/{ticket['id']}", json={**TICKET, "supplier_id": proveedor.id, "fecha": "2025-03-10"})
    assert r.status_code == 200
    assert client.get(f"/tickets/{ticket['id']}").json()["fecha"] == "2025-03-10"


def test_crear_ticket_guarda_la_hora_y_editar_sin_hora_la_conserva(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    ticket = crear_ticket_api(proveedor, fecha="2025-03-10", hora="08:30")
    assert ticket["hora"] == "08:30:00"
    r = client.put(f"/tickets/{ticket['id']}", json={**TICKET, "supplier_id": proveedor.id})
    assert r.json()["hora"] == "08:30:00"
    r = client.put(f"/tickets/{ticket['id']}", json={**TICKET, "supplier_id": proveedor.id, "hora": "14:05"})
    assert r.json()["hora"] == "14:05:00"



# --- Facturación (base real, se deshace con rollback) ---

def test_ticket_nuevo_se_crea_sin_facturar(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    assert crear_ticket_api(proveedor, peso_bruto=48260)["facturado"] is False


def test_numero_de_ticket_repetido_responde_409(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    datos = {**TICKET, "supplier_id": proveedor.id, "numero_ticket": 987654321}
    assert client.post("/tickets/", json=datos).status_code == 201
    r = client.post("/tickets/", json=datos)
    assert r.status_code == 409
    assert "987654321" in r.json()["detail"]


def test_editar_numero_de_ticket_y_repetido_responde_409(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    client.post("/tickets/", json={**TICKET, "supplier_id": proveedor.id, "numero_ticket": 555})
    otro = client.post("/tickets/", json={**TICKET, "supplier_id": proveedor.id}).json()
    edicion = {**TICKET, "supplier_id": proveedor.id}
    r = client.put(f"/tickets/{otro['id']}", json={**edicion, "numero_ticket": 556})
    assert r.status_code == 200 and r.json()["numero_ticket"] == 556
    assert client.put(f"/tickets/{otro['id']}", json={**edicion, "numero_ticket": 555}).status_code == 409


def test_filtro_numero_usa_el_propio_o_el_interno(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    propio = client.post("/tickets/", json={**TICKET, "supplier_id": proveedor.id, "numero_ticket": 777777}).json()
    sin_numero = client.post("/tickets/", json={**TICKET, "supplier_id": proveedor.id}).json()
    assert [t["id"] for t in client.get("/tickets/?numero=777777").json()] == [propio["id"]]
    assert sin_numero["id"] in [t["id"] for t in client.get(f"/tickets/?numero={sin_numero['id']}").json()]
    assert propio["id"] not in [t["id"] for t in client.get(f"/tickets/?numero={propio['id']}").json()]


def test_nombre_empresa_es_publico(monkeypatch):
    app.dependency_overrides.clear()
    monkeypatch.setenv("NOMBRE_EMPRESA", "Báscula Berg")
    assert client.get("/config").json() == {"nombre_empresa": "Báscula Berg"}
    monkeypatch.delenv("NOMBRE_EMPRESA")
    assert client.get("/config").json() == {"nombre_empresa": "AgroPeso"}


def test_dar_de_baja_corta_la_sesion_abierta(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    assert client.post("/users/", json={**CLIENTE, "supplier_ids": [proveedor.id]}).status_code == 201
    token = client.post("/auth/login", data={"username": CLIENTE["username"],
                                             "password": CLIENTE["password"]}).json()["access_token"]
    del app.dependency_overrides[get_current_user]  # desde acá vale el token real
    cabecera = {"Authorization": f"Bearer {token}"}
    assert client.get("/tickets/", headers=cabecera).status_code == 200

    repo = UserRepository(session)
    cliente = repo.get_user_by_username(CLIENTE["username"])
    cliente.activo = False
    repo.update_user(cliente)
    assert client.get("/tickets/", headers=cabecera).status_code == 401  # el token no venció, pero ya no entra


def test_cliente_no_puede_listar_usuarios_ni_editar_proveedores_o_productos():
    como(UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[1]))
    assert client.get("/users/").status_code == 403
    assert client.put("/suppliers/1", json={"name": "x"}).status_code == 403
    assert client.patch("/suppliers/1/contacto", json={"telefono": "341"}).status_code == 403
    assert client.delete("/suppliers/1").status_code == 403
    assert client.put("/products/1", json={"name": "x"}).status_code == 403
    assert client.delete("/products/1").status_code == 403


# --- Filtros, paginación y resumen de tickets ---

def test_cliente_solo_ve_el_resumen_y_la_pagina_de_su_proveedor(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    propio = crear_ticket_api(proveedor, fecha="2020-02-10")
    otro_proveedor = client.post("/suppliers/", json={"name": "Otro proveedor test"}).json()
    assert client.post("/tickets/", json={**TICKET, "supplier_id": otro_proveedor["id"], "fecha": "2020-02-10"}).status_code == 201

    como(UsuarioActual(username="cliente_test", rol=Rol.CLIENTE, supplier_ids=[proveedor.id]))
    filtros = "desde=2020-02-01&hasta=2020-02-28"
    assert [t["id"] for t in client.get(f"/tickets/?{filtros}&limit=10").json()] == [propio["id"]]
    assert client.get(f"/tickets/resumen?{filtros}").json() == {"cantidad": 1, "cerrados": 0, "abiertos": 1, "neto_cerrado": 0}
    ajeno = f"{filtros}&supplier_id={otro_proveedor['id']}"  # pide una empresa que no es suya: no encuentra nada
    assert client.get(f"/tickets/?{ajeno}").json() == []
    assert client.get(f"/tickets/resumen?{ajeno}").json()["cantidad"] == 0


def test_limit_fuera_de_rango_responde_422():
    como(ADMIN_SIN_BD)
    assert client.get("/tickets/?limit=0").status_code == 422
    assert client.get("/tickets/?limit=501").status_code == 422
    assert client.get("/tickets/?offset=-1").status_code == 422


def test_cambiar_password_sin_token_responde_401():
    assert client.put("/auth/password", json={"actual": "a", "nueva": "clave_nueva"}).status_code == 401


def test_cambiar_password_valida_el_cuerpo():
    como(UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[1]))
    assert client.put("/auth/password", json={"actual": "a", "nueva": "corta"}).status_code == 422
    assert client.put("/auth/password", json={"actual": "a", "nueva": "clave_nueva", "x": 1}).status_code == 422


def test_editar_ticket_facturado_responde_409_y_no_cambia_nada(session, proveedor):
    from models.ticket_model import TicketDB
    como(ADMIN)
    usar_sesion(session)
    ticket = crear_ticket_api(proveedor, peso_bruto=48260)
    session.get(TicketDB, ticket["id"]).facturado = True
    session.commit()
    r = client.put(f"/tickets/{ticket['id']}", json={**TICKET, "supplier_id": proveedor.id, "peso_bruto": 50000})
    assert r.status_code == 409
    assert "anular la factura" in r.json()["detail"]
    assert client.get(f"/tickets/{ticket['id']}").json()["peso_bruto"] == 48260


# --- Anulación de tickets ---

def test_cliente_no_puede_anular_ticket():
    como(UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[1]))
    assert client.patch("/tickets/1/anular", json={"motivo": "error"}).status_code == 403


def test_anular_ticket_no_suma_no_se_factura_ni_se_edita(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    valido = crear_ticket_api(proveedor, peso_bruto=48260, fecha="2020-03-10")
    erroneo = crear_ticket_api(proveedor, peso_bruto=30000, fecha="2020-03-10")

    assert client.patch(f"/tickets/{erroneo['id']}/anular", json={"motivo": "x"}).status_code == 422  # motivo corto
    r = client.patch(f"/tickets/{erroneo['id']}/anular", json={"motivo": "Pesada duplicada"})
    assert r.status_code == 200
    anulado = r.json()
    assert (anulado["estado"], anulado["motivo_anulacion"], anulado["anulado_por"]) == ("anulado", "Pesada duplicada", "admin_test")
    assert anulado["anulado_en"] is not None

    filtros = f"desde=2020-03-01&hasta=2020-03-31&supplier_id={proveedor.id}"
    assert client.get(f"/tickets/resumen?{filtros}").json() == {
        "cantidad": 1, "cerrados": 1, "abiertos": 0, "neto_cerrado": valido["peso_neto"]}
    assert len(client.get(f"/tickets/?{filtros}").json()) == 2  # sigue en la base: nunca se borra

    factura = client.post("/facturas/", json={"numero_factura": "A-ANUL-1", "supplier_id": proveedor.id,
                                              "fecha_factura": "2020-04-01", "total": 1000,
                                              "ticket_ids": [valido["id"], erroneo["id"]]})
    assert factura.status_code == 409, factura.text  # la anulada no se factura
    factura = client.post("/facturas/", json={"numero_factura": "A-ANUL-1", "supplier_id": proveedor.id,
                                              "fecha_factura": "2020-04-01", "total": 1000,
                                              "ticket_ids": [valido["id"]]})
    assert factura.status_code == 201, factura.text
    assert factura.json()["cantidad_tickets"] == 1
    assert client.get(f"/tickets/{erroneo['id']}").json()["facturado"] is False

    assert client.patch(f"/tickets/{erroneo['id']}/anular", json={"motivo": "otra vez"}).status_code == 400
    assert client.put(f"/tickets/{erroneo['id']}", json={**TICKET, "supplier_id": proveedor.id, "peso_bruto": 50000}).status_code == 400
    assert client.patch(f"/tickets/{valido['id']}/anular", json={"motivo": "ya facturado"}).status_code == 409

    cambios = {c["campo"]: c for c in client.get(f"/tickets/{erroneo['id']}/cambios").json()}
    assert (cambios["estado"]["antes"], cambios["estado"]["despues"]) == ("cerrado", "anulado")
    assert cambios["motivo_anulacion"]["despues"] == "Pesada duplicada"


def test_cliente_ve_el_motivo_pero_no_quien_anulo(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    ticket = crear_ticket_api(proveedor, peso_bruto=48260, fecha="2020-03-10")
    client.patch(f"/tickets/{ticket['id']}/anular", json={"motivo": "Pesada duplicada"})

    como(UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[proveedor.id]))
    for visto in (client.get(f"/tickets/{ticket['id']}").json(), client.get("/tickets/").json()[0]):
        assert (visto["motivo_anulacion"], visto["anulado_por"]) == ("Pesada duplicada", None)


# --- MejorasVentas-014: el empleado carga y cierra tickets, nada más ---

from fastapi import HTTPException
import pytest

from middleware.security import exigir_operador

EMPLEADO = UsuarioActual(username="empleado_test", rol=Rol.EMPLEADO)


@pytest.mark.parametrize("rol", [Rol.ADMIN, Rol.EMPLEADO])
def test_exigir_operador_deja_pasar_a_admin_y_empleado(rol):
    exigir_operador(UsuarioActual(username="x", rol=rol))


def test_exigir_operador_rechaza_al_cliente():
    with pytest.raises(HTTPException) as e:
        exigir_operador(UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[1]))
    assert e.value.status_code == 403


def test_empleado_crea_y_cierra_ticket(session, proveedor):
    como(EMPLEADO)
    usar_sesion(session)
    r = client.post("/tickets/", json={**TICKET, "supplier_id": proveedor.id})
    assert r.status_code == 201
    r = client.patch(f"/tickets/{r.json()['id']}/cerrar", json={"peso_bruto": 48260})
    assert r.status_code == 200
    assert r.json()["estado"] == "cerrado"
    assert client.get("/tickets/").status_code == 200


def test_empleado_no_puede_lo_que_es_solo_del_admin():
    como(EMPLEADO)
    assert client.get("/facturas/").status_code == 403
    assert client.put("/suppliers/1", json={"name": "Berg"}).status_code == 403
    assert client.patch("/suppliers/1/contacto", json={"telefono": "341"}).status_code == 403
    assert client.delete("/suppliers/1").status_code == 403
    assert client.put("/products/1", json={"name": "Soja"}).status_code == 403
    assert client.delete("/products/1").status_code == 403
    assert client.get("/users/").status_code == 403
    assert client.post("/users/", json=CLIENTE).status_code == 403
    assert client.get("/backup/descargar").status_code == 403


# --- MejorasVentas-015: el empleado no cambia su propia contraseña ---

def test_empleado_no_puede_cambiar_su_contrasena():
    como(EMPLEADO)
    r = client.put("/auth/password", json={"actual": "clave123", "nueva": "otraclave1"})
    assert r.status_code == 403


# --- MejorasVentas-016: alta de empleados (base real, se deshace con rollback) ---

EMPLEADO_NUEVO = {"username": "empleado_api_test", "password": "clave123"}


def test_admin_crea_lista_modifica_da_de_baja_y_reactiva_empleado(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    credenciales = {"username": EMPLEADO_NUEVO["username"], "password": "otraclave9"}

    r = client.post("/users/empleados", json=EMPLEADO_NUEVO)
    assert r.status_code == 201
    assert r.json()["rol"] == "empleado" and r.json()["supplier_ids"] == []
    assert client.post("/users/empleados", json=EMPLEADO_NUEVO).status_code == 409
    assert EMPLEADO_NUEVO["username"] in [u["username"] for u in client.get("/users/empleados").json()]
    assert EMPLEADO_NUEVO["username"] not in [u["username"] for u in client.get("/users/").json()]

    assert client.put("/users/empleados", json={**EMPLEADO_NUEVO, "password": "otraclave9"}).status_code == 200
    assert client.post("/auth/login", data=credenciales).status_code == 200

    assert client.delete(f"/users/empleados/{EMPLEADO_NUEVO['username']}").status_code == 204
    assert client.post("/auth/login", data=credenciales).status_code == 401
    assert client.put("/users/empleados", json={**EMPLEADO_NUEVO, "password": "otraclave9"}).status_code == 200
    assert client.post("/auth/login", data=credenciales).status_code == 200


def test_empleados_inexistentes_o_de_otro_rol(session, proveedor):
    como(ADMIN)
    usar_sesion(session)
    assert client.delete("/users/empleados/no_existe_test").status_code == 404
    assert client.put("/users/empleados", json={**EMPLEADO_NUEVO, "username": "no_existe_test"}).status_code == 404
    assert client.post("/users/", json={**CLIENTE, "supplier_ids": [proveedor.id]}).status_code == 201
    assert client.delete(f"/users/empleados/{CLIENTE['username']}").status_code == 400
    assert client.post("/users/empleados", json={**EMPLEADO_NUEVO, "supplier_id": proveedor.id}).status_code == 422


def test_solo_el_admin_maneja_empleados():
    for usuario in (EMPLEADO, UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[1])):
        como(usuario)
        assert client.get("/users/empleados").status_code == 403
        assert client.post("/users/empleados", json=EMPLEADO_NUEVO).status_code == 403
        assert client.put("/users/empleados", json=EMPLEADO_NUEVO).status_code == 403
        assert client.delete("/users/empleados/x").status_code == 403


# --- El empleado también edita y anula tickets (queda su usuario en la auditoría) y agrega proveedores y productos ---

def test_empleado_edita_y_anula_ticket_y_queda_registrado(session, proveedor):
    como(EMPLEADO)
    usar_sesion(session)
    ticket = crear_ticket_api(proveedor, peso_bruto=48260)
    r = client.put(f"/tickets/{ticket['id']}", json={
        **TICKET, "supplier_id": proveedor.id, "fecha": ticket["fecha"], "hora": ticket["hora"], "peso_bruto": 47000})
    assert r.status_code == 200
    cambios = client.get(f"/tickets/{ticket['id']}/cambios").json()
    assert [(c["campo"], c["usuario"]) for c in cambios] == [("peso_bruto", "empleado_test")]

    r = client.patch(f"/tickets/{ticket['id']}/anular", json={"motivo": "Pesada duplicada"})
    assert r.status_code == 200
    assert (r.json()["estado"], r.json()["anulado_por"]) == ("anulado", "empleado_test")


def test_empleado_agrega_proveedor_y_producto(session):
    como(EMPLEADO)
    usar_sesion(session)
    assert client.post("/suppliers/", json={"name": "Proveedor del empleado"}).status_code == 201
    assert client.post("/products/", json={"name": "Producto del empleado"}).status_code == 201
