"""tablas iniciales (el esquema que existía antes de Alembic)

Revision ID: 0001
Revises:
Create Date: 2026-11-29
"""
from alembic import op
import sqlalchemy as sa

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "products",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("name"),
    )
    op.create_table(
        "suppliers",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("cuit", sa.String(length=11), nullable=True),
        sa.Column("phone", sa.String(length=20), nullable=True),
        # entre paréntesis: MySQL 8 solo acepta funciones como default de esa forma (MariaDB también)
        sa.Column("fecha_alta", sa.Date(), server_default=sa.text("(curdate())"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("cuit"),
        sa.UniqueConstraint("name"),
    )
    op.create_table(
        "facturas",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("numero_factura", sa.String(length=50), nullable=False),
        sa.Column("supplier_id", sa.Integer(), nullable=False),
        sa.Column("fecha_factura", sa.Date(), nullable=False),
        sa.Column("fecha_desde", sa.Date(), nullable=False),
        sa.Column("fecha_hasta", sa.Date(), nullable=False),
        sa.Column("total", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("pagado", sa.Boolean(), server_default="0", nullable=False),
        sa.Column("metodo_pago", sa.String(length=50), nullable=True),
        sa.ForeignKeyConstraint(["supplier_id"], ["suppliers.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("numero_factura"),
    )
    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("username", sa.String(length=50), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("rol", sa.String(length=10), nullable=False),
        sa.Column("supplier_id", sa.Integer(), nullable=True),
        sa.Column("activo", sa.Boolean(), server_default="1", nullable=False),
        sa.ForeignKeyConstraint(["supplier_id"], ["suppliers.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("username"),
    )
    op.create_table(
        "tickets",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("fecha", sa.Date(), server_default=sa.text("(curdate())"), nullable=False),
        sa.Column("chofer", sa.String(length=200), nullable=False),
        sa.Column("transporte", sa.String(length=50), nullable=True),
        sa.Column("patente", sa.String(length=11), nullable=True),
        sa.Column("supplier_id", sa.Integer(), nullable=False),
        sa.Column("product_id", sa.Integer(), nullable=True),
        sa.Column("peso_tara", sa.Integer(), nullable=False),
        sa.Column("peso_bruto", sa.Integer(), nullable=True),
        sa.Column("peso_neto", sa.Integer(), nullable=True),
        sa.Column("estado", sa.String(length=10), server_default="abierto", nullable=False),
        sa.Column("numero_ticket", sa.Integer(), nullable=True),
        sa.Column("facturado", sa.Boolean(), server_default="0", nullable=False),
        sa.Column("factura_id", sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(["factura_id"], ["facturas.id"]),
        sa.ForeignKeyConstraint(["product_id"], ["products.id"]),
        sa.ForeignKeyConstraint(["supplier_id"], ["suppliers.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("numero_ticket"),
    )


def downgrade() -> None:
    op.drop_table("tickets")
    op.drop_table("users")
    op.drop_table("facturas")
    op.drop_table("suppliers")
    op.drop_table("products")
