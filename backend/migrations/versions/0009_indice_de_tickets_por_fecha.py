"""índice de tickets por fecha: los listados ordenan por fecha, hora e id y filtran por fecha

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-16
"""
from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index("ix_tickets_fecha_hora_id", "tickets", ["fecha", "hora", "id"])


def downgrade() -> None:
    op.drop_index("ix_tickets_fecha_hora_id", table_name="tickets")
