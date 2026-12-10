"""anulación de tickets: motivo, usuario y fecha

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-10
"""
from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("tickets", sa.Column("motivo_anulacion", sa.String(200), nullable=True))
    op.add_column("tickets", sa.Column("anulado_por", sa.String(50), nullable=True))
    op.add_column("tickets", sa.Column("anulado_en", sa.DateTime(), nullable=True))


def downgrade() -> None:
    op.drop_column("tickets", "anulado_en")
    op.drop_column("tickets", "anulado_por")
    op.drop_column("tickets", "motivo_anulacion")
