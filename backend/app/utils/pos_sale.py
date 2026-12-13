from datetime import datetime, timedelta, timezone

from flask import current_app
from sqlalchemy.exc import IntegrityError

from app.extensions import db
from app.models import Order, OrderItem, OrderChannel, OrderStatus, PaymentMethod, ProductVariant


class PosSaleError(Exception):
    pass


# Niveles de precio que el cajero puede fijar a mano por línea, en vez de dejar que se
# calcule automático por cantidad combinada -- ej. dar precio de mayoreo a alguien que
# solo lleva 2 piezas, a criterio del cajero.
PRICE_TIER_FIELDS = {
    "normal": "price_normal",
    "medio": "price_medio",
    "wholesale": "price_wholesale",
    "super_wholesale": "price_super_wholesale",
}


def execute_pos_sale(
    items_payload,
    payment_method,
    customer_name,
    shipping=None,
    shipping_cost=None,
    sold_by_staff_id=None,
):
    """Punto de Venta: venta de mostrador en tienda física. El stock se descuenta al
    instante. Compartido entre el POS del admin completo y la liga con PIN de venta
    local (/venta-local).

    shipping/shipping_cost son opcionales: si se da shipping_cost, el pedido necesita
    enviarse (costo y dirección tecleados a mano por el cajero, sin cotizar con
    Skydropx) en vez de entregarse ahí mismo en el mostrador.
    """
    customer_name = (customer_name or "").strip() or None
    shipping = shipping or {}
    needs_shipping = shipping_cost is not None

    if payment_method not in (PaymentMethod.CARD.value, PaymentMethod.CASH.value, PaymentMethod.SPEI.value):
        raise PosSaleError("Método de pago inválido.")
    if not items_payload:
        raise PosSaleError("Agrega al menos un producto a la venta.")
    if needs_shipping:
        try:
            shipping_cost = float(shipping_cost)
        except (TypeError, ValueError):
            raise PosSaleError("Costo de envío inválido.")
        if shipping_cost < 0:
            raise PosSaleError("Costo de envío inválido.")
        if not shipping.get("street"):
            raise PosSaleError("Captura al menos la calle del envío.")
    else:
        shipping_cost = 0.0

    variant_ids = [item.get("variant_id") for item in items_payload if item.get("variant_id")]
    variants = {
        str(v.id): v
        for v in ProductVariant.query.filter(ProductVariant.id.in_(variant_ids)).with_for_update().all()
    }

    # Mayoreo combinado: igual que en la web y en cobrar.js, el precio por volumen se
    # decide sumando las piezas de productos normales de la MISMA línea
    # (Categoría + Tipo de Estampado) en esta venta. Los paquetes tienen precio fijo.
    combined_qty_by_line = {}
    for item in items_payload:
        v = variants.get(item.get("variant_id"))
        if v and not v.product.is_bundle:
            try:
                qty = int(item.get("quantity") or 0)
            except (TypeError, ValueError):
                raise PosSaleError(f"Cantidad inválida para {v.product.name}.")
            if qty < 1:
                raise PosSaleError(f"Cantidad inválida para {v.product.name}.")
            line_key = (v.product.category_id, v.product.print_type)
            combined_qty_by_line[line_key] = combined_qty_by_line.get(line_key, 0) + qty

    order_items = []
    subtotal = 0.0
    for item in items_payload:
        variant = variants.get(item.get("variant_id"))
        try:
            quantity = int(item.get("quantity") or 0)
        except (TypeError, ValueError):
            raise PosSaleError("Cantidad inválida en uno de los productos.")
        if variant is None:
            raise PosSaleError("Uno de los productos seleccionados ya no existe.")
        if quantity < 1:
            raise PosSaleError(f"Cantidad inválida para {variant.product.name}.")
        if variant.stock < quantity:
            raise PosSaleError(
                f"Stock insuficiente para {variant.product.name} ({variant.color}). "
                f"Disponible: {variant.stock}."
            )

        price_tier = item.get("price_tier")
        if variant.product.is_bundle:
            unit_price = float(variant.product.price_for_quantity(1))
        elif price_tier in PRICE_TIER_FIELDS:
            unit_price = float(getattr(variant.product, PRICE_TIER_FIELDS[price_tier]))
        else:
            line_key = (variant.product.category_id, variant.product.print_type)
            combined_qty = combined_qty_by_line.get(line_key, quantity)
            unit_price = float(variant.product.price_for_quantity(combined_qty))
        cost_price = float(variant.product.cost_price) if variant.product.cost_price is not None else None
        variant.stock -= quantity
        order_items.append(
            OrderItem(
                product_id=variant.product_id,
                variant_id=variant.id,
                quantity=quantity,
                unit_price=unit_price,
                cost_price=cost_price,
            )
        )
        subtotal += unit_price * quantity

    total = subtotal + shipping_cost

    # Transferencia (SPEI) queda pendiente hasta confirmar el depósito, igual que en la
    # web. Pagos ya recibidos (efectivo/tarjeta): se cierran de inmediato si el cliente
    # se lleva el producto ahí mismo, o quedan "Pago confirmado" (listo para preparar/
    # enviar) si el pedido todavía necesita envío.
    if payment_method == PaymentMethod.SPEI.value:
        status = OrderStatus.PENDING_PAYMENT
    elif needs_shipping:
        status = OrderStatus.PAYMENT_CONFIRMED
    else:
        status = OrderStatus.DELIVERED

    order = Order(
        user_id=None,
        sold_by_staff_id=sold_by_staff_id,
        channel=OrderChannel.IN_STORE,
        shipping_full_name=shipping.get("full_name") or customer_name,
        shipping_phone=shipping.get("phone"),
        shipping_street=shipping.get("street"),
        shipping_colonia=shipping.get("colonia"),
        shipping_city=shipping.get("city"),
        shipping_state=shipping.get("state"),
        shipping_postal_code=shipping.get("postal_code"),
        shipping_country="México",
        shipping_carrier=(shipping.get("carrier") or "Envío") if needs_shipping else None,
        shipping_cost=shipping_cost,
        payment_method=PaymentMethod(payment_method),
        status=status,
        subtotal=subtotal,
        total=total,
        items=order_items,
    )
    if payment_method == PaymentMethod.SPEI.value:
        window = current_app.config["SPEI_PAYMENT_WINDOW_HOURS"]
        order.spei_payment_deadline = datetime.now(timezone.utc) + timedelta(hours=window)

    db.session.add(order)
    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        raise PosSaleError("No se pudo registrar la venta por un conflicto de datos. Intenta de nuevo.")

    return order
