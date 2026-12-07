from flask import Flask, jsonify
from sqlalchemy.exc import SQLAlchemyError
from werkzeug.exceptions import RequestEntityTooLarge
from werkzeug.middleware.proxy_fix import ProxyFix

from .config import Config
from .extensions import db, migrate, cors
from . import models  # noqa: F401  (registra los modelos en SQLAlchemy metadata)


def create_app(config_class=Config):
    app = Flask(__name__)
    app.config.from_object(config_class)
    # Render corre detrás de un proxy inverso: confiar solo en el último hop evita
    # que un cliente falsifique X-Forwarded-For para evadir el rate-limit del PIN.
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)

    if app.config.get("COOKIE_SECURE") and app.config.get("SECRET_KEY") == "changeme-dev-secret":
        app.logger.critical("SEGURIDAD: SECRET_KEY está usando el valor por defecto en producción.")

    db.init_app(app)
    migrate.init_app(app, db)
    cors.init_app(app, resources={r"/api/*": {"origins": app.config["FRONTEND_ORIGINS"]}}, supports_credentials=True)

    from .blueprints.catalog import catalog_bp
    from .blueprints.auth import auth_bp
    from .blueprints.cart import cart_bp
    from .blueprints.checkout import checkout_bp
    from .blueprints.orders import orders_bp
    from .blueprints.admin import admin_bp
    from .blueprints.pos_access import pos_access_bp

    app.register_blueprint(catalog_bp)
    app.register_blueprint(auth_bp)
    app.register_blueprint(cart_bp)
    app.register_blueprint(checkout_bp)
    app.register_blueprint(orders_bp)
    app.register_blueprint(admin_bp)
    app.register_blueprint(pos_access_bp)

    @app.errorhandler(RequestEntityTooLarge)
    def handle_file_too_large(_err):
        return jsonify({"message": "El archivo supera el tamaño máximo permitido (5 MB)."}), 413

    @app.errorhandler(SQLAlchemyError)
    def handle_db_error(err):
        db.session.rollback()
        app.logger.exception("Error de base de datos: %s", err)
        return jsonify({"message": "La base de datos no está disponible temporalmente. Intenta de nuevo en unos segundos."}), 503

    @app.get("/api/health")
    def health():
        try:
            db.session.execute(db.text("SELECT 1"))
            return {"status": "ok", "db": "ok"}
        except SQLAlchemyError as err:
            db.session.rollback()
            app.logger.exception("Health check falló al consultar la base de datos: %s", err)
            return jsonify({"status": "error", "db": "unavailable"}), 503

    return app
