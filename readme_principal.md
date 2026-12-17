# AgroPeso
Es una plataforma web para la gestión de tickets de pesadas de la báscula pública. 

Para mantener el proyecto organizado, la documentación se ha dividido en los siguientes módulos. Por favor, consulta el archivo correspondiente según lo que necesites:

* 🏗️ **[Arquitectura y Diseño](.md/arquitectura_del_sistema.md):** Estructura de carpetas, responsabilidades de las capas (N-Capas) y el flujo de datos.
* 🔌 **[Documentación de la API](.md/documentacion_de_la_api.md):** Endpoints, esquemas JSON, códigos de respuesta y estados de los tickets.
* 🛠️ **[Guía de Desarrollo](.md/guia_de_desarrollo.md):** Instrucciones para levantar el entorno, base de datos, ejecución de la API y Tests.
* 🚀 **[Despliegue por báscula](.md/despliegue_por_bascula.md):** Cómo funciona la app en producción (un servidor por báscula), cómo dar de alta, actualizar y dar de baja una báscula.
* 📋 **[Historial de Tickets](.md/historial_de_tickets.md):** Registro detallado de la evolución del proyecto y los tickets de desarrollo completados.

---

## 📁 Estructura General del Proyecto

```text
AgroPeso/
├── .md/                 # Documentación del proyecto
├── backend/
│   ├── config/          # Conexión a BD y migraciones al arrancar
│   ├── middleware/      # Seguridad: usuario del token y permisos por rol
│   ├── migrations/      # Migraciones de Alembic
│   ├── models/          # Capa de dominio (Entidades y BD)
│   ├── repository/      # Capa de acceso a datos
│   ├── routers/         # Capa de presentación (Endpoints)
│   ├── schemas/         # Capa de presentación (Pydantic)
│   ├── services/        # Capa de lógica de negocio
│   ├── tests/           # Pruebas (Pytest)
│   ├── utils/           # Excepciones, hora local y backup automático
│   ├── alembic.ini
│   ├── crear_admin.py   # Crea el usuario admin (o le resetea la contraseña)
│   ├── create_table.py  # Crea o actualiza la base sin levantar la API
│   └── main.py          # Punto de entrada FastAPI (también sirve el frontend)
├── frontend/
│   ├── css/
│   ├── html/
│   ├── img/
│   └── js/
├── .venv/               # Entorno virtual
├── .env                 # Variables de entorno (no se sube)
├── .gitignore
├── requirements.txt      # Producción
└── requirements-dev.txt  # Tests y desarrollo (incluye requirements.txt)
```
