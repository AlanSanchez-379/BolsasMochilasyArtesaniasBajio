"""Notificaciones Web Push (VAPID) gratuitas para avisar en tiempo real a la dueña
cuando un trabajador registra una venta en /venta-local.

Las llaves VAPID se leen de variables de entorno si existen (VAPID_PUBLIC_KEY /
VAPID_PRIVATE_KEY_PEM) o se generan automáticamente una sola vez y se guardan en la
tabla `settings` de PostgreSQL, para funcionar sin configuración manual extra.
"""
import base64
import json
import os
import threading

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from flask import current_app
from py_vapid import Vapid
from pywebpush import webpush, WebPushException

from app.extensions import db
from app.models import Setting, PosPushSubscription

VAPID_PUBLIC_SETTING = "vapid_public_key"
VAPID_PRIVATE_SETTING = "vapid_private_key_pem"
DEFAULT_VAPID_SUBJECT = "mailto:soporte@bolsasdelbajio.com"


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _generate_vapid_keypair():
    private_key = ec.generate_private_key(ec.SECP256R1())
    private_pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("ascii")
    public_bytes = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.X962,
        format=serialization.PublicFormat.UncompressedPoint,
    )
    return _b64url(public_bytes), private_pem


def get_vapid_keys():
    """Devuelve (public_key_b64url, private_key_pem, subject). Crea y persiste el par
    en `settings` la primera vez que se solicita."""
    env_pub = os.environ.get("VAPID_PUBLIC_KEY")
    env_priv = os.environ.get("VAPID_PRIVATE_KEY_PEM")
    subject = os.environ.get("VAPID_SUBJECT", DEFAULT_VAPID_SUBJECT)
    if env_pub and env_priv:
        return env_pub.strip(), env_priv.strip(), subject

    pub_row = Setting.query.get(VAPID_PUBLIC_SETTING)
    priv_row = Setting.query.get(VAPID_PRIVATE_SETTING)
    if pub_row and pub_row.value and priv_row and priv_row.value:
        return pub_row.value, priv_row.value, subject

    pub_key, priv_pem = _generate_vapid_keypair()
    if not pub_row:
        pub_row = Setting(key=VAPID_PUBLIC_SETTING)
    if not priv_row:
        priv_row = Setting(key=VAPID_PRIVATE_SETTING)
    pub_row.value = pub_key
    priv_row.value = priv_pem
    db.session.add(pub_row)
    db.session.add(priv_row)
    db.session.commit()
    return pub_key, priv_pem, subject


def _load_vapid_signer(private_key_value: str) -> Vapid:
    """Construye el firmador `Vapid` soportando PEM en memoria (PKCS8/EC) o clave base64url.
    `pywebpush` interpreta un `str` como ruta de archivo o clave base64url, no como PEM crudo;
    pasar la instancia `Vapid` evita el error de deserialización ASN.1."""
    text = (private_key_value or "").strip()
    if "BEGIN" in text:
        return Vapid.from_pem(text.encode("ascii"))
    return Vapid.from_string(text)


def _send_single(sub: PosPushSubscription, payload_json: str, vapid_signer: Vapid, subject: str):
    subscription_info = {
        "endpoint": sub.endpoint,
        "keys": {"p256dh": sub.p256dh, "auth": sub.auth},
    }
    webpush(
        subscription_info=subscription_info,
        data=payload_json,
        vapid_private_key=vapid_signer,
        vapid_claims={"sub": subject},
        ttl=3600,
    )


def send_push_sync(title: str, body: str, url: str = "/venta-local/", tag: str = "pos-sale"):
    """Envía una notificación Web Push a todas las suscripciones activas y limpia las vencidas."""
    subs = PosPushSubscription.query.all()
    if not subs:
        return {"sent": 0, "failed": 0, "removed": 0}

    _, private_pem, subject = get_vapid_keys()
    vapid_signer = _load_vapid_signer(private_pem)
    payload_json = json.dumps({"title": title, "body": body, "url": url, "tag": tag})

    sent = 0
    failed = 0
    removed = 0
    for sub in subs:
        try:
            _send_single(sub, payload_json, vapid_signer, subject)
            sent += 1
        except WebPushException as exc:
            status_code = getattr(getattr(exc, "response", None), "status_code", None)
            if status_code in (404, 410):
                db.session.delete(sub)
                removed += 1
            else:
                failed += 1
                current_app.logger.warning("WebPush falló para %s (status=%s): %s", sub.id, status_code, exc)
        except Exception as exc:
            failed += 1
            current_app.logger.warning("Error inesperado enviando WebPush %s: %s", sub.id, exc)

    if removed:
        db.session.commit()
    return {"sent": sent, "failed": failed, "removed": removed}


def notify_admins_sale_async(order, seller_name: str):
    """Dispara notificación push en segundo plano al registrarse una venta en el POS
    para no agregar latencia al cobro en caja."""
    app = current_app._get_current_object()

    payment_labels = {
        "cash": "Efectivo",
        "card": "Terminal",
        "spei": "Transferencia",
    }
    pay_label = payment_labels.get(order.payment_method.value, order.payment_method.value)
    total_pieces = sum(i.quantity for i in order.items if not i.bundle_parent_item_id)
    top_names = []
    for item in order.items:
        if item.bundle_parent_item_id:
            continue
        pname = item.product.name if item.product else "Producto"
        top_names.append(f"{item.quantity}x {pname}")
        if len(top_names) >= 2:
            break
    extra = f" (+{len(order.items) - 2} más)" if len(order.items) > 2 else ""
    items_summary = ", ".join(top_names) + extra if top_names else f"{total_pieces} pzas"

    title = f"Venta de {seller_name} · ${float(order.total):,.2f}"
    body = f"{total_pieces} pz · {pay_label} · {items_summary}"

    def _worker():
        with app.app_context():
            try:
                send_push_sync(title=title, body=body, url="/venta-local/", tag=f"sale-{order.order_number}")
            except Exception as exc:
                app.logger.warning("No se pudo enviar push de venta %s: %s", order.order_number, exc)

    threading.Thread(target=_worker, daemon=True).start()
