from datetime import date, time

from fastapi.testclient import TestClient

from config.database import get_db
from main import app
from middleware.security import get_current_user
from models.user_model import Rol, UsuarioActual
from services.estadisticas_service import EstadisticasService

client = TestClient(app)


def teardown_function():
    app.dependency_overrides.clear()


TARIFA = {"normal": 17000.0, "mas_de_55": 25000.0, "mas_de_60": 35000.0, "hacienda": 21000.0}


def pesada(fecha, kg, proveedor="Agro SA", producto="Soja", hora=time(8, 30), facturado=False, pagado=False, monto=None,
           bruto=40000, precio=None, estado="cerrado"):
    return {"fecha": fecha, "hora": hora, "estado": estado, "peso_neto": kg, "proveedor": proveedor, "producto": producto,
            "facturado": facturado, "pagado": pagado, "monto_pagado": monto, "peso_bruto": bruto, "precio": precio}


class RepoFalso:
    def __init__(self, pesadas, facturas, gastos=()):
        self._pesadas, self._facturas, self._gastos = pesadas, facturas, list(gastos)

    def pesadas(self, anio):
        return self._pesadas

    def facturas(self, anio):
        return self._facturas

    def gastos(self, anio):
        return self._gastos

    def tarifas(self):
        return TARIFA

    def anios_con_datos(self):
        return [2026]


def resumen(pesadas=(), facturas=(), gastos=()):
    return EstadisticasService(RepoFalso(list(pesadas), list(facturas), gastos)).resumen(2026)


def gasto(fecha, monto, categoria="Luz", pagado=True):
    return {"fecha": fecha, "categoria": categoria, "monto": monto, "pagado": pagado}


# --- Seguridad ---

def test_sin_token_responde_401():
    assert client.get("/estadisticas/").status_code == 401


def test_cliente_recibe_403():
    app.dependency_overrides[get_current_user] = lambda: UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[1])
    assert client.get("/estadisticas/?anio=2026").status_code == 403


def test_empleado_recibe_403():
    app.dependency_overrides[get_current_user] = lambda: UsuarioActual(username="e", rol=Rol.EMPLEADO)
    assert client.get("/estadisticas/").status_code == 403


def test_anio_fuera_de_rango_responde_422():
    app.dependency_overrides[get_current_user] = lambda: UsuarioActual(username="a", rol=Rol.ADMIN)
    assert client.get("/estadisticas/?anio=1800").status_code == 422


# --- Cálculos ---

def test_anio_sin_datos_da_ceros_sin_dividir_por_cero():
    r = resumen()
    assert r["kpis"] == {"kg_netos": 0, "toneladas": 0, "camiones": 0, "promedio_camiones_mes": 0,
                         "promedio_kg_camion": 0, "total_facturado": 0, "promedio_facturado_mes": 0,
                         "total_cobrado": 0, "total_esperado": 0, "pendiente_cobro": 0, "tickets_sin_facturar": 0,
                         "total_gastos": 0, "gastos_pagados": 0, "gastos_pendientes": 0, "neto_actual": 0,
                         "neto_esperado": 0}
    assert len(r["meses"]) == 12 and r["top_volumen"] == [] and r["productos"] == []
    assert r["gastos_por_categoria"] == []


def test_totales_y_promedios():
    r = resumen(
        pesadas=[pesada(date(2026, 1, 10), 30000), pesada(date(2026, 1, 11), 20000, facturado=True),
                 pesada(date(2026, 3, 5), 10000, proveedor="Campo SRL", producto="Maíz", hora=None)],
        facturas=[{"fecha_factura": date(2026, 2, 1), "total": 1000.0, "pagado": True},
                  {"fecha_factura": date(2026, 3, 1), "total": 500.0, "pagado": False}])
    k = r["kpis"]
    assert k["kg_netos"] == 60000 and k["toneladas"] == 60
    assert k["camiones"] == 3
    assert k["promedio_camiones_mes"] == 1.5      # 3 camiones / 2 meses con actividad (ene y mar)
    assert k["promedio_kg_camion"] == 20000
    assert k["total_facturado"] == 1500
    assert k["promedio_facturado_mes"] == 750     # 1500 / 2 meses con facturación (feb y mar)
    assert k["pendiente_cobro"] == 500 + 2 * 17000  # factura impaga + 2 pesadas sin facturar a precio normal
    assert (k["total_cobrado"], k["total_esperado"]) == (1000, 1000 + 500 + 34000)
    assert k["tickets_sin_facturar"] == 2
    enero = r["meses"][0]
    assert (enero["camiones"], enero["kg_netos"], enero["promedio_kg_camion"]) == (2, 50000, 25000)
    assert (r["meses"][1]["cobrado"], r["meses"][2]["pendiente"]) == (1000, 500 + 17000)
    assert r["top_volumen"][0] == {"proveedor": "Agro SA", "kg_netos": 50000, "porcentaje": 83.3}
    assert r["top_viajes"] == [{"proveedor": "Agro SA", "camiones": 2}, {"proveedor": "Campo SRL", "camiones": 1}]
    assert r["productos"][1] == {"producto": "Maíz", "kg_netos": 10000, "camiones": 1, "porcentaje": 16.7}
    assert r["franja_horaria"][8] == 2 and r["tickets_sin_hora"] == 1


def test_pago_aparte_suma_como_cobrado_y_no_queda_sin_facturar():
    r = resumen(pesadas=[pesada(date(2026, 4, 2), 25000, pagado=True, monto=300.0)])
    assert r["kpis"]["total_facturado"] == 300
    assert r["kpis"]["tickets_sin_facturar"] == 0
    assert (r["meses"][3]["cobrado"], r["meses"][3]["pendiente"]) == (300, 0)


def test_pendiente_usa_precio_predeterminado_o_el_puesto_a_mano():
    r = resumen(pesadas=[
        pesada(date(2026, 6, 1), 1, bruto=55000),             # no pasa de 55.000: normal
        pesada(date(2026, 6, 2), 1, bruto=55001),             # > 55.000
        pesada(date(2026, 6, 3), 1, bruto=60001),             # > 60.000
        pesada(date(2026, 6, 4), 1, bruto=70000, producto="Hacienda"),  # hacienda no depende del bruto
        pesada(date(2026, 6, 5), 1, precio=12345.5),          # a mano
        pesada(date(2026, 6, 6), 1, facturado=True),          # va por su factura, no suma acá
    ])
    assert r["meses"][5]["pendiente"] == 17000 + 25000 + 35000 + 21000 + 12345.5
    assert r["kpis"]["total_cobrado"] == 0 and r["kpis"]["total_esperado"] == r["kpis"]["pendiente_cobro"]


def test_pesada_abierta_suma_plata_pero_no_camiones_ni_kilos():
    """La abierta se cobra igual aunque el camión no vuelva: cuenta como pendiente o cobrada, sin kilos."""
    r = resumen(pesadas=[
        pesada(date(2026, 6, 1), 20000),
        pesada(date(2026, 6, 2), None, bruto=None, estado="abierto"),                 # pendiente a tarifa normal
        pesada(date(2026, 6, 3), None, bruto=None, estado="abierto", pagado=True, monto=9000),
        pesada(date(2026, 6, 4), None, bruto=None, estado="abierto", facturado=True),  # va con su factura
    ])
    junio = r["meses"][5]
    assert (junio["camiones"], junio["kg_netos"]) == (1, 20000)
    assert r["kpis"]["camiones"] == 1 and r["top_viajes"] == [{"proveedor": "Agro SA", "camiones": 1}]
    assert junio["pendiente"] == 17000 + 17000  # la cerrada y la abierta sin facturar
    assert (junio["cobrado"], junio["facturado"]) == (9000, 9000)
    assert r["kpis"]["tickets_sin_facturar"] == 2


def test_pesada_sin_producto():
    r = resumen(pesadas=[pesada(date(2026, 5, 1), 1000, producto=None)])
    assert r["productos"][0]["producto"] == "Sin producto"


def test_repositorio_contra_la_base(session, proveedor, producto):
    """Trae las pesadas no anuladas del año (cerradas y abiertas) y las facturas no anuladas."""
    from models.factura_model import FacturaDB
    from models.ticket_model import TicketDB
    from repository.estadisticas_repository import EstadisticasRepository

    base = {"chofer": "x", "supplier_id": proveedor.id, "product_id": producto.id, "peso_tara": 1000}
    session.add_all([
        TicketDB(**base, fecha=date(2031, 6, 1), peso_bruto=3000, peso_neto=2000, estado="cerrado"),
        TicketDB(**base, fecha=date(2031, 6, 2), estado="abierto"),
        TicketDB(**base, fecha=date(2031, 6, 3), peso_bruto=3000, peso_neto=2000, estado="anulado"),
        TicketDB(**base, fecha=date(2030, 6, 1), peso_bruto=3000, peso_neto=2000, estado="cerrado"),
        FacturaDB(numero_factura="EST-1", supplier_id=proveedor.id, fecha_factura=date(2031, 7, 1),
                  fecha_desde=date(2031, 6, 1), fecha_hasta=date(2031, 6, 30), total=10),
        FacturaDB(numero_factura="EST-2", supplier_id=proveedor.id, fecha_factura=date(2031, 7, 2),
                  fecha_desde=date(2031, 6, 1), fecha_hasta=date(2031, 6, 30), total=20, anulada=True),
    ])
    session.commit()
    repo = EstadisticasRepository(session)
    pesadas = sorted(repo.pesadas(2031), key=lambda p: p["fecha"])
    assert [p["estado"] for p in pesadas] == ["cerrado", "abierto"]
    assert pesadas[0]["proveedor"] == proveedor.name and pesadas[0]["producto"] == producto.name
    assert [f["total"] for f in repo.facturas(2031)] == [10]
    assert {2030, 2031} <= set(repo.anios_con_datos())


def test_repositorio_incluye_el_primer_y_el_ultimo_dia_del_anio(session, proveedor):
    from models.ticket_model import TicketDB
    from repository.estadisticas_repository import EstadisticasRepository

    base = {"chofer": "x", "supplier_id": proveedor.id, "peso_tara": 1000, "peso_bruto": 3000,
            "peso_neto": 2000, "estado": "cerrado"}
    session.add_all([TicketDB(**base, fecha=d) for d in
                     (date(2032, 12, 31), date(2033, 1, 1), date(2033, 12, 31), date(2034, 1, 1))])
    session.commit()
    fechas = sorted(p["fecha"] for p in EstadisticasRepository(session).pesadas(2033))
    assert fechas == [date(2033, 1, 1), date(2033, 12, 31)]


def test_repositorio_trae_los_gastos_del_anio(session):
    from models.gasto_model import GastoDB
    from repository.estadisticas_repository import EstadisticasRepository

    session.add_all([
        GastoDB(fecha=date(2035, 1, 1), categoria="Luz", monto=100.5, pagado=True, metodo_pago="Efectivo"),
        GastoDB(fecha=date(2035, 12, 31), categoria="Sueldos", monto=900),
        GastoDB(fecha=date(2036, 1, 1), categoria="Luz", monto=50),
    ])
    session.commit()
    repo = EstadisticasRepository(session)
    gastos = sorted(repo.gastos(2035), key=lambda g: g["fecha"])
    assert [(g["categoria"], g["monto"], bool(g["pagado"])) for g in gastos] == [("Luz", 100.5, True), ("Sueldos", 900, False)]
    assert {2035, 2036} <= set(repo.anios_con_datos())  # un año con solo gastos también se puede elegir


def test_tarifas_y_precio_a_mano_contra_la_base(session, proveedor, producto):
    from models.ticket_model import TicketDB
    from repository.tarifa_repository import TarifaRepository
    from repository.ticket_repository import TicketRepository
    from services.ticket_service import TicketService

    repo = TarifaRepository(session)
    nuevas = {"normal": 18000.0, "mas_de_55": 26000.0, "mas_de_60": 36000.0, "hacienda": 22000.0}
    assert repo.guardar(nuevas) == nuevas
    ticket = TicketDB(chofer="x", supplier_id=proveedor.id, product_id=producto.id, peso_tara=1000,
                      fecha=date(2031, 6, 1), peso_bruto=3000, peso_neto=2000, estado="cerrado")
    session.add(ticket)
    session.commit()
    servicio = TicketService(TicketRepository(session), None, None)
    assert servicio.fijar_precio(ticket.id, 19999.999).precio == 20000
    assert servicio.fijar_precio(ticket.id, None).precio is None


def test_tarifas_solo_admin():
    assert client.get("/tarifas/").status_code == 401
    app.dependency_overrides[get_current_user] = lambda: UsuarioActual(username="e", rol=Rol.EMPLEADO)
    assert client.put("/tarifas/", json={"normal": 1, "mas_de_55": 1, "mas_de_60": 1, "hacienda": 1}).status_code == 403
    assert client.patch("/tickets/1/precio", json={"precio": 100}).status_code == 403


def test_guardar_tarifas_redondea_a_centavos_y_responde_numeros(session):
    app.dependency_overrides[get_current_user] = lambda: UsuarioActual(username="a", rol=Rol.ADMIN)
    app.dependency_overrides[get_db] = lambda: session
    r = client.put("/tarifas/", json={"normal": 17000.005, "mas_de_55": 25000, "mas_de_60": 35000.1, "hacienda": 0.01})
    assert r.status_code == 200, r.text
    assert r.json() == {"normal": 17000.01, "mas_de_55": 25000, "mas_de_60": 35000.1, "hacienda": 0.01}
    assert client.put("/tarifas/", json={"normal": 0, "mas_de_55": 1, "mas_de_60": 1, "hacienda": 1}).status_code == 422


def test_gastos_se_restan_de_la_facturacion():
    r = resumen(
        facturas=[{"fecha_factura": date(2026, 2, 1), "total": 1000.0, "pagado": True},
                  {"fecha_factura": date(2026, 3, 1), "total": 500.0, "pagado": False}],
        gastos=[gasto(date(2026, 2, 10), 300.0), gasto(date(2026, 2, 20), 50.5, "Internet", pagado=False),
                gasto(date(2026, 5, 3), 120.0, "Combustible")])
    k = r["kpis"]
    assert (k["total_gastos"], k["gastos_pagados"], k["gastos_pendientes"]) == (470.5, 420, 50.5)
    assert k["neto_actual"] == 1000 - 420             # cobrado menos lo ya pagado
    assert k["neto_esperado"] == 1000 + 500 - 470.5   # cobrado + pendiente menos todos los gastos
    assert (k["total_cobrado"], k["total_esperado"]) == (1000, 1500)  # sin gastos, como antes
    febrero, mayo = r["meses"][1], r["meses"][4]
    assert (febrero["gastos"], febrero["gastos_pagados"], febrero["gastos_pendientes"]) == (350.5, 300, 50.5)
    assert febrero["neto"] == 1000 - 350.5
    assert (mayo["gastos"], mayo["neto"]) == (120, -120)  # mes sin facturación: neto negativo


def test_gastos_por_categoria_de_mayor_a_menor():
    r = resumen(gastos=[gasto(date(2026, 1, 5), 100.0), gasto(date(2026, 2, 5), 150.0),
                        gasto(date(2026, 3, 1), 600.0, "Sueldos"), gasto(date(2026, 3, 9), 150.0, "Internet", pagado=False)])
    assert r["gastos_por_categoria"] == [
        {"categoria": "Sueldos", "monto": 600, "cantidad": 1, "porcentaje": 60},
        {"categoria": "Luz", "monto": 250, "cantidad": 2, "porcentaje": 25},
        {"categoria": "Internet", "monto": 150, "cantidad": 1, "porcentaje": 15},
    ]
