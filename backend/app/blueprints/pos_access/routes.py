import time

from flask import jsonify, request, make_response, current_app, g
from sqlalchemy.exc import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash

from app.extensions import db
from app.models import Setting, Product, Order, PosStaff, PosPushSubscription, POS_STAFF_ROLES
from app.utils.decorators import (
    pos_access_required,
    pos_admin_required,
    issue_pos_access_token,
    POS_ACCESS_COOKIE_NAME,
    POS_ACCESS_MAX_AGE,
)
from app.utils.serializers import serialize_products, serialize_order
from app.utils.pos_sale import execute_pos_sale, PosSaleError
from app.utils.stats import get_admin_stats_data
from app.utils.web_push import get_vapid_keys, send_push_sync, notify_admins_sale_async

from . import pos_access_bp

MAX_FAILED_ATTEMPTS = 5
LOCKOUT_SECONDS = 60

# Contador de intentos fallidos en memoria del proceso, por IP: {ip: (fallos, hasta_cuando_bloqueado)}.
# ProxyFix (x_for=1) garantiza que request.remote_addr use el IP del proxy de Render y no
# un X-Forwarded-For inyectado por el atacante.
_failed_attempts = {}


def _client_ip():
    return request.remote_addr or "unknown"


def _serialize_staff(staff: PosStaff, sales_count=None):
    data = {
        "id": str(staff.id),
        "name": staff.name,
        "email": staff.email,
        "role": staff.role,
        "is_active": staff.is_active,
        "created_at": staff.created_at.isoformat() if staff.created_at else None,
    }
    if sales_count is not None:
        data["sales_count"] = sales_count
    return data


def _build_login_response(role, staff=None):
    token = issue_pos_access_token(role=role, staff=staff)
    body = {
        "ok": True,
        "role": role,
        "token": token,
        "staff": _serialize_staff(staff) if staff else None,
    }
    response = make_response(jsonify(body))
    response.set_cookie(
        POS_ACCESS_COOKIE_NAME,
        token,
        httponly=True,
        samesite=current_app.config["COOKIE_SAMESITE"],
        secure=current_app.config["COOKIE_SECURE"],
        max_age=POS_ACCESS_MAX_AGE,
    )
    return response


@pos_access_bp.post("/login")
def login():
    ip = _client_ip()
    fails, locked_until = _failed_attempts.get(ip, (0, 0))
    if locked_until and time.time() < locked_until:
        wait = int(locked_until - time.time())
        return jsonify({"message": f"Demasiados intentos. Espera {wait} segundos."}), 429

    data = request.get_json() or {}
    email = (data.get("email") or "").strip().lower()
    password_raw = str(data.get("password") or "")

    # 1. Inicio de sesión individual por correo + contraseña (nuevo flujo principal)
    if email:
        staff = PosStaff.query.filter_by(email=email).first()
        if not staff or not check_password_hash(staff.password_hash, password_raw):
            fails += 1
            locked_until = time.time() + LOCKOUT_SECONDS if fails >= MAX_FAILED_ATTEMPTS else 0
            _failed_attempts[ip] = (fails, locked_until)
            return jsonify({"message": "Correo o contraseña incorrectos."}), 401
        if not staff.is_active:
            return jsonify({"message": "Esta cuenta está desactivada. Contacta al administrador."}), 403

        _failed_attempts.pop(ip, None)
        return _build_login_response(role=staff.role, staff=staff)

    # 2. Respaldo compatible: acceso con PIN de tienda
    admin_setting = Setting.query.get("pos_access_pin_hash")
    emp_setting = Setting.query.get("pos_access_employee_pin_hash")

    if not admin_setting or not admin_setting.value:
        return jsonify({"message": "Ingresa con tu correo y contraseña, o configura el PIN en Ajustes."}), 400

    password_stripped = password_raw.strip()
    password_space = password_stripped + " "

    role = None
    if (
        check_password_hash(admin_setting.value, password_stripped)
        or check_password_hash(admin_setting.value, password_raw)
        or check_password_hash(admin_setting.value, password_space)
    ):
        role = "admin"
    elif emp_setting and emp_setting.value and (
        check_password_hash(emp_setting.value, password_stripped)
        or check_password_hash(emp_setting.value, password_raw)
        or check_password_hash(emp_setting.value, password_space)
    ):
        role = "employee"

    if not role:
        fails += 1
        locked_until = time.time() + LOCKOUT_SECONDS if fails >= MAX_FAILED_ATTEMPTS else 0
        _failed_attempts[ip] = (fails, locked_until)
        return jsonify({"message": "PIN incorrecto."}), 401

    _failed_attempts.pop(ip, None)
    return _build_login_response(role=role, staff=None)


@pos_access_bp.post("/logout")
def logout():
    response = make_response(jsonify({"message": "Sesión cerrada."}))
    response.delete_cookie(
        POS_ACCESS_COOKIE_NAME,
        samesite=current_app.config["COOKIE_SAMESITE"],
        secure=current_app.config["COOKIE_SECURE"],
    )
    return response


@pos_access_bp.get("/me")
@pos_access_required
def me():
    staff = None
    if getattr(g, "pos_staff_id", None):
        staff = {
            "id": g.pos_staff_id,
            "name": g.pos_staff_name,
            "email": g.pos_staff_email,
            "role": g.pos_role,
        }
    return jsonify({"ok": True, "role": getattr(g, "pos_role", "admin"), "staff": staff})


@pos_access_bp.get("/products")
@pos_access_required
def list_products():
    # El costo/margen es dato interno -- solo el administrador lo ve.
    is_admin = getattr(g, "pos_role", None) == "admin"
    products = Product.query.order_by(Product.name).all()
    return jsonify({"products": serialize_products(products, include_cost_price=is_admin)})


@pos_access_bp.get("/stats")
@pos_admin_required
def stats():
    period = request.args.get("period", "all")
    staff_id = request.args.get("staff_id") or None
    return jsonify(get_admin_stats_data(period=period, staff_id=staff_id))


@pos_access_bp.post("/sale")
@pos_access_required
def sale():
    data = request.get_json() or {}
    staff_id = getattr(g, "pos_staff_id", None)
    seller_name = getattr(g, "pos_staff_name", None) or ("Administrador" if g.pos_role == "admin" else "Cajero")
    try:
        order = execute_pos_sale(
            data.get("items") or [],
            data.get("payment_method"),
            data.get("customer_name"),
            shipping=data.get("shipping"),
            shipping_cost=data.get("shipping_cost"),
            sold_by_staff_id=staff_id,
        )
    except PosSaleError as e:
        return jsonify({"message": str(e)}), 400

    # Notifica en tiempo real (en segundo plano) a todos los celulares suscritos de la dueña.
    notify_admins_sale_async(order, seller_name)
    return jsonify({"order": serialize_order(order)}), 201


# --- Gestión de Equipo / Vendedores (solo Administrador) ---

@pos_access_bp.get("/staff")
@pos_admin_required
def list_staff():
    staff_rows = PosStaff.query.order_by(PosStaff.is_active.desc(), PosStaff.name.asc()).all()
    counts = dict(
        db.session.query(Order.sold_by_staff_id, db.func.count(Order.id))
        .filter(Order.sold_by_staff_id.isnot(None))
        .group_by(Order.sold_by_staff_id)
        .all()
    )
    return jsonify({"staff": [_serialize_staff(s, sales_count=counts.get(s.id, 0)) for s in staff_rows]})


@pos_access_bp.post("/staff")
@pos_admin_required
def create_staff():
    data = request.get_json() or {}
    name = (data.get("name") or "").strip()
    email = (data.get("email") or "").strip().lower()
    password = str(data.get("password") or "")
    role = (data.get("role") or "employee").strip()

    if not name:
        return jsonify({"message": "El nombre es requerido."}), 400
    if not email or "@" not in email or "." not in email.split("@")[-1]:
        return jsonify({"message": "Ingresa un correo válido."}), 400
    if len(password) < 6:
        return jsonify({"message": "La contraseña debe tener al menos 6 caracteres."}), 400
    if role not in POS_STAFF_ROLES:
        return jsonify({"message": "Rol inválido. Usa 'admin' o 'employee'."}), 400

    staff = PosStaff(
        name=name,
        email=email,
        password_hash=generate_password_hash(password),
        role=role,
        is_active=True,
    )
    db.session.add(staff)
    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        return jsonify({"message": "Ya existe un trabajador con ese correo."}), 400

    return jsonify({"staff": _serialize_staff(staff, sales_count=0)}), 201


@pos_access_bp.patch("/staff/<staff_id>")
@pos_admin_required
def update_staff(staff_id):
    staff = PosStaff.query.get_or_404(staff_id)
    data = request.get_json() or {}

    if "name" in data:
        name = (data.get("name") or "").strip()
        if not name:
            return jsonify({"message": "El nombre no puede estar vacío."}), 400
        staff.name = name

    if "email" in data:
        email = (data.get("email") or "").strip().lower()
        if not email or "@" not in email:
            return jsonify({"message": "Ingresa un correo válido."}), 400
        staff.email = email

    if "role" in data:
        role = (data.get("role") or "").strip()
        if role not in POS_STAFF_ROLES:
            return jsonify({"message": "Rol inválido."}), 400
        if str(staff.id) == getattr(g, "pos_staff_id", None) and role != "admin":
            return jsonify({"message": "No puedes quitarte a ti mismo el rol de administrador."}), 400
        staff.role = role

    if "is_active" in data:
        active = bool(data.get("is_active"))
        if str(staff.id) == getattr(g, "pos_staff_id", None) and not active:
            return jsonify({"message": "No puedes desactivar tu propia cuenta mientras estás conectado."}), 400
        staff.is_active = active

    if data.get("password"):
        pwd = str(data.get("password"))
        if len(pwd) < 6:
            return jsonify({"message": "La nueva contraseña debe tener al menos 6 caracteres."}), 400
        staff.password_hash = generate_password_hash(pwd)

    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        return jsonify({"message": "Ese correo ya está en uso por otro trabajador."}), 400

    return jsonify({"staff": _serialize_staff(staff)})


# --- Notificaciones Web Push en tiempo real (solo Administrador) ---

@pos_access_bp.get("/push/public-key")
@pos_admin_required
def push_public_key():
    pub_key, _, _ = get_vapid_keys()
    count = PosPushSubscription.query.count()
    return jsonify({"public_key": pub_key, "subscribed_count": count})


@pos_access_bp.post("/push/subscribe")
@pos_admin_required
def push_subscribe():
    data = request.get_json() or {}
    sub = data.get("subscription") or data
    endpoint = (sub.get("endpoint") or "").strip()
    keys = sub.get("keys") or {}
    p256dh = (keys.get("p256dh") or "").strip()
    auth = (keys.get("auth") or "").strip()
    device_label = (data.get("device_label") or "").strip()[:120] or None

    if not endpoint or not p256dh or not auth:
        return jsonify({"message": "Suscripción push incompleta."}), 400

    existing = PosPushSubscription.query.filter_by(endpoint=endpoint).first()
    if existing:
        existing.p256dh = p256dh
        existing.auth = auth
        existing.staff_id = getattr(g, "pos_staff_id", None) or existing.staff_id
        if device_label:
            existing.device_label = device_label
    else:
        db.session.add(
            PosPushSubscription(
                staff_id=getattr(g, "pos_staff_id", None),
                endpoint=endpoint,
                p256dh=p256dh,
                auth=auth,
                device_label=device_label,
            )
        )
    db.session.commit()
    return jsonify({"ok": True, "subscribed_count": PosPushSubscription.query.count()})


@pos_access_bp.post("/push/unsubscribe")
@pos_admin_required
def push_unsubscribe():
    data = request.get_json() or {}
    endpoint = (data.get("endpoint") or "").strip()
    if endpoint:
        PosPushSubscription.query.filter_by(endpoint=endpoint).delete()
        db.session.commit()
    return jsonify({"ok": True, "subscribed_count": PosPushSubscription.query.count()})


@pos_access_bp.post("/push/test")
@pos_admin_required
def push_test():
    result = send_push_sync(
        title="Alertas activas · BM&A Bajío",
        body="Así te avisaremos en tiempo real cada vez que tu equipo registre una venta.",
        url="/venta-local/",
        tag="pos-test",
    )
    if result["sent"] == 0:
        if result["failed"] > 0:
            return jsonify({
                "message": "El servidor de notificaciones rechazó el envío. Desactiva y vuelve a activar las alertas en este dispositivo.",
                **result,
            }), 502
        return jsonify({"message": "No hay dispositivos activos para recibir la notificación.", **result}), 400
    return jsonify({"ok": True, **result})
