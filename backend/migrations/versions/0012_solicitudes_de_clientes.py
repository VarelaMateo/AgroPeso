"""solicitudes de clientes: pedir el cambio de empresa de una pesada o hacer una consulta

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-22
"""
from alembic import op
import sqlalchemy as sa

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "ticket_solicitudes",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("ticket_id", sa.Integer(), sa.ForeignKey("tickets.id"), nullable=False),
        sa.Column("usuario", sa.String(50), nullable=False),
        sa.Column("tipo", sa.String(20), nullable=False),
        sa.Column("supplier_id", sa.Integer(), sa.ForeignKey("suppliers.id"), nullable=True),
        sa.Column("mensaje", sa.String(500), nullable=True),
        sa.Column("creada_en", sa.DateTime(), nullable=False),
        sa.Column("estado", sa.String(10), nullable=False, server_default="pendiente"),
        sa.Column("respuesta", sa.String(500), nullable=True),
        sa.Column("resuelta_por", sa.String(50), nullable=True),
        sa.Column("resuelta_en", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_ticket_solicitudes_ticket_id", "ticket_solicitudes", ["ticket_id"])


def downgrade() -> None:
    op.drop_table("ticket_solicitudes")
