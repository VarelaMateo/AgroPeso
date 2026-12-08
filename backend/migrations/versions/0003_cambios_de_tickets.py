"""registro de cambios en los tickets

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-08
"""
from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "ticket_cambios",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("ticket_id", sa.Integer(), sa.ForeignKey("tickets.id"), nullable=False),
        sa.Column("fecha_hora", sa.DateTime(), nullable=False),
        sa.Column("usuario", sa.String(50), nullable=False),
        sa.Column("campo", sa.String(30), nullable=False),
        sa.Column("antes", sa.String(200), nullable=True),
        sa.Column("despues", sa.String(200), nullable=True),
    )
    op.create_index("ix_ticket_cambios_ticket_id", "ticket_cambios", ["ticket_id"])


def downgrade() -> None:
    op.drop_table("ticket_cambios")
