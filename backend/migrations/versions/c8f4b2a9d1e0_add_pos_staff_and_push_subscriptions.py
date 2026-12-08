"""add pos_staff, pos_push_subscriptions, and orders.sold_by_staff_id

Revision ID: c8f4b2a9d1e0
Revises: a3631cd7df6a
Create Date: 2026-12-08 15:52:00.000000

"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "c8f4b2a9d1e0"
down_revision = "a3631cd7df6a"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "pos_staff",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("role", sa.String(length=20), nullable=False, server_default="employee"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("email"),
    )
    op.create_index("ix_pos_staff_email", "pos_staff", ["email"], unique=True)

    op.create_table(
        "pos_push_subscriptions",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("staff_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("endpoint", sa.Text(), nullable=False),
        sa.Column("p256dh", sa.Text(), nullable=False),
        sa.Column("auth", sa.Text(), nullable=False),
        sa.Column("device_label", sa.String(length=120), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["staff_id"], ["pos_staff.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("endpoint"),
    )
    op.create_index("ix_pos_push_subscriptions_staff_id", "pos_push_subscriptions", ["staff_id"], unique=False)

    with op.batch_alter_table("orders", schema=None) as batch_op:
        batch_op.add_column(sa.Column("sold_by_staff_id", postgresql.UUID(as_uuid=True), nullable=True))
        batch_op.create_index("ix_orders_sold_by_staff_id", ["sold_by_staff_id"], unique=False)
        batch_op.create_foreign_key(
            "fk_orders_sold_by_staff_id",
            "pos_staff",
            ["sold_by_staff_id"],
            ["id"],
            ondelete="SET NULL",
        )


def downgrade():
    with op.batch_alter_table("orders", schema=None) as batch_op:
        batch_op.drop_constraint("fk_orders_sold_by_staff_id", type_="foreignkey")
        batch_op.drop_index("ix_orders_sold_by_staff_id")
        batch_op.drop_column("sold_by_staff_id")

    op.drop_index("ix_pos_push_subscriptions_staff_id", table_name="pos_push_subscriptions")
    op.drop_table("pos_push_subscriptions")

    op.drop_index("ix_pos_staff_email", table_name="pos_staff")
    op.drop_table("pos_staff")
