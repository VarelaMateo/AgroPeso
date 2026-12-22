"""empresas por cliente: un cliente puede ver las pesadas de varios proveedores

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-19
"""
from alembic import op
import sqlalchemy as sa

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "user_suppliers",
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("supplier_id", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["supplier_id"], ["suppliers.id"]),
        sa.PrimaryKeyConstraint("user_id", "supplier_id"),
    )
    # Cada cliente conserva la empresa que ya tenía
    op.execute("INSERT INTO user_suppliers (user_id, supplier_id) "
               "SELECT id, supplier_id FROM users WHERE supplier_id IS NOT NULL")

    # MySQL no deja borrar la columna sin borrar antes su clave foránea, y el nombre lo puso la base
    for fk in sa.inspect(op.get_bind()).get_foreign_keys("users"):
        if fk["constrained_columns"] == ["supplier_id"]:
            op.drop_constraint(fk["name"], "users", type_="foreignkey")
    op.drop_column("users", "supplier_id")


def downgrade() -> None:
    op.add_column("users", sa.Column("supplier_id", sa.Integer(), nullable=True))
    op.create_foreign_key("users_supplier_id_fk", "users", "suppliers", ["supplier_id"], ["id"])
    # El esquema viejo admite una sola empresa: queda la de menor id, las demás se pierden
    op.execute("UPDATE users SET supplier_id = "
               "(SELECT MIN(us.supplier_id) FROM user_suppliers us WHERE us.user_id = users.id)")
    op.drop_table("user_suppliers")
