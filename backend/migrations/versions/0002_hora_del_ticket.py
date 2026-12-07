"""hora de entrada del ticket

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-07
"""
from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # nullable: los tickets ya cargados no tienen hora y no se inventa una
    op.add_column("tickets", sa.Column("hora", sa.Time(), nullable=True))


def downgrade() -> None:
    op.drop_column("tickets", "hora")
