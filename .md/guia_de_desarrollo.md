# Guía de Desarrollo y Ejecución

## Entorno de Desarrollo (GitHub Codespaces)

* El servidor de base de datos es **MariaDB**, instalado dentro del Codespace (`sudo apt install mariadb-server`).
* Al reabrir el Codespace hay que iniciar el servicio: `sudo service mariadb start`.
* Base de datos: `AgroPeso`, con un usuario dedicado configurado en el archivo `.env`.
* Entorno virtual: Activar con `source env/bin/activate`.
* Dependencias: `pip install -r requirements-dev.txt` (incluye las de producción, `requirements.txt`, más pytest y la recarga de uvicorn).
* Los scripts se ejecutan siempre posicionados desde la carpeta `backend/`.

---

---

## Entorno local en Windows (Visual Studio Code)

Desde la raíz del proyecto, en PowerShell:

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
```

* **Base de datos**: verificar el servicio con `Get-Service | Where-Object { $_.Name -match "mysql|maria" }` y, si está detenido, iniciarlo con `net start MariaDB` (o `MySQL80`) desde una terminal de administrador.
* **Backend**: `cd backend` y `uvicorn main:app --reload`.
* **Frontend**: en otra terminal, `cd frontend` y `python -m http.server 5500`.
* **CORS**: si se abre el front con `127.0.0.1`, incluir ambos orígenes en el `.env`: `CORS_ORIGINS=http://localhost:5500,http://127.0.0.1:5500`.

---

## Ejecución del Proyecto

### 1. Levantar el Backend (API)
Con el entorno virtual activo y MariaDB encendido, desde la carpeta `backend/`:
```bash
uvicorn main:app --reload
```
La documentación interactiva (Swagger) estará disponible en `http://127.0.0.1:8000/docs`.

### 2. Levantar el Frontend
Desde AGROPESO-036 la API también sirve las pantallas: con el backend levantado alcanza con abrir `http://127.0.0.1:8000` (redirige al login), igual que en Railway.

Para editar con recarga automática se puede seguir usando un servidor aparte en el puerto 5500 (en ese caso la API se busca en `127.0.0.1:8000`). Desde la carpeta `frontend/`:
```bash
python3 -m http.server 5500
```
Abrir `http://localhost:5500/html/login.html` (o usar Live Server de VS Code). El punto de entrada es el login; según el rol, redirige al panel correspondiente.

*Nota sobre CORS:* `CORS_ORIGINS` en el `.env` define qué orígenes pueden consultar la API (ej: `http://localhost:5500`). Si usas Codespaces, asegúrate de añadir la URL generada o configurar los puertos correctamente.

---

## Base de Datos

### Migraciones (Alembic)

Desde AGROPESO-034 la estructura de la base se maneja con **Alembic**: no se ejecutan más `ALTER TABLE` a mano.

* **La API migra sola al arrancar** (`config/migraciones.py`, llamado desde `main.py`): local y Railway quedan en la última versión en cada deploy. Si una migración falla, la API no arranca (mejor que responder `500`).
* `python create_table.py` hace lo mismo sin levantar la API (sirve para crear una base vacía).
* Las bases que ya existían antes de Alembic (local y Railway) se reconocen solas: si tienen tablas y no la tabla `alembic_version`, se marcan como `0001` (el esquema hasta dev-fix-DeleteUser) sin tocar nada. Por eso tienen que tener aplicados todos los `ALTER TABLE` anteriores (están en el historial de tickets).

Para cambiar la estructura (desde `backend/`):

1. Cambiar el modelo en `models/`.
2. Generar la migración: `alembic revision --autogenerate -m "que cambia"` (queda en `migrations/versions/`).
3. **Leerla y corregirla** antes de commitear: autogenerate no detecta todo (renombres, datos a completar).
4. Aplicarla: `alembic upgrade head` (o reiniciar la API).

Otros comandos útiles: `alembic current` (versión de la base), `alembic history`, `alembic check` (avisa si los modelos y la base no coinciden).


---

---

## Seguridad y Variables de Entorno Adicionales (`backend/.env`)

Para la firma de tokens JWT, el archivo `.env` requiere las siguientes variables (nunca deben subirse al repositorio):

```env
SECRET_KEY=<clave generada con: python -c "import secrets; print(secrets.token_hex(32))">
ACCESS_TOKEN_EXPIRE_MINUTES=60
```

Variables opcionales de seguridad y depuración (AGROPESO-032):

| Variable | Por defecto | Para qué |
|---|---|---|
| `DB_ECHO` | `false` | `true` muestra cada consulta SQL en la consola. Solo para depurar: incluye datos como los hashes de las contraseñas |
| `DOCS_HABILITADOS` | `true` en local, `false` en Railway | Muestra `/docs`, `/redoc` y `/openapi.json`. Railway se detecta solo (variables `RAILWAY_ENVIRONMENT_*`) |
| `NOMBRE_EMPRESA` | `AgroPeso` | Nombre de la báscula en el encabezado, el título de las pestañas y el nombre del CSV. Lo sirve `GET /config` (público, lo usa el login) |

`SECRET_KEY` tiene que tener al menos 32 caracteres; si es más corta, la API lo avisa en el log al arrancar.

---

## Tests
Los tests están construidos con `pytest` y se ejecutan desde la carpeta `backend/`:
```bash
pytest
```
* `test_schemas.py`: Valida los esquemas de Pydantic.
* `test_server.py`: Valida las reglas de negocio en memoria.
* `test_endpoints.py`: Verifica con `TestClient` los 401 (sin token o token inválido) y los 403 (cliente intentando escribir), sin base de datos. Los tests de 409/400 de proveedores sí usan la base real (con rollback).
* `test_backup.py`: Genera el SQL con un repositorio falso (escapado, `NULL`, fechas, orden de tablas), el guardado diario en una carpeta temporal y el endpoint (200 con `Content-Disposition` para admin, 403 cliente, 401 sin token).
* `test_repository.py`: Prueba contra la base real. Requiere MariaDB encendido; usa fixtures para deshacer los cambios (no deja basura en la BD).

---

## Filtros y exportación a Excel (frontend)

Desde AGROPESO-025 los paneles de admin y cliente filtran y exportan **en el navegador**, sin endpoints nuevos. La lógica común está en `frontend/js/exportar.js`, que se carga entre `auth.js` y el script de cada pantalla:

```html
<script src="../js/auth.js"></script>
<script src="../js/exportar.js"></script>
<script src="../js/admin.js"></script>  <!-- o cliente.js -->
```

| Función | Para qué sirve |
|---|---|
| `coincideConFiltros(t, filtros, textosExtra)` | Aplica todos los filtros con `AND`; un filtro vacío (`""`) no filtra |
| `rangoInvalido(desde, hasta)` | `true` si *Desde* es posterior a *Hasta* |
| `generarCSV(tickets, nombreProveedor, nombreProducto)` | Arma el CSV con encabezado, filas y fila de `TOTALES` |
| `nombreDeArchivo(partes, desde, hasta, hoy)` | Ej: `AgroPeso_Berg_2026-11-01_a_2026-11-20.csv` |
| `descargarCSV(nombre, contenido)` | Descarga con `Blob` + enlace temporal |
| `actualizarSelectFiltro(select, textoTodos, porId)` | Llena un `<select>` de filtro conservando la opción elegida |

### Formato del CSV

* **UTF-8 con BOM** (`\uFEFF`) para que Excel muestre tildes y ñ.
* **Separador `;`** (el que usa Excel con configuración regional en español) y fin de línea `CRLF`.
* **Textos entre comillas** con las comillas internas duplicadas (`Chofer "Pepe"` → `"Chofer ""Pepe"""`).
* **Números sin separador de miles** (`17040`) para que Excel los tome como números; `-` si no hay valor.
* **Protección contra fórmulas**: si un texto empieza con `=`, `+`, `@` o `-` seguido de algo, se le antepone `'` para que Excel no lo ejecute.

### Cómo probarlo a mano

1. Recargar la página. Servidas por la API (`:8000`), las pantallas van con `Cache-Control: no-cache`: el navegador las guarda pero pregunta si cambiaron, así que un cambio se ve con una recarga normal. Con el servidor aparte (`:5500`), si no se ve, forzar con `Ctrl + Shift + R`.
2. Exportar y abrir el `.csv` con doble clic en Excel: las columnas deben quedar separadas y la fila `TOTALES` al final.
3. Si Excel muestra todo en una sola columna, la configuración regional usa `,` como separador de listas: abrirlo con *Datos → Desde texto/CSV* y elegir `;`.

---

## Copias de seguridad de la base de datos

Desde AGROPESO-027 hay dos respaldos, los dos con el mismo formato (`agropeso_backup_YYYY-MM-DD.sql`), generados por `BackupService` con SQLAlchemy (no hace falta `mysqldump` en el `PATH`).

| Respaldo | Dónde queda | Cuándo |
|---|---|---|
| **Automático en el servidor** | `backend/backups/` (o la carpeta de la variable `BACKUP_DIR`) | Al arrancar la API y después cada 1 hora se fija si existe el archivo del día; si falta, lo crea |
| **Descarga del panel admin** | Carpeta de descargas del navegador | Solo cuando el admin toca **Descargar Backup DB** |

* `backend/backups/` está en `.gitignore`: los backups **no se suben** al repositorio (tienen los hashes de las contraseñas).
* El panel **nunca descarga solo**: si lo hiciera, bajaría un backup en cada PC donde se abra el panel de admin.
* Se guardan los últimos **30 días** (variable `BACKUP_DIAS`): al crear el backup del día se borran los más viejos. Solo se tocan archivos `agropeso_backup_AAAA-MM-DD.sql`.
* En Railway el disco del contenedor **se borra en cada deploy o reinicio**. Para que los backups sobrevivan (AGROPESO-034), hay que darles un **Volume** (una sola vez):
  1. En el proyecto de Railway, **click derecho sobre el servicio de la API → Attach Volume** (o `Ctrl + K` y buscar *volume*), con *Mount path* `/data/backups`.
  2. En **Variables** agregar `BACKUP_DIR=/data/backups`.
  3. Volver a desplegar. En el log aparece `Backup diario guardado en /data/backups/...`.

  El Volume vive en el mismo proyecto de Railway que la base: protege de deploys y reinicios, no de perder la cuenta. Igual conviene descargar un backup desde el panel cada tanto.
* **Copia por mail (MejorasVentas-038):** para no depender solo de Railway, cuando se crea el backup del día también se manda como adjunto por mail. Railway bloquea SMTP en los planes Free y Hobby, por eso se usa la API HTTP de [Resend](https://resend.com) (gratis hasta 100 mails por día):
  1. Crear una cuenta en Resend y una API key con permiso *Sending access*.
  2. En **Variables** del servicio agregar `RESEND_API_KEY=<la clave>` y `BACKUP_EMAIL_TO=<correo>`. Sin dominio verificado, Resend solo deja mandar al correo con el que se creó la cuenta.
  3. El mail sale la próxima vez que se cree un backup (al día siguiente, o al borrar el del día del Volume). En el log aparece `Backup enviado por mail`.

  Sin esas variables no se manda nada (desarrollo local). Si el envío falla queda en el log y no se reintenta ese día.

  **Varias básculas:** el asunto lleva el nombre del proyecto de Railway (`Backup bascula-<nombre> AAAA-MM-DD`), así que se puede usar la misma `RESEND_API_KEY` en todas y recibir uno por báscula. Para que el backup le llegue también al cliente, `BACKUP_EMAIL_TO` acepta varios correos separados por coma, pero antes hay que verificar el dominio `agropeso.com` en Resend y poner `BACKUP_EMAIL_FROM=AgroPeso <backups@agropeso.com>`. El plan gratis de Resend da 3000 mails por mes: alcanza para unas 100 básculas con un mail diario cada una.

### Restaurar un backup

El archivo tiene solo los datos (`INSERT`), no la estructura. Sobre una base **vacía**:

```powershell
cd backend
python create_table.py
& "C:\Program Files\MariaDB 13.0\bin\mysql.exe" -u root -p AgroPeso -e "source ruta/al/agropeso_backup_2026-11-20.sql"
```

Si la base ya tiene datos, los `INSERT` fallan por `id` duplicado: hay que vaciar las tablas antes (o restaurar en una base nueva).
