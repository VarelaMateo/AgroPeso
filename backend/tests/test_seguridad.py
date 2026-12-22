from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from config.database import get_db
from main import app
from middleware.security import get_current_user
from models.user_model import Rol, User, UsuarioActual
from repository.user_repository import UserRepository
from routers import auth_router
from schemas.ticket_schema import TicketCreate
from schemas.user_schema import ClienteCreate
from services import auth_service

client = TestClient(app)


@pytest.fixture(autouse=True)
def limpiar():
    yield
    app.dependency_overrides.clear()


def login(usuario, clave, desde=client):
    return desde.post("/auth/login", data={"username": usuario, "password": clave})


# --- Fuerza bruta en el login ---

def test_login_se_bloquea_despues_de_5_fallos(session):
    app.dependency_overrides[get_db] = lambda: session
    for _ in range(auth_router.MAX_FALLIDOS):
        assert login("no_existe_test", "incorrecta").status_code == 401
    r = login("No_Existe_Test", "incorrecta")  # mismo usuario aunque cambien las mayúsculas
    assert r.status_code == 429
    assert int(r.headers["Retry-After"]) > 0


def test_el_bloqueo_es_por_ip_y_no_traba_a_otras(session):
    app.dependency_overrides[get_db] = lambda: session
    for _ in range(auth_router.MAX_FALLIDOS):
        login("admin_test", "incorrecta")
    assert login("admin_test", "incorrecta").status_code == 429
    otra_ip = TestClient(app, client=("10.0.0.2", 5000))
    assert login("admin_test", "incorrecta", desde=otra_ip).status_code == 401


def test_el_retardo_crece_y_despues_deja_intentar(session, monkeypatch):
    app.dependency_overrides[get_db] = lambda: session
    reloj = [auth_router.ahora()]
    monkeypatch.setattr(auth_router, "ahora", lambda: reloj[0])
    for _ in range(auth_router.MAX_FALLIDOS):
        login("retardo_test", "mal")
    assert int(login("retardo_test", "mal").headers["Retry-After"]) == auth_router.RETARDO_INICIAL

    reloj[0] += timedelta(seconds=auth_router.RETARDO_INICIAL)  # pasó el retardo: puede probar de nuevo
    assert login("retardo_test", "mal").status_code == 401
    assert int(login("retardo_test", "mal").headers["Retry-After"]) == 2 * auth_router.RETARDO_INICIAL

    reloj[0] += timedelta(seconds=auth_router.VENTANA_SEGUNDOS + 1)  # vencieron todos los fallos
    assert login("retardo_test", "mal").status_code == 401


def test_login_correcto_reinicia_los_fallos(session):
    app.dependency_overrides[get_db] = lambda: session
    UserRepository(session).create_user(
        User(username="seguridad_test", password_hash=auth_service.get_password_hash("clave-segura"), rol=Rol.ADMIN))
    for _ in range(auth_router.MAX_FALLIDOS - 1):
        login("seguridad_test", "mal")
    assert login("seguridad_test", "clave-segura").status_code == 200
    for _ in range(auth_router.MAX_FALLIDOS - 1):
        assert login("seguridad_test", "mal").status_code == 401  # el contador volvió a cero


def test_usuario_inexistente_igual_verifica_un_hash(monkeypatch):
    # Así tarda lo mismo que con un usuario real y no se puede adivinar qué usuarios existen
    llamadas = []
    monkeypatch.setattr(auth_service, "verify_password", lambda clave, hash_: llamadas.append(hash_) or False)

    class SinUsuarios:
        def get_user_by_username(self, username):
            return None

    assert auth_service.authenticate_user(SinUsuarios(), "nadie", "clave") is None
    assert llamadas == [auth_service._HASH_DE_RELLENO]


def test_clave_demasiado_larga_no_se_hashea(monkeypatch):
    monkeypatch.setattr(auth_service, "verify_password", lambda *a: pytest.fail("no debería hashear"))
    assert auth_service.authenticate_user(None, "admin", "x" * 1000) is None


def test_login_deja_el_token_en_cookie_httponly_y_logout_la_borra(session):
    app.dependency_overrides[get_db] = lambda: session
    UserRepository(session).create_user(
        User(username="cookie_test", password_hash=auth_service.get_password_hash("clave-segura"), rol=Rol.ADMIN))
    navegador = TestClient(app)
    r = login("cookie_test", "clave-segura", desde=navegador)
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie
    assert "secure" not in cookie  # http (local): con Secure el navegador la descartaría
    assert navegador.get("/tickets/").status_code == 200  # sin header Authorization, solo la cookie
    assert navegador.post("/auth/logout").status_code == 204
    assert navegador.get("/tickets/").status_code == 401


# --- Cabeceras y CORS ---

def test_respuestas_con_cabeceras_de_seguridad():
    r = client.get("/tickets/")  # 401, pero igual con las cabeceras
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert r.headers["X-Frame-Options"] == "DENY"
    assert r.headers["Cache-Control"] == "no-store"


def test_cors_solo_metodos_y_headers_usados():
    r = client.options("/tickets/", headers={
        "Origin": "http://localhost:5500",
        "Access-Control-Request-Method": "DELETE",
        "Access-Control-Request-Headers": "authorization",
    })
    assert r.status_code == 200
    assert "access-control-allow-credentials" not in r.headers
    r = client.options("/tickets/", headers={
        "Origin": "http://localhost:5500",
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "x-otro-header",
    })
    assert r.status_code == 400


def test_origen_no_permitido_no_recibe_cors():
    r = client.get("/tickets/", headers={"Origin": "https://sitio-malicioso.example"})
    assert "access-control-allow-origin" not in r.headers


# --- Validación de entrada ---

@pytest.mark.parametrize("clave", ["corta1", "berg_cliente", "BERG_CLIENTE  "])
def test_clave_de_cliente_corta_o_igual_al_usuario(clave):
    with pytest.raises(ValidationError):
        ClienteCreate(username="berg_cliente", password=clave, supplier_ids=[1])


def test_peso_mayor_al_tope_de_la_base_responde_422():
    app.dependency_overrides[get_current_user] = lambda: UsuarioActual(username="a", rol=Rol.ADMIN)
    r = client.post("/tickets/", json={"chofer": "x", "peso_tara": 3_000_000_000, "supplier_id": 1})
    assert r.status_code == 422
    with pytest.raises(ValidationError):
        TicketCreate(chofer="x", peso_tara=1, supplier_id=1, numero_ticket=0)


# --- Frontend servido por el backend (AGROPESO-036) ---

def test_la_raiz_lleva_al_login():
    r = client.get("/", follow_redirects=False)
    assert r.status_code == 307
    assert r.headers["location"] == "/html/login.html"


def test_sirve_las_pantallas_sin_tapar_la_api():
    assert client.get("/html/login.html").status_code == 200
    assert client.get("/js/auth.js").status_code == 200
    assert client.get("/tickets/").status_code == 401  # la API sigue respondiendo, no el frontend
    assert client.get("/../backend/.env").status_code == 404  # fuera de frontend/ no se sirve nada

def test_las_pantallas_llevan_csp_sin_sitios_externos_de_codigo():
    csp = client.get("/html/login.html").headers["Content-Security-Policy"]
    assert "script-src 'self';" in csp and "connect-src 'self';" in csp
    assert "w3schools" not in csp and "127.0.0.1" not in csp
    assert "frame-ancestors 'none'" in csp
    assert client.get("/css/w3.css").status_code == 200
    assert "Content-Security-Policy" not in client.get("/config").headers


def test_las_pantallas_se_revalidan_y_la_api_no_se_guarda():
    r = client.get("/js/auth.js")
    assert r.headers["Cache-Control"] == "no-cache"  # se guarda, pero se pregunta si cambió
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    # Si no cambió, el navegador recibe un 304 sin el archivo
    assert client.get("/js/auth.js", headers={"If-None-Match": r.headers["ETag"]}).status_code == 304
    assert client.get("/tickets/").headers["Cache-Control"] == "no-store"
    assert client.get("/config").headers["Cache-Control"] == "no-store"


def test_respuestas_grandes_viajan_comprimidas():
    grande = client.get("/js/vendor/chart.umd.js", headers={"Accept-Encoding": "gzip"})
    assert grande.headers["Content-Encoding"] == "gzip"
    assert grande.headers["Cache-Control"] == "no-cache"  # la compresión no pisa las otras cabeceras
    chica = client.get("/config", headers={"Accept-Encoding": "gzip"})
    assert "Content-Encoding" not in chica.headers
