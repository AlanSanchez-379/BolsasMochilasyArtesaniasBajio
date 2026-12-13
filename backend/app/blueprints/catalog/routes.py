from datetime import datetime, timezone, timedelta
try:
    from zoneinfo import ZoneInfo
    _MX_TZ = ZoneInfo("America/Mexico_City")
except Exception:
    _MX_TZ = timezone(timedelta(hours=-6))

from flask import jsonify, request

from app.extensions import db
from app.models import (
    Category,
    Product,
    ProductVariant,
    OrderItem,
    Order,
    Setting,
    SUBCATEGORIES,
    BUNDLE_SUBCATEGORIES,
    PRINT_TYPES,
    SUBCATEGORIES_BY_CATEGORY,
    SUCCESSFUL_ORDER_STATUSES,
)
from app.utils.serializers import serialize_product, serialize_products

from . import catalog_bp

HALLOWEEN_KEYWORDS = (
    "halloween",
    "calavera",
    "calabaza",
    "chuky",
    "jack",
    "cadaver",
    "coraline",
    "harry potter",
)


def _with_public_cache(payload, max_age=30, swr=120):
    resp = jsonify(payload)
    resp.headers["Cache-Control"] = f"public, max-age={max_age}, stale-while-revalidate={swr}"
    return resp


# Fecha límite automática del diseño de Gran Estreno 2027 (todo enero 2027, hora Centro México).
THEME_2027_AUTO_UNTIL = datetime(2027, 1, 31, 23, 59, 59, tzinfo=_MX_TZ)


def _is_theme_2027_enabled(settings):
    raw = settings.get("theme_2027_enabled")
    if raw is not None:
        return raw != "false"
    return datetime.now(_MX_TZ) <= THEME_2027_AUTO_UNTIL


def _public_settings_dict():
    settings = {s.key: s.value for s in Setting.query.all()}
    return {
        "logo_url": settings.get("logo_url"),
        "banner_url": settings.get("banner_url"),
        "paypal_receiving_email": settings.get("paypal_receiving_email"),
        "spei_clabe": settings.get("spei_clabe"),
        "theme_2027_enabled": _is_theme_2027_enabled(settings),
    }


def _categories_payload():
    categories = Category.query.order_by(Category.name).all()
    return {
        "categories": [{"id": str(c.id), "name": c.name, "slug": c.slug} for c in categories],
        "subcategories": SUBCATEGORIES,
        "bundle_subcategories": BUNDLE_SUBCATEGORIES,
        "print_types": PRINT_TYPES,
        "subcategories_by_category": SUBCATEGORIES_BY_CATEGORY,
    }


def _query_bestsellers(limit=4):
    ranked = (
        db.session.query(OrderItem.product_id, db.func.sum(OrderItem.quantity).label("sold"))
        .join(Order, OrderItem.order_id == Order.id)
        .join(Product, OrderItem.product_id == Product.id)
        .filter(
            Order.status.in_(SUCCESSFUL_ORDER_STATUSES),
            Product.is_bundle.is_(False),
            Product.is_bundle_exclusive.is_(False),
        )
        .group_by(OrderItem.product_id)
        .order_by(db.desc("sold"))
        .limit(limit)
        .all()
    )

    ranked_ids = [row.product_id for row in ranked]
    products_by_id = {}
    if ranked_ids:
        products_by_id = {
            p.id: p for p in Product.query.filter(Product.id.in_(ranked_ids)).all()
        }
    products = [products_by_id[pid] for pid in ranked_ids if pid in products_by_id]

    if len(products) < limit:
        existing_ids = {p.id for p in products}
        fallback_q = Product.query.filter_by(is_bundle=False, is_bundle_exclusive=False)
        if existing_ids:
            fallback_q = fallback_q.filter(~Product.id.in_(existing_ids))
        products += fallback_q.limit(limit - len(products)).all()

    return products


def _filter_search_terms(query, terms, already_joined_variant=False):
    conditions = []
    for raw_term in terms:
        term = raw_term.strip()
        if not term:
            continue
        like = f"%{term}%"
        conditions.append(Product.name.ilike(like))
        conditions.append(ProductVariant.sku.ilike(like))
        conditions.append(ProductVariant.color.ilike(like))
    if not conditions:
        return query
    if not already_joined_variant:
        query = query.outerjoin(ProductVariant)
    return query.filter(db.or_(*conditions))


@catalog_bp.get("/settings")
def get_settings():
    return _with_public_cache(_public_settings_dict(), max_age=60, swr=300)


@catalog_bp.get("/categories")
def list_categories():
    return _with_public_cache(_categories_payload(), max_age=60, swr=300)


@catalog_bp.get("/home")
def get_home():
    """Devuelve en una sola llamada todo lo necesario para pintar la portada,
    evitando múltiples peticiones simultáneas contra Render y Supabase."""
    categories_data = _categories_payload()
    settings_data = _public_settings_dict()
    bundles = Product.query.filter_by(is_bundle=True, is_bundle_exclusive=False).all()
    bestsellers_list = _query_bestsellers(limit=4)

    return _with_public_cache(
        {
            **categories_data,
            "settings": settings_data,
            "bundles": serialize_products(bundles),
            "bestsellers": serialize_products(bestsellers_list),
            "halloween_products": [],
        },
        max_age=30,
        swr=120,
    )


@catalog_bp.get("/products")
def list_products():
    query = Product.query
    if request.args.get("include_exclusive") != "true":
        query = query.filter(Product.is_bundle_exclusive.is_(False))

    category = request.args.get("category")
    if category and category != "Todos":
        query = query.join(Category).filter(Category.name == category)

    subcategory = request.args.get("subcategory")
    if subcategory and subcategory != "Todas":
        query = query.filter(Product.subcategory == subcategory)

    is_bundle = request.args.get("is_bundle")
    if is_bundle is not None:
        query = query.filter(Product.is_bundle == (is_bundle.lower() == "true"))

    on_sale = request.args.get("on_sale")
    if on_sale is not None and on_sale.lower() == "true":
        query = query.filter(Product.is_on_sale.is_(True))

    joined_variant = False
    color = request.args.get("color")
    if color and color != "Todos":
        query = query.join(ProductVariant).filter(ProductVariant.color == color)
        joined_variant = True

    search_any = request.args.get("search_any")
    if search_any:
        query = _filter_search_terms(query, search_any.split(","), already_joined_variant=joined_variant)
    else:
        search = request.args.get("search")
        if search:
            query = _filter_search_terms(query, [search], already_joined_variant=joined_variant)

    products = query.distinct().all()
    return _with_public_cache({"products": serialize_products(products)}, max_age=15, swr=60)


@catalog_bp.get("/products/<slug>")
def get_product(slug):
    product = Product.query.filter_by(slug=slug, is_bundle_exclusive=False).first_or_404()
    return _with_public_cache({"product": serialize_product(product)}, max_age=15, swr=60)


@catalog_bp.get("/products/bestsellers")
def bestsellers():
    limit = min(int(request.args.get("limit", 4)), 20)
    products = _query_bestsellers(limit=limit)
    return _with_public_cache({"products": serialize_products(products)}, max_age=30, swr=120)
