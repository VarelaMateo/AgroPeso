import asyncio
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles

import models
from routers import ticket_router, supplier_router, product_router, user_router, auth_router, backup_router, factura_router, estadisticas_router, tarifa_router, gasto_router, solicitud_router
from config.migraciones import migrar
from utils.backup_automatico import respaldo_diario

load_dotenv()
# Sin esto los avisos INFO de la app (backups, migraciones) no salen en el log de Railway
logging.basicConfig(level=logging.INFO, format="%(levelname)s [%(name)s] %(message)s")


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Antes de atender pedidos la base queda en la última migración (reemplaza los ALTER TABLE a mano)
    await asyncio.to_thread(migrar)
    # Respaldo silencioso: al arrancar y después cada hora, si falta el backup del día, se genera
    tarea = asyncio.create_task(respaldo_diario())
    yield
    tarea.cancel()


# Railway define estas variables en sus servidores: así se sabe que es producción sin configurar nada
EN_PRODUCCION = any(os.getenv(v) for v in ("RAILWAY_ENVIRONMENT_NAME", "RAILWAY_ENVIRONMENT"))
# /docs y /openapi.json describen toda la API: en producción se ocultan salvo DOCS_HABILITADOS=true
DOCS = os.getenv("DOCS_HABILITADOS", "false" if EN_PRODUCCION else "true").lower() == "true"

app = FastAPI(
    title="AgroPeso",
    lifespan=lifespan,
    docs_url="/docs" if DOCS else None,
    redoc_url="/redoc" if DOCS else None,
    openapi_url="/openapi.json" if DOCS else None,
)

origins = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:5500").split(",")]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=False,  # el token viaja en el header Authorization, no en cookies
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
    expose_headers=["Content-Disposition"],  # para que el navegador lea el nombre del backup
)


# Listados de tickets, backup y Chart.js viajan comprimidos. Menos de 1 KB no (ej. el token del login)
app.add_middleware(GZipMiddleware, minimum_size=1000)

ARCHIVOS_ESTATICOS = ("/html/", "/js/", "/css/", "/img/")  # carpetas de frontend/

# Solo código propio: JS y CSS se sirven desde frontend/ (w3.css y Chart.js incluidos). Las fuentes de Google
# son lo único externo. 'unsafe-inline' en estilos porque las pantallas usan atributos style
CSP = "; ".join([
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    "img-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
])


@app.middleware("http")
async def cabeceras_de_seguridad(request: Request, call_next):
    respuesta = await call_next(request)
    respuesta.headers.setdefault("X-Content-Type-Options", "nosniff")
    respuesta.headers.setdefault("X-Frame-Options", "DENY")
    respuesta.headers.setdefault("Referrer-Policy", "no-referrer")
    # Las respuestas de la API tienen datos privados (tokens, pesadas, el backup): que no queden en cachés.
    # Las pantallas (HTML, JS, CSS, imágenes) no: se guardan, pero el navegador pregunta si cambiaron (304)
    estatico = request.url.path.startswith(ARCHIVOS_ESTATICOS)
    respuesta.headers.setdefault("Cache-Control", "no-cache" if estatico else "no-store")
    if estatico:  # en la API no hace falta, y /docs carga Swagger de un CDN
        respuesta.headers.setdefault("Content-Security-Policy", CSP)
    if EN_PRODUCCION:
        respuesta.headers.setdefault("Strict-Transport-Security", "max-age=31536000")
    return respuesta

app.include_router(ticket_router.router)
app.include_router(supplier_router.router)
app.include_router(product_router.router)
app.include_router(user_router.router)
app.include_router(auth_router.router)
app.include_router(backup_router.router)
app.include_router(factura_router.router)
app.include_router(estadisticas_router.router)
app.include_router(tarifa_router.router)
app.include_router(gasto_router.router)
app.include_router(solicitud_router.router)


# Nombre de la báscula para las pantallas; público porque el login también lo muestra
@app.get("/config", include_in_schema=False)
def configuracion():
    return {"nombre_empresa": os.getenv("NOMBRE_EMPRESA", "").strip() or "AgroPeso"}


# Cada báscula sirve sus propias pantallas: frontend y API en el mismo origen (AGROPESO-036)
@app.get("/", include_in_schema=False)
def inicio():
    return RedirectResponse("/html/login.html")


# Va al final: las rutas de la API se resuelven antes que los archivos
app.mount("/", StaticFiles(directory=Path(__file__).resolve().parent.parent / "frontend"), name="frontend")
