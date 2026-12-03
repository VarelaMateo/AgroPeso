from alembic import context

import models  # noqa: F401  (registra las tablas en Base.metadata)
from config.database import Base, engine

# Se usa el mismo engine de la API: la base la definen las variables DB_* del .env
with engine.connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata, compare_type=True)
    with context.begin_transaction():
        context.run_migrations()
