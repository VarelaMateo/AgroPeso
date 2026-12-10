"""anulación de facturas: se marcan como anuladas (motivo, usuario y fecha) en vez de borrarse

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-10
"""
from alembic import op
import sqlalchemy as sa

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("facturas", sa.Column("anulada", sa.Boolean(), nullable=False, server_default="0"))
    op.add_column("facturas", sa.Column("motivo_anulacion", sa.String(200), nullable=True))
    op.add_column("facturas", sa.Column("anulado_por", sa.String(50), nullable=True))
    op.add_column("facturas", sa.Column("anulado_en", sa.DateTime(), nullable=True))


def downgrade() -> None:
    op.drop_column("facturas", "anulado_en")
    op.drop_column("facturas", "anulado_por")
    op.drop_column("facturas", "motivo_anulacion")
    op.drop_column("facturas", "anulada")
