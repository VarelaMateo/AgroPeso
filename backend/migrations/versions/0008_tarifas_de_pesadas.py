"""tarifas de pesadas: precios predeterminados (una sola fila) y precio a mano por pesada

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-16
"""
from alembic import op
import sqlalchemy as sa

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    tarifas = op.create_table(
        "tarifas",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("normal", sa.Numeric(12, 2), nullable=False),
        sa.Column("mas_de_55", sa.Numeric(12, 2), nullable=False),
        sa.Column("mas_de_60", sa.Numeric(12, 2), nullable=False),
        sa.Column("hacienda", sa.Numeric(12, 2), nullable=False),
    )
    op.bulk_insert(tarifas, [{"id": 1, "normal": 17000, "mas_de_55": 25000, "mas_de_60": 35000, "hacienda": 21000}])
    op.add_column("tickets", sa.Column("precio", sa.Numeric(12, 2), nullable=True))


def downgrade() -> None:
    op.drop_column("tickets", "precio")
    op.drop_table("tarifas")
