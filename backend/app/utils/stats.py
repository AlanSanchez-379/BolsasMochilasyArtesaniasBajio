import datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from sqlalchemy.orm import aliased
from app.extensions import db
from app.models import (
    Order,
    OrderItem,
    OrderChannel,
    PosStaff,
    Product,
    ProductVariant,
    SUCCESSFUL_ORDER_STATUSES,
    PENDING_ORDER_STATUSES,
)

try:
    MEXICO_TZ = ZoneInfo("America/Mexico_City")
except ZoneInfoNotFoundError:
    MEXICO_TZ = datetime.timezone(datetime.timedelta(hours=-6))


def _profit_sum(order_query):
    """Utilidad estimada = sum((precio_venta - costo) * cantidad) sobre las líneas de
    las órdenes de order_query. Si un paquete tiene ítems hijos (bundle_custom /
    bundle_fixed), el costo real viene de los hijos y no se vuelve a restar el
    cost_price del paquete padre para evitar doble descuento."""
    order_ids = order_query.with_entities(Order.id)
    child_alias = aliased(OrderItem)
    has_children = db.session.query(child_alias.id).filter(child_alias.bundle_parent_item_id == OrderItem.id).exists()
    effective_cost = db.case(
        (has_children, 0),
        else_=db.func.coalesce(OrderItem.cost_price, 0),
    )
    return (
        db.session.query(
            db.func.coalesce(
                db.func.sum((OrderItem.unit_price - effective_cost) * OrderItem.quantity), 0
            )
        )
        .filter(OrderItem.order_id.in_(order_ids))
        .scalar()
    )


def _build_staff_performance(in_store_orders):
    """Agrupa las ventas físicas exitosas por trabajador (PosStaff): monto vendido,
    piezas, modelos más vendidos y detalle cronológico de cada venta."""
    all_staff = PosStaff.query.order_by(PosStaff.is_active.desc(), PosStaff.name.asc()).all()
    buckets = {}
    for s in all_staff:
        buckets[str(s.id)] = {
            "staff_id": str(s.id),
            "name": s.name,
            "email": s.email,
            "role": s.role,
            "is_active": s.is_active,
            "sales_count": 0,
            "total_earnings": 0.0,
            "total_pieces": 0,
            "_models": {},
            "recent_sales": [],
        }

    unassigned_key = "__unassigned__"
    for order in in_store_orders:
        key = str(order.sold_by_staff_id) if order.sold_by_staff_id else unassigned_key
        if key not in buckets:
            if key == unassigned_key:
                buckets[unassigned_key] = {
                    "staff_id": None,
                    "name": "Sin vendedor asignado (PIN / histórico)",
                    "email": None,
                    "role": "admin",
                    "is_active": True,
                    "sales_count": 0,
                    "total_earnings": 0.0,
                    "total_pieces": 0,
                    "_models": {},
                    "recent_sales": [],
                }
            else:
                buckets[key] = {
                    "staff_id": key,
                    "name": order.sold_by.name if order.sold_by else "Usuario eliminado",
                    "email": order.sold_by.email if order.sold_by else None,
                    "role": order.sold_by.role if order.sold_by else "employee",
                    "is_active": order.sold_by.is_active if order.sold_by else False,
                    "sales_count": 0,
                    "total_earnings": 0.0,
                    "total_pieces": 0,
                    "_models": {},
                    "recent_sales": [],
                }

        b = buckets[key]
        b["sales_count"] += 1
        b["total_earnings"] += float(order.total)

        order_pieces = 0
        order_items_summary = []
        for item in order.items:
            if item.bundle_parent_item_id:
                continue
            qty = int(item.quantity or 0)
            unit_p = float(item.unit_price)
            order_pieces += qty
            pname = item.product.name if item.product else "Producto eliminado"
            vcolor = item.variant.color if item.variant else ""
            m = b["_models"].setdefault(pname, {"product_name": pname, "pieces": 0, "revenue": 0.0})
            m["pieces"] += qty
            m["revenue"] += unit_p * qty
            order_items_summary.append(
                {
                    "product_name": pname,
                    "variant_color": vcolor,
                    "quantity": qty,
                    "unit_price": unit_p,
                }
            )

        b["total_pieces"] += order_pieces
        if len(b["recent_sales"]) < 30:
            b["recent_sales"].append(
                {
                    "id": str(order.id),
                    "order_number": order.order_number,
                    "customer_name": order.shipping_full_name or "Mostrador",
                    "total": float(order.total),
                    "pieces": order_pieces,
                    "payment_method": order.payment_method.value,
                    "status": order.status.value,
                    "created_at": order.created_at.isoformat(),
                    "items": order_items_summary,
                }
            )

    result = []
    for key, b in buckets.items():
        if key == unassigned_key and b["sales_count"] == 0:
            continue
        models_sorted = sorted(
            b.pop("_models").values(),
            key=lambda m: (-m["pieces"], -m["revenue"]),
        )[:12]
        b["total_earnings"] = round(b["total_earnings"], 2)
        for m in models_sorted:
            m["revenue"] = round(m["revenue"], 2)
        b["top_models"] = models_sorted
        result.append(b)

    result.sort(key=lambda r: (r["staff_id"] is None, -r["total_earnings"], -r["sales_count"], r["name"].lower()))
    return result


def get_admin_stats_data(period="all", staff_id=None):
    """Estadísticas del negocio: ganancias/utilidad totales y por canal, rendimiento
    por trabajador, alertas de stock bajo, pedidos pendientes de validar y pedidos recientes."""

    successful = Order.query.filter(Order.status.in_(SUCCESSFUL_ORDER_STATUSES))

    # Filtrar por periodo usando hora local de México (UTC-6) convertida a UTC.
    if period != "all":
        now_local = datetime.datetime.now(MEXICO_TZ)
        if period == "day":
            start_local = now_local.replace(hour=0, minute=0, second=0, microsecond=0)
        elif period == "week":
            start_local = now_local.replace(hour=0, minute=0, second=0, microsecond=0) - datetime.timedelta(
                days=now_local.weekday()
            )
        elif period == "month":
            start_local = now_local.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        elif period == "year":
            start_local = now_local.replace(month=1, day=1, hour=0, minute=0, second=0, microsecond=0)
        else:
            start_local = None

        if start_local:
            start_utc = start_local.astimezone(datetime.timezone.utc)
            successful = successful.filter(Order.created_at >= start_utc)

    if staff_id:
        successful = successful.filter(Order.sold_by_staff_id == staff_id)

    total_earnings = successful.with_entities(db.func.coalesce(db.func.sum(Order.total), 0)).scalar()
    total_sales = successful.count()
    total_profit = _profit_sum(successful)

    online_q = successful.filter(Order.channel == OrderChannel.ONLINE)
    in_store_q = successful.filter(Order.channel == OrderChannel.IN_STORE)
    online_earnings = online_q.with_entities(db.func.coalesce(db.func.sum(Order.total), 0)).scalar()
    in_store_earnings = in_store_q.with_entities(db.func.coalesce(db.func.sum(Order.total), 0)).scalar()
    online_profit = _profit_sum(online_q)
    in_store_profit = _profit_sum(in_store_q)

    in_store_orders = in_store_q.order_by(Order.created_at.desc()).all()
    staff_performance = _build_staff_performance(in_store_orders)

    pending_orders = Order.query.filter(Order.status.in_(PENDING_ORDER_STATUSES)).order_by(Order.created_at.asc()).all()

    low_stock_variants = (
        ProductVariant.query.join(Product)
        .filter(ProductVariant.stock <= ProductVariant.low_stock_threshold)
        .order_by(ProductVariant.stock.asc())
        .limit(15)
        .all()
    )

    recent_orders = Order.query.order_by(Order.created_at.desc()).limit(10).all()

    inventory_cost = (
        db.session.query(db.func.sum(ProductVariant.stock * db.func.coalesce(Product.cost_price, 0)))
        .select_from(ProductVariant)
        .join(Product)
        .filter(ProductVariant.stock > 0)
        .scalar()
        or 0
    )

    return {
        "period": period,
        "total_earnings": float(total_earnings),
        "total_profit": float(total_profit),
        "total_sales": total_sales,
        "inventory_cost": float(inventory_cost),
        "pending_orders": len(pending_orders),
        "online": {"earnings": float(online_earnings), "profit": float(online_profit), "sales": online_q.count()},
        "in_store": {
            "earnings": float(in_store_earnings),
            "profit": float(in_store_profit),
            "sales": in_store_q.count(),
        },
        "staff_performance": staff_performance,
        "low_stock": [
            {
                "variant_id": str(v.id),
                "product_name": v.product.name,
                "color": v.color,
                "sku": v.sku,
                "stock": v.stock,
                "low_stock_threshold": v.low_stock_threshold,
            }
            for v in low_stock_variants
        ],
        "pending_validation_orders": [
            {
                "id": str(o.id),
                "order_number": o.order_number,
                "channel": o.channel.value,
                "customer_name": o.shipping_full_name,
                "sold_by_name": o.sold_by.name if o.sold_by else None,
                "total": float(o.total),
                "payment_method": o.payment_method.value,
                "status": o.status.value,
                "created_at": o.created_at.isoformat(),
                "spei_payment_deadline": o.spei_payment_deadline.isoformat() if o.spei_payment_deadline else None,
            }
            for o in pending_orders
        ],
        "recent_orders": [
            {
                "id": str(o.id),
                "order_number": o.order_number,
                "channel": o.channel.value,
                "customer_name": o.shipping_full_name or "Venta en mostrador",
                "sold_by_name": o.sold_by.name if o.sold_by else None,
                "total": float(o.total),
                "status": o.status.value,
                "created_at": o.created_at.isoformat(),
            }
            for o in recent_orders
        ],
    }
