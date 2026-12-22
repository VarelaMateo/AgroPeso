from datetime import date, datetime

from fastapi.testclient import TestClient

from config.database import get_db
from main import app
from middleware.security import get_current_user
from models.user_model import Rol, UsuarioActual
from services.backup_service import BackupService, nombre_de_backup
from utils.hora_local import hoy

client = TestClient(app)  # sin "with": no arranca la tarea de respaldo automático

ADMIN = UsuarioActual(username="admin_test", rol=Rol.ADMIN)
CLIENTE = UsuarioActual(username="c", rol=Rol.CLIENTE, supplier_ids=[1])


class RepositorioFalso:
    """Devuelve filas fijas por tabla, sin base de datos."""
    def __init__(self):
        self.filas = {
            "suppliers": [{"id": 1, "name": r"O'Brien \ Hnos", "cuit": None, "phone": None,
                           "fecha_alta": date(2026, 11, 1)}],
            "products": [],
            "users": [],
            "user_suppliers": [],
            "facturas": [],
            "tickets": [{"id": 7, "fecha": date(2026, 11, 20), "chofer": "Ivan", "transporte": "Equipo",
                         "patente": None, "supplier_id": 1, "product_id": None, "peso_tara": 15160,
                         "peso_bruto": None, "peso_neto": None, "estado": "abierto", "numero_ticket": None}],
            "ticket_cambios": [],
            "ticket_solicitudes": [],
            "tarifas": [],
            "gastos": [],
        }

    def leer_tabla(self, tabla):
        return self.filas[tabla.name]


def teardown_function():
    app.dependency_overrides.clear()


# --- Servicio ---

def test_nombre_de_backup_lleva_la_fecha():
    assert nombre_de_backup(date(2026, 11, 20)) == "agropeso_backup_2026-11-20.sql"


def test_sql_tiene_metadatos_y_un_insert_por_fila():
    sql = BackupService(RepositorioFalso()).generar_sql(datetime(2026, 11, 20, 18, 30))
    assert "-- fecha_generacion: 2026-11-20T18:30:00" in sql
    assert "-- total_proveedores: 1" in sql
    assert "-- total_tickets: 1" in sql
    assert sql.count("INSERT INTO") == 2
    # Proveedores antes que tickets (clave foránea)
    assert sql.index("INSERT INTO suppliers") < sql.index("INSERT INTO tickets")


def test_sql_incluye_historial_de_cambios_y_tarifas():
    repo = RepositorioFalso()
    repo.filas["ticket_cambios"] = [{"id": 1, "ticket_id": 7, "fecha_hora": datetime(2026, 11, 20, 9, 0),
                                     "usuario": "admin", "campo": "chofer", "antes": "Ivan", "despues": "Iván"}]
    repo.filas["tarifas"] = [{"id": 1, "normal": 17000, "mas_de_55": 25000, "mas_de_60": 35000, "hacienda": 21000}]
    sql = BackupService(repo).generar_sql()
    assert "-- total_cambios_de_tickets: 1" in sql
    # El cambio va después de su ticket; la fila de tarifas se reemplaza (la base nueva ya trae una)
    assert sql.index("INSERT INTO tickets") < sql.index("INSERT INTO ticket_cambios")
    assert sql.index("DELETE FROM tarifas;") < sql.index("INSERT INTO tarifas")


def test_sql_escapa_textos_y_escribe_null_y_fechas():
    sql = BackupService(RepositorioFalso()).generar_sql()
    assert r"'O''Brien \\ Hnos'" in sql  # comilla duplicada y barra escapada
    assert "'2026-11-01'" in sql
    assert "NULL" in sql


def test_guardar_backup_del_dia_solo_una_vez(tmp_path):
    service = BackupService(RepositorioFalso())
    archivo = service.guardar_backup_del_dia(tmp_path, date(2026, 11, 20))
    assert archivo == tmp_path / "agropeso_backup_2026-11-20.sql"
    assert "INSERT INTO tickets" in archivo.read_text(encoding="utf-8")
    assert service.guardar_backup_del_dia(tmp_path, date(2026, 11, 20)) is None
    assert [a.name for a in tmp_path.iterdir()] == ["agropeso_backup_2026-11-20.sql"]


def test_borrar_viejos_deja_los_recientes_y_los_ajenos(tmp_path):
    for nombre in ["agropeso_backup_2026-10-20.sql", "agropeso_backup_2026-10-21.sql",
                   "agropeso_backup_2026-11-20.sql", "agropeso_backup_raro.sql", "otro.sql"]:
        (tmp_path / nombre).write_text("x")
    borrados = BackupService.borrar_viejos(tmp_path, dias=30, hoy=date(2026, 11, 20))
    assert [a.name for a in borrados] == ["agropeso_backup_2026-10-20.sql"]
    assert sorted(a.name for a in tmp_path.iterdir()) == [
        "agropeso_backup_2026-10-21.sql", "agropeso_backup_2026-11-20.sql", "agropeso_backup_raro.sql", "otro.sql"]


# --- Endpoint ---

def test_backup_sin_token_responde_401():
    assert client.get("/backup/descargar").status_code == 401


def test_cliente_no_puede_descargar_backup():
    app.dependency_overrides[get_current_user] = lambda: CLIENTE
    assert client.get("/backup/descargar").status_code == 403


def test_admin_descarga_backup_con_todos_los_datos(session, proveedor, producto):
    app.dependency_overrides[get_current_user] = lambda: ADMIN
    app.dependency_overrides[get_db] = lambda: session

    r = client.get("/backup/descargar")

    assert r.status_code == 200
    assert r.headers["content-type"] == "application/octet-stream"
    assert r.headers["content-disposition"] == \
        f'attachment; filename="agropeso_backup_{hoy().isoformat()}.sql"'
    assert "'Proveedor de prueba'" in r.text
    assert "'Producto de prueba'" in r.text


# --- Copia por mail (fuera de Railway) ---

def test_sin_variables_de_mail_no_envia(tmp_path, monkeypatch):
    from utils import backup_automatico
    monkeypatch.delenv("RESEND_API_KEY", raising=False)
    monkeypatch.delenv("BACKUP_EMAIL_TO", raising=False)
    assert backup_automatico.enviar_por_mail(tmp_path / "x.sql") is False


def test_envia_el_backup_adjunto_por_mail(tmp_path, monkeypatch):
    import base64
    import json
    from utils import backup_automatico

    archivo = tmp_path / "agropeso_backup_2026-12-16.sql"
    archivo.write_text("INSERT INTO suppliers VALUES (1);")
    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    monkeypatch.setenv("BACKUP_EMAIL_TO", "a@x.com, b@x.com")
    monkeypatch.setenv("RAILWAY_PROJECT_NAME", "bascula-ruta88")
    enviados = []

    class Respuesta:
        def __enter__(self): return self
        def __exit__(self, *a): return False

    def urlopen_falso(pedido, timeout):
        enviados.append(pedido)
        return Respuesta()

    monkeypatch.setattr(backup_automatico.urllib.request, "urlopen", urlopen_falso)

    assert backup_automatico.enviar_por_mail(archivo) is True
    pedido = enviados[0]
    cuerpo = json.loads(pedido.data)
    assert pedido.full_url == "https://api.resend.com/emails"
    assert pedido.get_header("Authorization") == "Bearer re_test"
    assert cuerpo["to"] == ["a@x.com", "b@x.com"]
    assert cuerpo["subject"] == "Backup bascula-ruta88 2026-12-16"
    adjunto = cuerpo["attachments"][0]
    assert adjunto["filename"] == archivo.name
    assert base64.b64decode(adjunto["content"]).decode() == "INSERT INTO suppliers VALUES (1);"
