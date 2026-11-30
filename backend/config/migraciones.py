from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import inspect

from config.database import engine

REVISION_BASE = "0001"  # el esquema que ya tenían las bases creadas antes de Alembic


def migrar() -> None:
    """Lleva la base a la última migración. Se corre al arrancar la API (local y Railway)."""
    config = Config(str(Path(__file__).resolve().parent.parent / "alembic.ini"))
    tablas = inspect(engine).get_table_names()
    # Base creada con create_table.py + ALTER TABLE a mano: ya tiene la 0001, solo se la marca
    if "users" in tablas and "alembic_version" not in tablas:
        command.stamp(config, REVISION_BASE)
    command.upgrade(config, "head")
