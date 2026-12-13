from sqlalchemy.dialects.postgresql import UUID

from app.extensions import db
from .mixins import UUIDPrimaryKeyMixin, TimestampMixin

POS_STAFF_ROLES = ("admin", "employee")


class PosStaff(db.Model, UUIDPrimaryKeyMixin, TimestampMixin):
    """Cuentas individuales del personal en el Punto de Venta (/venta-local).
    La dueña crea/desactiva cuentas desde el panel y cada venta registra quién la realizó."""

    __tablename__ = "pos_staff"

    name = db.Column(db.String(120), nullable=False)
    email = db.Column(db.String(255), unique=True, index=True, nullable=False)
    password_hash = db.Column(db.String(255), nullable=False)
    role = db.Column(db.String(20), nullable=False, default="employee")
    is_active = db.Column(db.Boolean, nullable=False, default=True)

    def __repr__(self):
        return f"<PosStaff {self.email} ({self.role})>"


class PosPushSubscription(db.Model, UUIDPrimaryKeyMixin, TimestampMixin):
    """Suscripciones Web Push (VAPID) de dispositivos de administradores para recibir
    notificaciones en tiempo real cada vez que se registra una venta en el POS."""

    __tablename__ = "pos_push_subscriptions"

    staff_id = db.Column(
        UUID(as_uuid=True),
        db.ForeignKey("pos_staff.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    endpoint = db.Column(db.Text, unique=True, nullable=False)
    p256dh = db.Column(db.Text, nullable=False)
    auth = db.Column(db.Text, nullable=False)
    device_label = db.Column(db.String(120), nullable=True)

    staff = db.relationship("PosStaff")

    def __repr__(self):
        return f"<PosPushSubscription {self.id}>"
