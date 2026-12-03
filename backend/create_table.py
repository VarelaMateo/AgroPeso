from config.migraciones import migrar

migrar()  # crea las tablas (o aplica las migraciones que falten) con Alembic
print("Base al día")
