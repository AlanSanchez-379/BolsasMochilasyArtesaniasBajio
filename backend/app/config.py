import os

basedir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


class Config:
    SECRET_KEY = os.environ.get("SECRET_KEY", "changeme-dev-secret")
    db_url = os.environ.get("DATABASE_URL")
    if db_url:
        if db_url.startswith("postgres://"):
            db_url = db_url.replace("postgres://", "postgresql+psycopg2://", 1)
        elif db_url.startswith("postgresql://"):
            db_url = db_url.replace("postgresql://", "postgresql+psycopg2://", 1)
    SQLALCHEMY_DATABASE_URI = db_url
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    # pool_pre_ping valida conexiones inactivas antes de usarlas (evita 500 intermitentes
    # cuando el pooler transaccional de Supabase cierra conexiones ociosas).
    SQLALCHEMY_ENGINE_OPTIONS = {
        "pool_pre_ping": True,
        "pool_recycle": 280,
    }

    SUPABASE_URL = os.environ.get("SUPABASE_URL")
    SUPABASE_ANON_KEY = os.environ.get("SUPABASE_ANON_KEY")
    SUPABASE_SERVICE_ROLE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")

    # Skydropx Pro (cotización y guías de envío), OAuth2 client_credentials. Producción
    # = pro.skydropx.com, sandbox = sb-pro.skydropx.com (ver app/utils/skydropx_client.py
    # para el detalle de campos que todavía falta confirmar). Mientras SKYDROPX_MOCK_MODE
    # sea true, no se hace ninguna llamada HTTP real (ni se gasta saldo de la cuenta).
    SKYDROPX_API_BASE_URL = os.environ.get("SKYDROPX_API_BASE_URL", "https://pro.skydropx.com")
    SKYDROPX_CLIENT_ID = os.environ.get("SKYDROPX_CLIENT_ID")
    SKYDROPX_CLIENT_SECRET = os.environ.get("SKYDROPX_CLIENT_SECRET")
    SKYDROPX_MOCK_MODE = os.environ.get("SKYDROPX_MOCK_MODE", "true").lower() == "true"

    # localhost y 127.0.0.1 son orígenes distintos para CORS; se permiten ambos en dev.
    # En prod, FRONTEND_ORIGIN puede traer varios orígenes separados por coma
    # (ej. "https://bolsasdelbajio.com,https://www.bolsasdelbajio.com").
    FRONTEND_ORIGINS = [
        origin.strip()
        for origin in os.environ.get("FRONTEND_ORIGIN", "http://localhost:5173").split(",")
    ] + ["http://127.0.0.1:5173", "http://localhost:5173"]

    # Cookies de sesión: en localhost (http, mismo origen) secure=False y samesite=Lax
    # funcionan. En prod, frontend y backend viven en dominios distintos (Hostinger +
    # Render), así que el navegador solo manda la cookie cross-site si es secure=True
    # y samesite=None — eso requiere HTTPS en el backend.
    COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "false").lower() == "true"
    COOKIE_SAMESITE = os.environ.get("COOKIE_SAMESITE", "Lax")

    # Límite máximo de subida (5 MB) para evitar saturación de memoria (OOM) en Render.
    MAX_CONTENT_LENGTH = 5 * 1024 * 1024

    # Business rules (Documento de Requerimientos secc. 2 y 5)
    DEFAULT_MIN_STOCK_WARNING = 5
    # Ventana para pagos manuales fuera de la app (SPEI, PayPal) antes de liberar inventario.
    SPEI_PAYMENT_WINDOW_HOURS = 2
