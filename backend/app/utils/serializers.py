def serialize_bundle_fixed_items(product, fixed_products_map=None):
    """Resuelve el contenido fijo de un paquete (producto + cantidad) a datos
    completos -- nombre/precio/variantes disponibles de cada producto real dentro --
    para que el cliente vea qué incluye, elija color, y el frontend calcule el ahorro.
    El admin solo fija el producto y la cantidad; la variante/color la elige el cliente
    al comprar."""
    if not product.bundle_fixed_items:
        return None

    if fixed_products_map is None:
        from app.models import Product

        product_ids = [item["product_id"] for item in product.bundle_fixed_items]
        fixed_products = {str(p.id): p for p in Product.query.filter(Product.id.in_(product_ids)).all()}
    else:
        fixed_products = fixed_products_map

    resolved = []
    for item in product.bundle_fixed_items:
        fixed_product = fixed_products.get(item["product_id"])
        if fixed_product is None:
            continue
        unit_price = float(fixed_product.price_normal)
        resolved.append(
            {
                "product_id": str(fixed_product.id),
                "product_name": fixed_product.name,
                "product_slug": fixed_product.slug,
                "quantity": item["quantity"],
                "unit_price": unit_price,
                "variants": [serialize_variant(v) for v in fixed_product.variants if v.stock > 0],
            }
        )
    return resolved


def serialize_variant(variant):
    image_urls = variant.image_paths or []
    return {
        "id": str(variant.id),
        "color": variant.color,
        "sku": variant.sku,
        "stock": variant.stock,
        "low_stock_threshold": variant.low_stock_threshold,
        "image_url": image_urls[0] if image_urls else None,
        "image_urls": image_urls,
    }


def serialize_product(product, include_cost_price=False, fixed_products_map=None):
    """Los precios que se muestran son siempre los que la tienda dio de alta, tal
    cual -- en línea, en el panel admin, y en /venta-local. No se le agrega ningún
    recargo/comisión al precio en ningún canal.

    include_cost_price=True expone cost_price (lo que le costó el producto a la
    tienda) -- dato interno, solo para el panel admin/POS. El catálogo público
    (default False) nunca debe recibirlo."""
    price_normal = float(product.price_normal)
    price_medio = float(product.price_medio)
    price_wholesale = float(product.price_wholesale)
    price_super_wholesale = float(product.price_super_wholesale)
    sale_price = float(product.sale_price) if product.sale_price is not None else None

    data = {
        "id": str(product.id),
        "name": product.name,
        "slug": product.slug,
        "description": product.description,
        "material": product.material,
        "medidas": product.medidas,
        "caracteristicas": product.caracteristicas,
        "category": product.category.name,
        "category_id": str(product.category_id),
        "subcategory": product.subcategory,
        "print_type": product.print_type,
        "price_normal": price_normal,
        "price_medio": price_medio,
        "medio_min_qty": product.medio_min_qty,
        "price_wholesale": price_wholesale,
        "price_super_wholesale": price_super_wholesale,
        "wholesale_min_qty": product.wholesale_min_qty,
        "super_wholesale_min_qty": product.super_wholesale_min_qty,
        "is_on_sale": product.is_on_sale,
        "sale_price": sale_price,
        "is_bundle_exclusive": product.is_bundle_exclusive,
        "is_bundle": product.is_bundle,
        "bundle_limit": product.bundle_limit,
        "bundle_category_limits": product.bundle_category_limits,
        "bundle_eligible_subcategories": product.bundle_eligible_subcategories,
        "bundle_eligible_products": product.bundle_eligible_products,
        "bundle_model_limits": product.bundle_model_limits,
        "bundle_mandatory_models": product.bundle_mandatory_models,
        "bundle_fixed_items": serialize_bundle_fixed_items(product, fixed_products_map=fixed_products_map),
        "created_at": product.created_at.isoformat(),
        "variants": [serialize_variant(v) for v in product.variants],
    }
    if include_cost_price:
        data["cost_price"] = float(product.cost_price) if product.cost_price is not None else None
    return data


def serialize_products(products, include_cost_price=False):
    """Serializa una lista de productos precargando en bloque los productos referenciados
    por bundle_fixed_items para evitar consultas N+1."""
    if not products:
        return []

    fixed_ids = {
        item["product_id"]
        for p in products
        if p.bundle_fixed_items
        for item in p.bundle_fixed_items
        if item.get("product_id")
    }
    fixed_products_map = {}
    if fixed_ids:
        from app.models import Product

        fixed_products_map = {
            str(p.id): p for p in Product.query.filter(Product.id.in_(list(fixed_ids))).all()
        }

    return [
        serialize_product(p, include_cost_price=include_cost_price, fixed_products_map=fixed_products_map)
        for p in products
    ]


def serialize_order_item(item):
    return {
        "id": str(item.id),
        "product_id": str(item.product_id),
        "product_name": item.product.name if item.product else None,
        "variant_id": str(item.variant_id),
        "variant_color": item.variant.color if item.variant else None,
        "quantity": item.quantity,
        "unit_price": float(item.unit_price),
        "cost_price": float(item.cost_price) if item.cost_price is not None else None,
        "bundle_parent_item_id": str(item.bundle_parent_item_id) if item.bundle_parent_item_id else None,
    }


def serialize_order(order):
    return {
        "id": str(order.id),
        "order_number": order.order_number,
        "channel": order.channel.value,
        "status": order.status.value,
        "sold_by": (
            {"id": str(order.sold_by.id), "name": order.sold_by.name, "email": order.sold_by.email}
            if order.sold_by
            else None
        ),
        "payment_method": order.payment_method.value,
        "spei_payment_deadline": order.spei_payment_deadline.isoformat() if order.spei_payment_deadline else None,
        "payment_voucher_url": order.payment_voucher_url,
        "shipping": {
            "full_name": order.shipping_full_name,
            "phone": order.shipping_phone,
            "street": order.shipping_street,
            "colonia": order.shipping_colonia,
            "city": order.shipping_city,
            "state": order.shipping_state,
            "postal_code": order.shipping_postal_code,
            "country": order.shipping_country,
            "carrier": order.shipping_carrier,
            "cost": float(order.shipping_cost),
            "real_weight_kg": float(order.package_weight_kg) if order.package_weight_kg is not None else None,
            "real_dimensions_cm": {
                "length": float(order.package_length_cm) if order.package_length_cm is not None else None,
                "width": float(order.package_width_cm) if order.package_width_cm is not None else None,
                "height": float(order.package_height_cm) if order.package_height_cm is not None else None,
            } if order.package_weight_kg is not None else None,
            "real_cost": float(order.skydropx_real_cost) if order.skydropx_real_cost is not None else None,
            "real_carrier_name": order.skydropx_carrier_name,
            "real_service_level": order.skydropx_service_level,
            "tracking_number": order.tracking_number,
            "label_url": order.label_url,
            "tracking_url_provider": order.tracking_url_provider,
        },
        "subtotal": float(order.subtotal),
        "total": float(order.total),
        "created_at": order.created_at.isoformat(),
        "items": [serialize_order_item(i) for i in order.items],
    }
