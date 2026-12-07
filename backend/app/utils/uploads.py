import uuid

from flask import jsonify

from app.utils.supabase_client import get_supabase_admin

# Bucket público de Supabase Storage compartido por todos los uploads del sitio
# (imágenes de producto/variante, logo/banner, comprobantes de pago, etc.), separados
# por carpeta (ver admin/routes.py y orders/routes.py para las carpetas usadas).
SITE_ASSETS_BUCKET = "site-assets"
MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB
ALLOWED_IMAGE_MIMETYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
ALLOWED_VOUCHER_MIMETYPES = {**ALLOWED_IMAGE_MIMETYPES, "application/pdf": "pdf"}


def _detect_file_type(data: bytes):
    """Inspecciona los magic bytes reales del archivo en vez de confiar solo en el header Content-Type."""
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg", "jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png", "png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp", "webp"
    if data.startswith(b"%PDF-"):
        return "application/pdf", "pdf"
    return None, None


def upload_image_file(file, folder, allowed_mimetypes=None):
    """Sube un archivo a Storage (dentro de `folder`) y devuelve (public_url, None)
    o (None, (json, status))."""
    if not file or not file.filename:
        return None, (jsonify({"message": "Falta el archivo."}), 400)

    allowed = allowed_mimetypes or ALLOWED_IMAGE_MIMETYPES
    file_bytes = file.read(MAX_UPLOAD_BYTES + 1)
    if not file_bytes:
        return None, (jsonify({"message": "El archivo está vacío."}), 400)
    if len(file_bytes) > MAX_UPLOAD_BYTES:
        return None, (jsonify({"message": "El archivo supera el tamaño máximo permitido (5 MB)."}), 413)

    detected_mime, ext = _detect_file_type(file_bytes)
    if not detected_mime or detected_mime not in allowed:
        supported = "JPG, PNG, WEBP o PDF" if "application/pdf" in allowed else "JPG, PNG o WEBP"
        return None, (jsonify({"message": f"Formato no soportado o archivo inválido. Usa {supported}."}), 400)

    path = f"{folder}/{uuid.uuid4().hex}.{ext}"

    try:
        client = get_supabase_admin()
        client.storage.from_(SITE_ASSETS_BUCKET).upload(
            path,
            file_bytes,
            file_options={"content-type": detected_mime, "cache-control": "31536000", "upsert": "true"},
        )
        return client.storage.from_(SITE_ASSETS_BUCKET).get_public_url(path), None
    except RuntimeError as e:
        return None, (jsonify({"message": str(e)}), 500)
    except Exception:
        return None, (jsonify({"message": "No se pudo subir el archivo. Intenta de nuevo."}), 500)
