# Documentación de la API (AgroPeso)

## Endpoints

| Método | Ruta | Descripción | Respuesta |
|---|---|---|---|
| **GET** | `/tickets/` | Lista los tickets, los más recientes primero. Filtros opcionales (se combinan): `estado`, `supplier_id` (se puede repetir para ver varias empresas: `?supplier_id=1&supplier_id=2`), `product_id`, `facturado`, `desde`, `hasta` (fechas `YYYY-MM-DD`) `buscar` (patente, chofer o nombre del proveedor) y `numero` (el N° propio del ticket, o el interno si no tiene uno). Paginación con `limit` (1–500) y `offset`; sin `limit` trae todo lo que coincide | `list[TicketResponse]` (200) |
| **GET** | `/tickets/resumen` | Totales de los tickets que coinciden con los mismos filtros, calculados en la base | `{cantidad, cerrados, abiertos, neto_cerrado}` (200) |
| **POST** | `/tickets/` | Registra una nueva pesada. Si se envía sin `peso_bruto` queda abierto. | `TicketResponse` (201) |
| **PATCH** | `/tickets/{ticket_id}/cerrar`| Registra la segunda pesada y cierra el ticket. | `TicketResponse` (200) |
| **PUT** | `/tickets/{ticket_id}` | Edita un ticket abierto o cerrado (solo admin), incluido su `numero_ticket`. Recalcula el neto. Guarda en `ticket_cambios` quién cambió cada campo y qué valor tenía. Número repetido: 409 | `TicketResponse` (200) |
| **GET** | `/tickets/{ticket_id}/cambios` | Historial de ediciones del ticket (solo admin), del más nuevo al más viejo. Inexistente: 404 | `list[{fecha_hora, usuario, campo, antes, despues}]` (200) |
| **GET** | `/config` | Nombre de la báscula (`NOMBRE_EMPRESA`, por defecto `AgroPeso`). Público, sin token | `{nombre_empresa}` (200) |
| **POST** | `/solicitudes/` | Solo cliente. Sobre una pesada suya: `{ticket_id, tipo, supplier_id?, mensaje?}`. `tipo` = `cambio_empresa` (con `supplier_id`, otra de sus empresas) o `consulta` (con `mensaje`, máximo 500). Pesada ajena: 404; anulada, o empresa ajena o la misma: 400; facturada o ya hay una pendiente igual: 409 | `SolicitudResponse` (201) |
| **GET** | `/solicitudes/mias` | Solo cliente: las que mandó ese usuario, con su estado y respuesta | `list[SolicitudResponse]` (200) |
| **GET** | `/solicitudes/pendientes` | Solo admin: las que faltan resolver, la más vieja primero, con su pesada | `list[SolicitudAdminResponse]` (200) |
| **PATCH** | `/solicitudes/{id}` | Solo admin: `{estado, respuesta?}`. `aprobada` cambia la empresa de la pesada (queda en su historial) o `rechazada` para un cambio; `respondida` (con `respuesta`) para una consulta. Ya resuelta o pesada facturada: 409 | `SolicitudAdminResponse` (200) |

---

## Esquemas de Datos

### Campos de `TicketCreate` (JSON de entrada)

| Campo | Tipo | Obligatorio | Regla |
|---|---|---|---|
| `chofer` | texto | Sí | No vacío, máximo 200 caracteres |
| `patente` | texto | No | Máximo 11 caracteres |
| `peso_tara` | entero | Sí | Mayor a 0 |
| `peso_bruto` | entero | No | Mayor a 0 |
| `supplier_id` | entero | Sí | Mayor a 0 |
| `product_id` | entero | No | Mayor a 0 |
| `transporte` | texto | No | Por defecto `"Equipo"`, máximo 50 caracteres |
| `numero_ticket` | entero | No | Único en la base de datos |
| `fecha` | fecha | No | Por defecto, la fecha de hoy (del servidor). No puede ser posterior a hoy (`400`) |
| `hora` | hora | No | Hora de entrada, `HH:MM` o `HH:MM:SS`. Por defecto, la hora de Argentina (el panel manda la local). Si la fecha es hoy, no puede ser posterior a la hora actual, con 5 minutos de margen (`400`) |

*Nota: `TicketResponse` (lo que sale) incluye los mismos campos, más `id`, `estado`, `peso_neto` (calculado) y `facturado` (`false` al crear; no se puede enviar al crear ni al editar).*

### Campos de `TicketUpdate` (JSON de entrada de `PUT /tickets/{id}`)

Reemplaza todos los campos editables: hay que mandar el ticket completo, no solo lo que cambia. Rechaza campos extra (`422`), por ejemplo `estado`, `peso_neto`, `fecha` o `id`.

| Campo | Tipo | Obligatorio | Regla |
|---|---|---|---|
| `chofer` | texto | Sí | No vacío (se recortan espacios), máximo 200 caracteres |
| `patente` | texto | No | Máximo 11 caracteres |
| `peso_tara` | entero | Sí | Mayor a 0 |
| `peso_bruto` | entero | No | Mayor a 0. `null` = el ticket queda abierto (no se permite en un ticket cerrado) |
| `supplier_id` | entero | Sí | Debe existir (si no, `404`) |
| `product_id` | entero | No | Si viene, debe existir (si no, `404`) |
| `fecha` | fecha | No | `YYYY-MM-DD`. Si no se manda, se conserva la que tenía. No puede ser posterior a hoy (`400`) |
| `hora` | hora | No | `HH:MM`. Si no se manda, se conserva la que tenía. No puede quedar posterior a la hora actual (`400`) |

---

## Estados del Ticket

| Estado | Significado | Datos |
|---|---|---|
| `abierto` | Se registró solo la primera pesada (la tara) | `peso_bruto` y `peso_neto` vacíos (`null`) |
| `cerrado` | Se registró la segunda pesada (el peso bruto) | `peso_neto = peso_bruto - peso_tara` |

**Reglas de negocio:**
* La primera pesada es la tara. El estado lo decide el servicio; el cliente no puede enviarlo.
* Un ticket solo se puede cerrar si existe, está abierto y el peso bruto es mayor a la tara.
* Al **editar** (`PUT`): sin `peso_bruto` el ticket queda abierto; con `peso_bruto` tiene que ser mayor a la tara, el ticket queda cerrado y el neto se recalcula. Un ticket cerrado no se puede reabrir mandando `peso_bruto: null` (`400`).

---

## Códigos de Respuesta HTTP

| Código | Cuándo ocurre |
|---|---|
| **200 / 201** | La operación se realizó correctamente. |
| **400** | Violación de regla de negocio (ej: bruto no es mayor a la tara, ticket ya cerrado, fecha posterior a hoy, `supplier_id` o `product_id` inexistente). |
| **404** | No existe el ticket solicitado. Al editar un ticket, también si no existe el `supplier_id` o `product_id` enviado. |
| **409** | Ya existe un proveedor, producto o usuario con ese nombre (sin distinguir mayúsculas). |
| **422** | El JSON no cumple el formato (tipos incorrectos, valores negativos, filtro de estado inválido). |
| **500** | Error interno (ej: `numero_ticket` repetido, rechazado por MySQL). |

---
#### Autorización y Permisos en Tickets

Todos los endpoints de `/tickets` requieren el token JWT: en el encabezado `Authorization: Bearer <token>` o en la cookie `access_token` que deja el login (la usan las pantallas).

| Endpoint | Admin | Cliente | Sin token |
|---|---|---|---|
| `POST /tickets/` | Permitido | 403 Forbidden | 401 Unauthorized |
| `PATCH /tickets/{id}/cerrar` | Permitido | 403 Forbidden | 401 Unauthorized |
| `PUT /tickets/{id}` | Permitido | 403 Forbidden | 401 Unauthorized |
| `GET /tickets/{id}/cambios` | Permitido | 403 Forbidden | 401 Unauthorized |
| `GET /tickets/` | Todos los tickets | Solo los de su `supplier_id` | 401 Unauthorized |
| `GET /tickets/resumen` | Todos los tickets | Solo los de su `supplier_id` (ignora otro `supplier_id`) | 401 Unauthorized |
| `GET /tickets/{id}` | Cualquier ticket | Solo si pertenece a su `supplier_id` (si no, 404) | 401 Unauthorized |

**Códigos de seguridad adicionales:**
- **401 Unauthorized:** No se envió token, o el token es inválido, fue alterado o está vencido.
- **403 Forbidden:** El usuario está autenticado como `cliente` e intenta realizar una operación exclusiva de `admin`.
- **404 Not Found (por visibilidad):** Si un cliente consulta por ID un ticket de otro proveedor, se devuelve 404 para no revelar que ese registro existe.
---

## Ejemplos de Solicitudes

**Abrir un ticket (`POST /tickets/`, sin `peso_bruto`):**
```json
{
  "chofer": "Ivan Derio",
  "patente": "HKN279",
  "peso_tara": 15160,
  "supplier_id": 1
}
```
*Respuesta (201): Devuelve el ticket con `"estado": "abierto"` y pesos neto/bruto en `null`.*

**Cerrar el ticket (`PATCH /tickets/1/cerrar`):**
```json
{
  "peso_bruto": 48260
}
```
*Respuesta (200): Devuelve el ticket con `"estado": "cerrado"`, `"peso_bruto": 48260` y `"peso_neto": 33100`.*

**Editar el ticket (`PUT /tickets/1`), corrigiendo la tara:**
```json
{
  "chofer": "Ivan Derio",
  "patente": "HKN279",
  "peso_tara": 16000,
  "peso_bruto": 48260,
  "supplier_id": 1,
  "product_id": null
}
```
*Respuesta (200): `"estado": "cerrado"` y `"peso_neto": 32260` (recalculado).*

---

## Facturas

Una factura agrupa las pesadas que el admin **elige a mano** (`ticket_ids`) de un proveedor, sin facturar ni pagar por separado: las cerradas y también las abiertas (se cobran aunque el camión no vuelva; si vuelve, se cierra igual y sigue en su factura). Las anuladas nunca entran. El período (`fecha_desde` / `fecha_hasta`) lo calcula el servidor: va de la primera a la última pesada elegida. Al crearla, esas pesadas quedan con `facturado = true` y `factura_id` apuntando a ella (en una sola transacción). `TicketResponse` incluye `factura_id`.

#### Endpoints (todos solo admin: `403` para clientes, `401` sin token)

| Método | Ruta | Descripción | Respuesta |
|---|---|---|---|
| **POST** | `/facturas/` | Crea la factura con las pesadas elegidas | `FacturaResponse` (201) |
| **GET** | `/facturas/` | Historial, de la más nueva a la más vieja. Filtro opcional `?supplier_id=` | `list[FacturaResponse]` (200) |
| **PATCH** | `/facturas/{factura_id}/pago` | Registra el cobro (o la vuelve a pendiente) | `FacturaResponse` (200) |
| **DELETE** | `/facturas/{factura_id}` | Anula la factura: la borra y sus pesadas vuelven a quedar sin facturar | 204 |

#### `FacturaCreate` (rechaza campos extra, recorta espacios)

| Campo | Tipo | Obligatorio | Regla |
|---|---|---|---|
| `supplier_id` | entero | Sí | Debe existir (si no, `404`) |
| `numero_factura` | texto | Sí | 1 a 50 caracteres. Único (si se repite, `409`) |
| `fecha_factura` | fecha | Sí | `YYYY-MM-DD` |
| `ticket_ids` | lista de enteros | Sí | Las pesadas a facturar: de 1 a 1000, sin repetir (`422`) |
| `total` | número | Sí | Mayor a 0, se redondea a 2 decimales |
| `pagado` | booleano | No | Por defecto `false` (pendiente) |
| `metodo_pago` | texto | Si `pagado` | `Efectivo`, `Transferencia`, `Cheque`, `E-Cheq` o `Cuenta Corriente`. Obligatorio si está pagada (`422`); si está pendiente no se guarda |

Si alguna pesada no existe o es de otro proveedor responde `400`; si alguna ya no se puede facturar (anulada, facturada o pagada por separado desde que se eligió) responde `409`. En los dos casos no se guarda nada.

```json
{ "supplier_id": 1, "numero_factura": "0001-00000142", "fecha_factura": "2026-11-20",
  "ticket_ids": [101, 102, 115], "total": 1250000.50,
  "pagado": true, "metodo_pago": "Transferencia" }
```

#### `FacturaPagoUpdate` (rechaza campos extra)

```json
{ "pagado": true, "metodo_pago": "Efectivo" }
```

Misma regla de `metodo_pago`. Factura inexistente: `404`.

#### `FacturaResponse`

Todos los campos de la factura más `id` y `cantidad_tickets` (pesadas incluidas).

---

## Gastos

Lo que paga la báscula (luz, internet, sueldos, combustible...). Cada gasto está **pagado** (con su método) o **pendiente**; si tiene vencimiento, la pantalla `gastos.html` lo marca como vencido o por vencer. Se puede editar y borrar.

#### Endpoints (todos solo admin: `403` para clientes y empleados, `401` sin token)

| Método | Ruta | Descripción | Respuesta |
|---|---|---|---|
| **GET** | `/gastos/` | Todos los gastos, del más nuevo al más viejo (por `fecha`) | `list[GastoResponse]` (200) |
| **POST** | `/gastos/` | Carga un gasto | `GastoResponse` (201) |
| **PUT** | `/gastos/{gasto_id}` | Edita un gasto (reemplaza todos los campos) | `GastoResponse` (200) |
| **PATCH** | `/gastos/{gasto_id}/pago` | Lo marca pagado (o lo vuelve a pendiente) | `GastoResponse` (200) |
| **DELETE** | `/gastos/{gasto_id}` | Lo borra | 204 |

Gasto inexistente: `404`.

#### `GastoCreate` (rechaza campos extra, recorta espacios; un texto vacío cuenta como `null`)

| Campo | Tipo | Obligatorio | Regla |
|---|---|---|---|
| `fecha` | fecha | Sí | `YYYY-MM-DD` |
| `categoria` | texto | Sí | 1 a 50 caracteres. Libre: la pantalla sugiere las ya usadas y unas comunes (Luz, Sueldos...) |
| `monto` | número | Sí | Mayor a 0, se redondea a 2 decimales |
| `descripcion` | texto | No | Hasta 200 caracteres |
| `periodo` | texto | No | El mes que paga una factura mensual: `YYYY-MM` (`422` si no) |
| `numero_factura` | texto | No | Hasta 50 caracteres |
| `vencimiento` | fecha | No | `YYYY-MM-DD` |
| `pagado` | booleano | No | Por defecto `false` (pendiente) |
| `metodo_pago` | texto | Si `pagado` | `Efectivo`, `Transferencia`, `Cheque`, `E-Cheq` o `Cuenta Corriente`. Obligatorio si está pagado (`422`); si está pendiente no se guarda |

```json
{ "fecha": "2026-12-05", "categoria": "Luz", "monto": 185000.50, "descripcion": "EPE báscula",
  "periodo": "2026-11", "numero_factura": "0003-00012345", "vencimiento": "2026-12-20",
  "pagado": false }
```

#### `GastoPagoUpdate` (rechaza campos extra)

```json
{ "pagado": true, "metodo_pago": "Transferencia" }
```

#### `GastoResponse`

Todos los campos de `GastoCreate` más `id`.

---

## Proveedores

#### Endpoints

| Método | Ruta | Descripción | Respuesta |
|---|---|---|---|
| GET | `/suppliers/` | Lista los proveedores, ordenados por nombre | `list[SupplierResponse]` (200) |
| POST | `/suppliers/` | Crea un proveedor. Si el nombre ya existe (sin distinguir mayúsculas) responde 409 | `SupplierResponse` (201) |
| PUT | `/suppliers/{id}` | Renombra un proveedor. 404 si no existe; 409 si el nombre es de otro proveedor | `SupplierResponse` (200) |
| PATCH | `/suppliers/{id}/contacto` | Guarda CUIT y teléfono (`SupplierContacto`). Los dos son opcionales: vacío o `null` borra el dato. 404 si no existe; 409 si el CUIT es de otro proveedor; 422 si el formato no es válido | `SupplierResponse` (200) |
| DELETE | `/suppliers/{id}` | Borra un proveedor. 404 si no existe; 409 si tiene tickets, facturas o clientes | sin cuerpo (204) |

#### Autorización y Permisos en Proveedores

| Endpoint | Admin | Cliente | Sin token |
|---|---|---|---|
| `GET /suppliers/` | ✅ | ✅ | 401 |
| `POST /suppliers/` | ✅ | 403 | 401 |
| `PUT /suppliers/{id}` | ✅ | 403 | 401 |
| `PATCH /suppliers/{id}/contacto` | ✅ | 403 | 401 |
| `DELETE /suppliers/{id}` | ✅ | 403 | 401 |

---

## Productos

#### Endpoints

| Método | Ruta | Descripción | Respuesta |
|---|---|---|---|
| GET | `/products/` | Lista los productos, ordenados por nombre | `list[ProductResponse]` (200) |
| POST | `/products/` | Crea un producto. Si el nombre ya existe (sin distinguir mayúsculas) responde 409 | `ProductResponse` (201) |
| PUT | `/products/{id}` | Renombra un producto. 404 si no existe; 409 si el nombre es de otro producto | `ProductResponse` (200) |
| DELETE | `/products/{id}` | Borra un producto. 404 si no existe; 409 si tiene tickets | sin cuerpo (204) |

#### Autorización y Permisos en Productos

| Endpoint | Admin | Cliente | Sin token |
|---|---|---|---|
| `GET /products/` | ✅ | ✅ | 401 |
| `POST /products/` | ✅ | 403 | 401 |
| `PUT /products/{id}` | ✅ | 403 | 401 |
| `DELETE /products/{id}` | ✅ | 403 | 401 |

#### Esquemas

| Esquema | Campo | Tipo | Regla |
|---|---|---|---|
| `ProductCreate` | `name` | texto | Obligatorio, sin espacios en los extremos, no vacío, máx 200 caracteres. (Forbid extra) |
| `ProductResponse` | `id` | entero | Asignado por la base de datos |
| `ProductResponse` | `name` | texto | Nombre del producto |

Al crear un ticket, `product_id` es opcional; si se envía y no existe, la API responde 400.

---

## Usuarios

#### Endpoints

| Método | Ruta | Descripción | Respuesta |
|---|---|---|---|
| GET | `/users/` | Lista los clientes (rol `cliente`) ordenados por usuario, con `activo` | `list[UserResponse]` (200) |
| POST | `/users/` | Da de alta un usuario con rol `cliente` asociado a un proveedor | `UserResponse` (201) |
| PUT | `/users/` | Cambia la contraseña y el proveedor de un cliente existente (se busca por `username`) | `UserResponse` (200) |
| DELETE | `/users/{username}?supplier_id=` | Baja lógica de un cliente: deja de poder entrar | sin cuerpo (204) |

#### Autorización y Permisos en Usuarios

| Endpoint | Admin | Cliente | Sin token |
|---|---|---|---|
| `GET /users/` | ✅ | 403 | 401 |
| `POST /users/` | ✅ | 403 | 401 |
| `PUT /users/` | ✅ | 403 | 401 |
| `DELETE /users/{username}` | ✅ | 403 | 401 |

#### Esquema de entrada `ClienteCreate`

| Campo | Tipo | Obligatorio | Regla |
|---|---|---|---|
| `username` | texto | Sí | Sin espacios en los extremos, entre 3 y 50 caracteres. Único (sin distinguir mayúsculas) |
| `password` | texto | Sí | Mínimo 6 caracteres y máximo 72 bytes (límite de bcrypt). **No se recorta** |
| `supplier_id` | entero | Sí | Mayor a 0 y debe existir |

El rol no se envía: el servidor siempre crea un `cliente` (`extra="forbid"`, mandar `rol` da 422). La respuesta (`UserResponse`) devuelve `id`, `username`, `rol` y `supplier_id`; nunca la contraseña ni su hash.

| Código | Cuándo ocurre |
|---|---|
| 201 | Cliente creado |
| 400 | `supplier_id` inexistente |
| 409 | Ya existe un usuario con ese nombre |
| 422 | Formato inválido (usuario corto/largo, contraseña corta o de más de 72 bytes, campos extra) |

**Modificar un cliente (`PUT /users/`):** mismo cuerpo y mismas reglas que el alta. Busca el usuario por `username` (sin distinguir mayúsculas) y le reemplaza contraseña y proveedor; el nombre de usuario no cambia. Solo modifica usuarios con rol `cliente`. En el panel se usa desde el mismo formulario de alta: si el `POST` responde 409, se pregunta al admin si quiere modificar el usuario existente.

| Código | Cuándo ocurre |
|---|---|
| 200 | Cliente modificado |
| 400 | `supplier_id` inexistente, o el usuario no es `cliente` |
| 404 | No existe un usuario con ese nombre |
| 422 | Formato inválido (mismas reglas que el alta) |

Si el cliente estaba desactivado, `PUT /users/` lo reactiva.

**Eliminar un cliente (`DELETE /users/{username}?supplier_id=`):** baja lógica, pone `activo = false` y no borra nada (ni el usuario ni sus tickets). El `supplier_id` es obligatorio y tiene que ser el del usuario, para no desactivar a otro por error. El login de un usuario desactivado responde `401`, igual que uno inexistente.

| Código | Cuándo ocurre |
|---|---|
| 204 | Cliente desactivado |
| 400 | El usuario no es de ese proveedor, o no es `cliente` |
| 404 | No existe un usuario con ese nombre |
| 422 | Falta `supplier_id` |

**Ejemplo (`POST /users/`):**
```json
{
  "username": "berg",
  "password": "clave123",
  "supplier_id": 1
}
```

---

## Copia de seguridad (Backup)

#### Endpoints

| Método | Ruta | Descripción | Respuesta |
|---|---|---|---|
| GET | `/backup/descargar` | Descarga un volcado completo de la base en SQL (`INSERT INTO ...`) | Archivo `.sql` (200) |

#### Autorización y Permisos en Backup

| Endpoint | Admin | Cliente | Sin token |
|---|---|---|---|
| `GET /backup/descargar` | ✅ | 403 | 401 |

#### Respuesta

* `Content-Type: application/octet-stream`
* `Content-Disposition: attachment; filename="agropeso_backup_YYYY-MM-DD.sql"` (fecha del servidor). La API lo expone por CORS (`expose_headers`) para que el panel lea el nombre.
* Contenido, en este orden para respetar las claves foráneas: `suppliers`, `products`, `users`, `tickets`, cada tabla ordenada por `id`. Empieza con comentarios de metadatos:

```sql
-- AgroPeso: copia de seguridad completa
-- fecha_generacion: 2026-11-20T19:04:08
-- total_proveedores: 6
-- total_productos: 2
-- total_usuarios: 3
-- total_tickets: 11
...
SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;
INSERT INTO suppliers (id, name, cuit, phone, fecha_alta) VALUES (1, 'Berg', NULL, NULL, '2026-11-01');
...
SET FOREIGN_KEY_CHECKS = 1;
```

> ⚠️ Incluye los `password_hash` de los usuarios (hacen falta para restaurar los accesos). El archivo debe guardarse en un lugar seguro.

---

## Autenticación (Auth)

#### Endpoints

| Método | Ruta | Descripción | Entrada | Respuesta |
|---|---|---|---|---|
| POST | `/auth/login` | Inicia sesión y emite un token JWT | `application/x-www-form-urlencoded` (`username`, `password`) | `{"access_token": "...", "token_type": "bearer"}` (200) y cookie `access_token` (HttpOnly, SameSite=Strict) |
| POST | `/auth/logout` | Borra la cookie de sesión | — | 204 |

#### Detalles del Token y Respuestas

- **Formato de entrada:** Recibe datos de formulario (`OAuth2PasswordRequestForm`), no JSON.
- **Contenido del JWT (Payload):** Incluye `username`, `rol`, `supplier_id` y `exp` (vencimiento). El token está firmado pero no cifrado, por lo que no contiene datos sensibles.

| Código | Cuándo ocurre |
|---|---|
| 200 | Credenciales válidas; devuelve el `access_token` |
| 401 | `Usuario o contraseña incorrectos` (mismo mensaje para usuario inexistente o clave errónea por seguridad) |
| 422 | Faltan los campos `username` o `password` en el formulario |

#### Esquemas

| Esquema | Campo | Tipo | Regla |
|---|---|---|---|
| `SupplierCreate` | `name` | texto | Obligatorio, sin espacios en los extremos, no vacío, máx 200 caracteres. (Forbid extra) |
| `SupplierResponse` | `id` | entero | Asignado por la base de datos |
| `SupplierResponse` | `name` | texto | Nombre del proveedor |
| `SupplierResponse` | `cuit` | texto o null | 11 números, sin guiones |
| `SupplierResponse` | `telefono` | texto o null | Teléfono de contacto (columna `phone`) |
| `SupplierContacto` | `cuit` | texto o null | Opcional. Acepta con o sin guiones/espacios; se guarda con los 11 números. Único entre proveedores. (Forbid extra) |
| `SupplierContacto` | `telefono` | texto o null | Opcional. Hasta 20 caracteres: números, espacios, `+`, `-` y paréntesis |

**Ejemplo de creación (`POST /suppliers/`):**

Petición:
```json
{
  "name": "Berg"
}
 ```

---

## Pendientes conocidos
* Si el `numero_ticket` está repetido, MySQL rechaza la operación y la API responde 500. Falta traducirlo a un error controlado.
* Asunción: La primera pesada es la tara. Revaluar si hay camiones que llegan cargados.
* Paginación pendiente para el `GET /tickets/`.
