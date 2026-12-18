"""gastos: lo que paga la báscula (luz, sueldos, combustible...), pagado o pendiente de vencer

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-18
"""
from alembic import op
import sqlalchemy as sa

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "gastos",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("fecha", sa.Date(), nullable=False),
        sa.Column("categoria", sa.String(50), nullable=False),
        sa.Column("monto", sa.Numeric(12, 2), nullable=False),
        sa.Column("descripcion", sa.String(200), nullable=True),
        sa.Column("periodo", sa.String(7), nullable=True),
        sa.Column("numero_factura", sa.String(50), nullable=True),
        sa.Column("vencimiento", sa.Date(), nullable=True),
        sa.Column("pagado", sa.Boolean(), nullable=False, server_default="0"),
        sa.Column("metodo_pago", sa.String(50), nullable=True),
    )
    op.create_index("ix_gastos_fecha", "gastos", ["fecha"])


def downgrade() -> None:
    op.drop_index("ix_gastos_fecha", table_name="gastos")
    op.drop_table("gastos")
