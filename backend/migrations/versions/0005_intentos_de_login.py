"""intentos fallidos de login por IP + usuario

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-10
"""
from alembic import op
import sqlalchemy as sa

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "intentos_login",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("clave", sa.String(120), nullable=False),
        sa.Column("momento", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_intentos_login_clave", "intentos_login", ["clave"])


def downgrade() -> None:
    op.drop_index("ix_intentos_login_clave", table_name="intentos_login")
    op.drop_table("intentos_login")
