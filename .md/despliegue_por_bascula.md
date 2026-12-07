# Despliegue: una instancia por báscula

Desde AGROPESO-036 cada báscula que usa AgroPeso tiene **su propio servidor y su propia base de datos**. No hay una plataforma compartida: el código es uno solo y se despliega una vez por cliente.

```
                 repo AgroPeso (rama main)
                          │
         ┌────────────────┼────────────────┐
         ▼                ▼                ▼
  Proyecto Railway  Proyecto Railway  Proyecto Railway
  "bascula-perez"   "bascula-gomez"   "bascula-sur"
   ├─ app            ├─ app            ├─ app
   ├─ MySQL          ├─ MySQL          ├─ MySQL
   └─ backups        └─ backups        └─ backups
```

En cada báscula, el **admin** es quien la opera y los **clientes** son los productores que entran a ver sus pesadas y sus facturas.

---

## Reglas

1. **Un solo código.** Todas las básculas corren la rama `main`. Nunca hay una rama o una copia del repo por cliente: cada arreglo se hace una vez y llega a todas.
2. **Lo que cambia entre básculas va en variables de entorno**, dentro del mismo código (por ejemplo `USA_FACTURAS=false`). La variable se agrega recién cuando una báscula real la pide, y su valor por defecto es el comportamiento de siempre, para que las demás básculas no cambien.
3. **Un proyecto de Railway por báscula.** Así cada cliente tiene su costo a la vista, sus datos aislados, y darlo de baja es borrar un proyecto.
4. **El backend sirve el frontend.** Cada báscula entra a su propia URL y recibe las pantallas y la API desde el mismo lugar. No hay un frontend aparte ni URLs de la API escritas en el código.

---

## Cómo queda cada báscula en Railway

| Pieza | Configuración |
|---|---|
| Servicio **MySQL** | Imagen `mysql:8`, con Volume en `/var/lib/mysql` |
| Servicio **app** | Repo `VarelaMateo/AgroPeso`, rama `main`, builder Railpack |
| Comando de arranque | `cd backend && uvicorn main:app --host 0.0.0.0 --port $PORT` |
| Volume de backups | Montado en `/data/backups` |
| Dominio | `<nombre-de-la-bascula>.up.railway.app` (o uno propio del cliente) |

Variables del servicio app:

| Variable | Valor |
|---|---|
| `DB_HOST` | `${{MySQL.MYSQLHOST}}` |
| `DB_PORT` | `${{MySQL.MYSQLPORT}}` |
| `DB_USER` | `${{MySQL.MYSQLUSER}}` |
| `DB_PASSWORD` | `${{MySQL.MYSQLPASSWORD}}` |
| `DB_NAME` | `${{MySQL.MYSQLDATABASE}}` |
| `SECRET_KEY` | Nueva para cada báscula, de 32 caracteres o más. **Nunca se repite entre básculas** |
| `BACKUP_DIR` | `/data/backups` |

Las de la base son referencias al MySQL del mismo proyecto: Railway completa los valores, que no se copian a mano.

---

## Dar de alta una báscula nueva

1. Crear el proyecto `bascula-<nombre>` en Railway.
2. Agregar el servicio MySQL (con su Volume).
3. Agregar el servicio app desde el repo, rama `main`, con el comando de arranque de la tabla.
4. Cargar las variables de la tabla.
5. Agregar el Volume de backups en `/data/backups`.
6. Generar el dominio.
7. Esperar el deploy. En el log tiene que aparecer la migración y `Backup diario guardado en /data/backups/...`.
8. Crear el admin de esa báscula, por consola dentro del servicio (`railway ssh`, eligiendo el proyecto y el servicio app):
   ```bash
   cd backend && python crear_admin.py
   ```
   La contraseña la elige y la tipea quien va a administrar la báscula.
9. Entrar a la URL, iniciar sesión como admin y cargar los proveedores, los productos y los clientes.

Los pasos 1 a 7 los puede hacer Claude con el plugin de Railway, siempre que se lo pidas y le confirmes cada proyecto nuevo, porque cada uno suma un costo mensual. El paso 8 siempre lo hace una persona.

---

## Actualizar todas las básculas

Merge a `main` → Railway redespliega todos los servicios conectados a `main` → cada uno aplica las migraciones al arrancar.

Por eso cada migración tiene que funcionar en cualquier base con datos reales, no solo en la local.

---

## Dar de baja una báscula

1. Descargar el último backup desde el panel admin (o desde el Volume) y entregárselo al cliente: los datos son suyos.
2. Borrar el proyecto de Railway.

---

## Repositorio privado

El repo pasa a ser **privado** recién cuando AGROPESO-036 esté en producción, por dos motivos:

- **GitHub Pages**: con el plan gratuito de GitHub, un repo privado no puede publicar Pages. Hoy el frontend se sirve desde `varelamateo.github.io/AgroPeso`, así que pasar el repo a privado antes lo dejaría sin frontend. Con el 036 el frontend lo sirve el backend y Pages deja de hacer falta.
- **Railway** sigue desplegando sin problema, siempre que su GitHub App tenga acceso al repo.

Después de pasarlo a privado, verificar que el próximo deploy de Railway tome el commit nuevo y apagar GitHub Pages (*Settings → Pages*).
