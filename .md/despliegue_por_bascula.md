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
| `FORWARDED_ALLOW_IPS` | `*` (uvicorn toma la IP real del cliente del proxy de Railway; sin esto el freno de login ve a todos con la misma IP) |
| `RESEND_API_KEY` | Clave de [Resend](https://resend.com) para mandar el backup diario por mail (copia fuera de Railway) |
| `BACKUP_EMAIL_TO` | Correo(s) que reciben el backup, separados por coma |
| `BACKUP_EMAIL_FROM` | Opcional. Sin dominio verificado en Resend queda `onboarding@resend.dev`, que solo puede mandar al correo de la cuenta de Resend |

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

## Link viejo de GitHub Pages

Los primeros clientes usaban `varelamateo.github.io/AgroPeso`. Para no cambiarles la dirección, GitHub Pages publica la rama **`gh-pages`**, que solo tiene una página de redirección (`index.html` y `404.html`, iguales):

- `.../AgroPeso/frontend/html/<pantalla>.html` → `https://agropeso-production.up.railway.app/html/<pantalla>.html`
- Cualquier otra dirección → el login de Railway.

La sesión no pasa de un sitio al otro: después de la redirección hay que iniciar sesión una vez.

Si cambia la dirección de la báscula (por ejemplo, con un dominio propio), hay que cambiar la constante `NUEVA` en los dos archivos de la rama `gh-pages`.

## Repositorio privado

Con el plan gratuito de GitHub, un repo privado no puede publicar Pages. **Pasar el repo a privado corta la redirección**, así que conviene hacerlo recién cuando los clientes ya usen la dirección nueva (o con un plan pago de GitHub). Railway sigue desplegando sin problema, siempre que su GitHub App tenga acceso al repo.
