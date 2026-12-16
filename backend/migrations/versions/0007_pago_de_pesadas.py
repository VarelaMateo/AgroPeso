"""pago por pesada: las pesadas sin facturar se pueden pagar por separado

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-15
"""
from alembic import op
import sqlalchemy as sa

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("tickets", sa.Column("pagado", sa.Boolean(), nullable=False, server_default="0"))
    op.add_column("tickets", sa.Column("metodo_pago", sa.String(50), nullable=True))
    op.add_column("tickets", sa.Column("monto_pagado", sa.Numeric(12, 2), nullable=True))


def downgrade() -> None:
    op.drop_column("tickets", "monto_pagado")
    op.drop_column("tickets", "metodo_pago")
    op.drop_column("tickets", "pagado")
