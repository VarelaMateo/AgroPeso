from fastapi.testclient import TestClient

from config.database import get_db
from main import app
from middleware.security import get_current_user
from models.user_model import Rol, UsuarioActual

client = TestClient(app)

ADMIN = UsuarioActual(username="admin_test", rol=Rol.ADMIN)
CLIENTE = UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[1])
FACTURA = {"numero_factura": "TEST-0001", "fecha_factura": "2025-04-05", "ticket_ids": [1], "total": 1250000.5,
           "pagado": False}


def como(usuario):
    app.dependency_overrides[get_current_user] = lambda: usuario


def admin_con_base(session):
    como(ADMIN)
    app.dependency_overrides[get_db] = lambda: session


def teardown_function():
    app.dependency_overrides.clear()


def pesada(proveedor, fecha, bruto=48260):
    datos = {"chofer": "Ivan", "peso_tara": 15160, "supplier_id": proveedor.id, "fecha": fecha}
    if bruto is not None:
        datos["peso_bruto"] = bruto
    r = client.post("/tickets/", json=datos)
    assert r.status_code == 201
    return r.json()["id"]


def ticket(ticket_id):
    return client.get(f"/tickets/{ticket_id}").json()


def facturar(proveedor, *ticket_ids, **extra):
    """Factura a mano las pesadas elegidas (como los cuadraditos de facturas.html)."""
    return client.post("/facturas/", json={**FACTURA, "supplier_id": proveedor.id, "ticket_ids": list(ticket_ids), **extra})


# --- Seguridad y validación (sin base) ---

def test_sin_token_responde_401():
    assert client.get("/facturas/").status_code == 401
    assert client.post("/facturas/", json={**FACTURA, "supplier_id": 1}).status_code == 401


def test_cliente_recibe_403_en_todos_los_endpoints():
    como(CLIENTE)
    assert client.get("/facturas/").status_code == 403
    assert client.post("/facturas/", json={**FACTURA, "supplier_id": 1}).status_code == 403
    assert client.patch("/facturas/1/pago", json={"pagado": True, "metodo_pago": "Efectivo"}).status_code == 403
    assert client.patch("/facturas/1/anular", json={"motivo": "error"}).status_code == 403


def test_validaciones_de_entrada_responden_422():
    como(ADMIN)
    base = {**FACTURA, "supplier_id": 1}
    for invalido in [
        {"total": 0},                                      # total no positivo
        {"ticket_ids": []},                                # sin pesadas elegidas
        {"ticket_ids": [1, 1]},                            # pesada repetida
        {"ticket_ids": list(range(1, 1002))},              # demasiadas
        {"fecha_desde": "2025-03-01"},                     # el período lo calcula el servidor
        {"pagado": True},                                  # pagada sin método
        {"pagado": True, "metodo_pago": "Bitcoin"},        # método inválido
        {"facturado": True},                               # campo extra
    ]:
        assert client.post("/facturas/", json={**base, **invalido}).status_code == 422, invalido
    assert client.patch("/facturas/1/pago", json={"pagado": True}).status_code == 422


# --- Con base real (se deshace con rollback) ---

def test_factura_solo_las_pesadas_elegidas_y_el_periodo_sale_de_ellas(session, proveedor):
    """Ej.: 3 de octubre y 2 de diciembre; se eligen 1 de octubre (abierta) y las 2 de diciembre."""
    admin_con_base(session)
    oct_1 = pesada(proveedor, "2025-10-01")
    oct_2 = pesada(proveedor, "2025-10-15", bruto=None)  # abierta: se cobra aunque el camión no vuelva
    oct_3 = pesada(proveedor, "2025-10-20")
    dic_1 = pesada(proveedor, "2025-12-01")
    dic_2 = pesada(proveedor, "2025-12-20")

    r = facturar(proveedor, oct_2, dic_1, dic_2, pagado=True, metodo_pago="Transferencia")

    assert r.status_code == 201, r.text
    factura = r.json()
    assert (factura["cantidad_tickets"], factura["total"], factura["metodo_pago"]) == (3, 1250000.5, "Transferencia")
    assert (factura["fecha_desde"], factura["fecha_hasta"]) == ("2025-10-15", "2025-12-20")
    for t in (oct_2, dic_1, dic_2):
        assert (ticket(t)["facturado"], ticket(t)["factura_id"]) == (True, factura["id"])
    assert ticket(oct_2)["estado"] == "abierto"
    for t in (oct_1, oct_3):  # quedan para otra factura
        assert (ticket(t)["facturado"], ticket(t)["factura_id"]) == (False, None)
    assert facturar(proveedor, oct_1, oct_3, numero_factura="TEST-0002").json()["cantidad_tickets"] == 2


def test_pesada_de_otro_proveedor_o_inexistente_responde_400_y_no_guarda(session, proveedor):
    from models.suppliers import Supplier
    admin_con_base(session)
    otro = Supplier(name="Otro proveedor de prueba")
    session.add(otro)
    session.commit()
    propia = pesada(proveedor, "2025-03-10")
    ajena = pesada(otro, "2025-03-10")
    for ids in ([propia, ajena], [propia, 999999]):
        r = facturar(proveedor, *ids)
        assert r.status_code == 400, r.text
        assert "no son de ese proveedor" in r.json()["detail"]
    assert client.get(f"/facturas/?supplier_id={proveedor.id}").json() == []
    assert (ticket(propia)["facturado"], ticket(ajena)["facturado"]) == (False, False)


def test_abierta_facturada_se_puede_cerrar_si_el_camion_vuelve(session, proveedor):
    admin_con_base(session)
    abierta = pesada(proveedor, "2025-03-10", bruto=None)
    factura = facturar(proveedor, abierta).json()
    r = client.patch(f"/tickets/{abierta}/cerrar", json={"peso_bruto": 48260})
    assert r.status_code == 200, r.text
    assert (r.json()["estado"], r.json()["peso_neto"], r.json()["factura_id"]) == ("cerrado", 33100, factura["id"])


def test_factura_pendiente_no_guarda_metodo(session, proveedor):
    admin_con_base(session)
    r = facturar(proveedor, pesada(proveedor, "2025-03-10"), metodo_pago="Cheque")
    assert (r.json()["pagado"], r.json()["metodo_pago"]) == (False, None)


def test_numero_duplicado_responde_409(session, proveedor):
    admin_con_base(session)
    assert facturar(proveedor, pesada(proveedor, "2025-03-10")).status_code == 201
    assert facturar(proveedor, pesada(proveedor, "2025-05-10")).status_code == 409


def test_elegida_que_ya_no_se_puede_facturar_responde_409_y_no_guarda(session, proveedor):
    """Carrera: entre que se tildó y se generó la factura, una se anuló, otra se pagó y otra se facturó."""
    admin_con_base(session)
    libre = pesada(proveedor, "2025-03-09")
    anulada = pesada(proveedor, "2025-03-10")
    pagada = pesada(proveedor, "2025-03-11")
    facturada = pesada(proveedor, "2025-03-12")
    assert client.patch(f"/tickets/{anulada}/anular", json={"motivo": "cargada por error"}).status_code == 200
    assert client.patch(f"/tickets/{pagada}/pago", json={"pagado": True, "metodo_pago": "Efectivo", "monto": 1}).status_code == 200
    assert facturar(proveedor, facturada, numero_factura="TEST-0009").status_code == 201
    for otra in (anulada, pagada, facturada):
        r = facturar(proveedor, libre, otra)
        assert r.status_code == 409, r.text
        assert "recargá" in r.json()["detail"]
    assert ticket(libre)["facturado"] is False
    assert [f["numero_factura"] for f in client.get(f"/facturas/?supplier_id={proveedor.id}").json()] == ["TEST-0009"]


def test_proveedor_inexistente_responde_404(session):
    admin_con_base(session)
    assert client.post("/facturas/", json={**FACTURA, "supplier_id": 999999}).status_code == 404  # FACTURA trae ticket_ids


def test_registrar_pago_de_factura_pendiente(session, proveedor):
    admin_con_base(session)
    factura = facturar(proveedor, pesada(proveedor, "2025-03-10")).json()

    r = client.patch(f"/facturas/{factura['id']}/pago", json={"pagado": True, "metodo_pago": "E-Cheq"})

    assert r.status_code == 200
    assert (r.json()["pagado"], r.json()["metodo_pago"], r.json()["cantidad_tickets"]) == (True, "E-Cheq", 1)
    assert client.patch("/facturas/999999/pago", json={"pagado": True, "metodo_pago": "Efectivo"}).status_code == 404


def test_listar_filtra_por_proveedor(session, proveedor):
    admin_con_base(session)
    factura = facturar(proveedor, pesada(proveedor, "2025-03-10")).json()
    assert [f["id"] for f in client.get(f"/facturas/?supplier_id={proveedor.id}").json()] == [factura["id"]]
    assert factura["id"] in [f["id"] for f in client.get("/facturas/").json()]


def test_anular_factura_no_la_borra_y_libera_sus_pesadas(session, proveedor):
    admin_con_base(session)
    t = pesada(proveedor, "2025-03-10")
    factura = facturar(proveedor, t).json()

    assert client.patch(f"/facturas/{factura['id']}/anular", json={"motivo": "x"}).status_code == 422  # motivo corto
    r = client.patch(f"/facturas/{factura['id']}/anular", json={"motivo": "Total mal cargado"})
    assert r.status_code == 200, r.text
    anulada = r.json()
    assert (anulada["anulada"], anulada["motivo_anulacion"], anulada["anulado_por"]) == (True, "Total mal cargado", "admin_test")
    assert anulada["anulado_en"] is not None

    assert (ticket(t)["facturado"], ticket(t)["factura_id"]) == (False, None)
    assert [f["id"] for f in client.get(f"/facturas/?supplier_id={proveedor.id}").json()] == [factura["id"]]  # sigue guardada
    assert client.patch(f"/facturas/{factura['id']}/anular", json={"motivo": "otra vez"}).status_code == 400
    assert client.patch(f"/facturas/{factura['id']}/pago", json={"pagado": True, "metodo_pago": "Efectivo"}).status_code == 400
    assert client.patch("/facturas/999999/anular", json={"motivo": "no existe"}).status_code == 404

    # Las pesadas liberadas se facturan de nuevo con otro número (el anulado no se reutiliza)
    assert facturar(proveedor, t).status_code == 409
    nueva = facturar(proveedor, t, numero_factura="TEST-0002")
    assert nueva.status_code == 201 and ticket(t)["factura_id"] == nueva.json()["id"]
    assert ticket(t)["numero_factura"] == "TEST-0002"
    assert client.get(f"/tickets/?supplier_id={proveedor.id}").json()[0]["numero_factura"] == "TEST-0002"

def test_cliente_ve_solo_sus_facturas_vigentes_con_lo_que_debe_y_pago(session, proveedor):
    admin_con_base(session)
    assert client.get("/facturas/mias").status_code == 403  # el admin no tiene estado de cuenta
    for numero, dia in [("TEST-0001", "10"), ("TEST-0002", "11"), ("TEST-0003", "12")]:
        facturar(proveedor, pesada(proveedor, f"2025-03-{dia}"), numero_factura=numero, total=100.1)
    ids = {f["numero_factura"]: f["id"] for f in client.get(f"/facturas/?supplier_id={proveedor.id}").json()}
    client.patch(f"/facturas/{ids['TEST-0001']}/pago", json={"pagado": True, "metodo_pago": "Efectivo"})
    client.patch(f"/facturas/{ids['TEST-0003']}/anular", json={"motivo": "Total mal cargado"})

    como(UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[proveedor.id]))
    r = client.get("/facturas/mias")
    assert r.status_code == 200, r.text
    cuenta = r.json()
    assert sorted(f["numero_factura"] for f in cuenta["facturas"]) == ["TEST-0001", "TEST-0002"]
    assert (cuenta["total_pagado"], cuenta["total_adeudado"]) == (100.1, 100.1)
    como(UsuarioActual(username="otro", rol=Rol.CLIENTE, supplier_ids=[proveedor.id + 1000]))
    assert client.get("/facturas/mias").json() == {"facturas": [], "total_pagado": 0, "total_adeudado": 0}


def test_cliente_con_varias_empresas_ve_el_estado_de_cuenta_de_todas_o_de_una(session, proveedor):
    from models.suppliers import Supplier
    admin_con_base(session)
    segunda = Supplier(name="Segunda empresa de prueba")
    ajena = Supplier(name="Empresa ajena de prueba")
    session.add_all([segunda, ajena])
    session.commit()
    facturar(proveedor, pesada(proveedor, "2025-03-10"), numero_factura="TEST-0001", total=100)
    facturar(segunda, pesada(segunda, "2025-03-11"), numero_factura="TEST-0002", total=50)
    facturar(ajena, pesada(ajena, "2025-03-12"), numero_factura="TEST-0003", total=999)

    como(UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[proveedor.id, segunda.id]))
    todas = client.get("/facturas/mias").json()
    assert sorted(f["numero_factura"] for f in todas["facturas"]) == ["TEST-0001", "TEST-0002"]
    assert todas["total_adeudado"] == 150
    una = client.get(f"/facturas/mias?supplier_id={segunda.id}").json()
    assert [f["numero_factura"] for f in una["facturas"]] == ["TEST-0002"] and una["total_adeudado"] == 50
    # Pedir una empresa que no es suya no muestra nada
    assert client.get(f"/facturas/mias?supplier_id={ajena.id}").json()["facturas"] == []


# --- Pago por separado de una pesada sin facturar ---

def test_pago_de_pesada_valida_entrada_y_rol():
    como(CLIENTE)
    assert client.patch("/tickets/1/pago", json={"pagado": True, "metodo_pago": "Efectivo", "monto": 10}).status_code == 403
    como(ADMIN)
    for invalido in [{"pagado": True, "monto": 10}, {"pagado": True, "metodo_pago": "Efectivo"},
                     {"pagado": True, "metodo_pago": "Efectivo", "monto": 0}]:
        assert client.patch("/tickets/1/pago", json=invalido).status_code == 422, invalido


def test_pagar_pesada_sin_facturar_y_queda_fuera_de_la_factura(session, proveedor):
    admin_con_base(session)
    pagada = pesada(proveedor, "2025-03-10")
    otra = pesada(proveedor, "2025-03-11")

    r = client.patch(f"/tickets/{pagada}/pago", json={"pagado": True, "metodo_pago": "Efectivo", "monto": 150000.456})
    assert r.status_code == 200, r.text
    assert (r.json()["pagado"], r.json()["metodo_pago"], r.json()["monto_pagado"]) == (True, "Efectivo", 150000.46)

    assert facturar(proveedor, pagada, otra).status_code == 409  # la pagada ya no se factura
    factura = facturar(proveedor, otra).json()
    assert factura["cantidad_tickets"] == 1
    assert (ticket(pagada)["facturado"], ticket(otra)["factura_id"]) == (False, factura["id"])

    # Facturada: el pago es el de la factura completa
    assert client.patch(f"/tickets/{otra}/pago", json={"pagado": True, "metodo_pago": "Cheque", "monto": 1}).status_code == 409

    # Volver a pendiente borra método y monto
    r = client.patch(f"/tickets/{pagada}/pago", json={"pagado": False, "metodo_pago": "Efectivo", "monto": 5})
    assert (r.json()["pagado"], r.json()["metodo_pago"], r.json()["monto_pagado"]) == (False, None, None)


def test_se_paga_pesada_abierta_y_queda_fuera_de_la_factura(session, proveedor):
    admin_con_base(session)
    abierta = pesada(proveedor, "2025-03-10", bruto=None)
    otra = pesada(proveedor, "2025-03-11")
    r = client.patch(f"/tickets/{abierta}/pago", json={"pagado": True, "metodo_pago": "Efectivo", "monto": 10})
    assert r.status_code == 200, r.text
    assert (r.json()["estado"], r.json()["pagado"], r.json()["monto_pagado"]) == ("abierto", True, 10)
    factura = facturar(proveedor, otra).json()
    assert (ticket(abierta)["facturado"], ticket(otra)["factura_id"]) == (False, factura["id"])


def test_no_se_paga_pesada_anulada_ni_inexistente(session, proveedor):
    admin_con_base(session)
    anulada = pesada(proveedor, "2025-03-10")
    assert client.patch(f"/tickets/{anulada}/anular", json={"motivo": "cargada por error"}).status_code == 200
    pago = {"pagado": True, "metodo_pago": "Efectivo", "monto": 10}
    assert client.patch(f"/tickets/{anulada}/pago", json=pago).status_code == 400
    assert client.patch("/tickets/999999/pago", json=pago).status_code == 404


def test_editar_con_datos_viejos_no_desengancha_la_pesada_de_su_factura(session, proveedor):
    """Carrera: se lee el ticket, se genera la factura y recién después se guarda la edición."""
    from repository.ticket_repository import TicketRepository
    admin_con_base(session)
    ticket_id = pesada(proveedor, "2025-03-10")
    repo = TicketRepository(session)
    leido = repo.get_ticket_by_id(ticket_id)  # todavía sin facturar
    assert facturar(proveedor, ticket_id).status_code == 201
    leido.chofer = "Otro"
    repo.update_ticket(leido)
    guardado = ticket(ticket_id)
    assert guardado["facturado"] is True and guardado["factura_id"] is not None


def test_no_se_cambia_el_precio_de_una_pesada_facturada(session, proveedor):
    admin_con_base(session)
    t = pesada(proveedor, "2025-03-10")
    assert client.patch(f"/tickets/{t}/precio", json={"precio": 20000}).status_code == 200
    assert facturar(proveedor, t).status_code == 201

    r = client.patch(f"/tickets/{t}/precio", json={"precio": 1})
    assert r.status_code == 409
    assert "anular la factura" in r.json()["detail"]
    assert client.patch(f"/tickets/{t}/precio", json={"precio": None}).status_code == 409
    assert ticket(t)["precio"] == 20000
