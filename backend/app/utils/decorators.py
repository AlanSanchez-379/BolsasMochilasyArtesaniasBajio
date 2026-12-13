from functools import wraps

from flask import request, jsonify, g, current_app
from itsdangerous import URLSafeTimedSerializer, BadSignature, SignatureExpired

from app.models import User, PosStaff
from .supabase_client import get_supabase


def _load_user_from_request():
    token = request.cookies.get("sb_access_token")
    if not token:
        return None
    try:
        auth_response = get_supabase().auth.get_user(token)
    except Exception:
        return None
    supa_user = auth_response.user if auth_response else None
    if not supa_user:
        return None
    return User.query.get(supa_user.id)


def login_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        user = _load_user_from_request()
        if user is None:
            return jsonify({"message": "No autenticado."}), 401
        g.user = user
        return fn(*args, **kwargs)

    return wrapper


def role_required(*roles):
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            user = _load_user_from_request()
            if user is None:
                return jsonify({"message": "No autenticado."}), 401
            if user.role.value not in roles:
                return jsonify({"message": "No autorizado."}), 403
            g.user = user
            return fn(*args, **kwargs)

        return wrapper

    return decorator


# --- Liga de venta local con PIN compartido (sin cuenta de Supabase) ---
# Sesión sin tabla nueva: un token firmado (no cifrado, pero sí a prueba de
# manipulación) con el SECRET_KEY de la app. No lleva nada sensible adentro, solo
# indica "este navegador ya pasó el PIN".
POS_ACCESS_COOKIE_NAME = "pos_access_token"
POS_ACCESS_MAX_AGE = 60 * 60 * 12  # 12h, un turno de tienda


def _pos_access_serializer():
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="pos-access")


def issue_pos_access_token(role="admin", staff=None):
    payload = {"ok": True, "role": role}
    if staff is not None:
        payload["staff_id"] = str(staff.id)
        payload["staff_name"] = staff.name
        payload["staff_email"] = staff.email
        payload["role"] = staff.role
    return _pos_access_serializer().dumps(payload)


def verify_pos_access_token(token):
    if not token:
        return None
    try:
        data = _pos_access_serializer().loads(token, max_age=POS_ACCESS_MAX_AGE)
    except (BadSignature, SignatureExpired):
        return None

    if not data.get("ok"):
        return None

    staff_id = data.get("staff_id")
    if staff_id:
        staff = PosStaff.query.get(staff_id)
        # Si la dueña desactivó o eliminó la cuenta, revocamos la sesión al instante.
        if not staff or not staff.is_active:
            return None
        return {
            "role": staff.role,
            "staff_id": str(staff.id),
            "staff_name": staff.name,
            "staff_email": staff.email,
        }

    return {
        "role": data.get("role", "admin"),
        "staff_id": None,
        "staff_name": None,
        "staff_email": None,
    }


def _pos_token_from_request():
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.startswith("Bearer "):
        return auth_header.split(" ", 1)[1]
    return request.cookies.get(POS_ACCESS_COOKIE_NAME)


def _attach_pos_identity(identity):
    g.pos_role = identity["role"]
    g.pos_staff_id = identity["staff_id"]
    g.pos_staff_name = identity["staff_name"]
    g.pos_staff_email = identity["staff_email"]


def pos_access_required(fn):
    """Cualquier usuario autenticado del POS (admin o empleado, por cuenta o PIN) --
    para lo que un cajero legítimamente necesita: vender, ver catálogo, consultar sesión."""
    @wraps(fn)
    def wrapper(*args, **kwargs):
        identity = verify_pos_access_token(_pos_token_from_request())
        if not identity:
            return jsonify({"message": "Inicia sesión en el Punto de Venta."}), 401

        _attach_pos_identity(identity)
        return fn(*args, **kwargs)

    return wrapper


def pos_admin_required(fn):
    """Solo administradores -- equipo, ajustes, catálogo (alta/edición/borrado),
    pedidos, envíos y alertas push."""
    @wraps(fn)
    def wrapper(*args, **kwargs):
        identity = verify_pos_access_token(_pos_token_from_request())
        if not identity:
            return jsonify({"message": "Inicia sesión en el Punto de Venta."}), 401
        if identity["role"] != "admin":
            return jsonify({"message": "Esta acción requiere permisos de administrador."}), 403

        _attach_pos_identity(identity)
        return fn(*args, **kwargs)

    return wrapper
