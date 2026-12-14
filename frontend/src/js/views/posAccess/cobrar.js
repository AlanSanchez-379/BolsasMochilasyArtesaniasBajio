import { posAccessApi } from "../../api.js";
import { priceForQuantity } from "../../state.js";
import { money, showToast } from "./shared.js";
import { printSaleTicket } from "../../components/saleTicket.js";
import { escapeHtml } from "../../html.js";

function isTypingTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

// Modal de confirmación tras una venta exitosa: resume el folio/total y ofrece
// imprimir el ticket (58mm, vía el diálogo de impresión del navegador -- ver
// components/saleTicket.js) antes de volver a la pantalla de cobro.
function showSaleCompleteModal(order, ticketSettings, posContext = null, onClose = null) {
  const overlay = document.createElement("div");
  overlay.id = "sale-complete-modal";
  overlay.className = "fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center fade-in";
  overlay.style.zIndex = "9999";
  const pending = order.status === "Pendiente de pago";
  overlay.innerHTML = `
    <div class="bg-white rounded-2xl shadow-xl max-w-sm w-full mx-4 p-6 text-center">
      <div class="w-16 h-16 mx-auto rounded-full ${pending ? "bg-amber-100" : "bg-emerald-100"} flex items-center justify-center mb-4">
        <i class="fa-solid ${pending ? "fa-clock text-amber-500" : "fa-circle-check text-emerald-500"} text-2xl"></i>
      </div>
      <h3 class="text-xl font-bold mb-1">${pending ? "Venta registrada" : "Venta completada"}</h3>
      <p class="text-gray-500 text-sm mb-1">Folio <strong>${escapeHtml(order.order_number)}</strong></p>
      <p class="text-2xl font-black text-gray-900 mb-4">${money(order.total)}</p>
      ${pending ? `<p class="text-xs text-amber-600 font-semibold mb-4">Queda pendiente hasta confirmar el depósito en el Dashboard.</p>` : ""}
      <div class="flex gap-3">
        <button id="sale-modal-close" class="flex-1 border-2 border-gray-300 rounded-full py-3 font-semibold hover:bg-gray-50">
          Cerrar <kbd class="ml-1 text-[10px] bg-gray-100 px-1.5 py-0.5 rounded font-mono">Esc</kbd>
        </button>
        <button id="sale-modal-print" class="flex-1 bg-brand-mexican text-white rounded-full py-3 font-semibold hover:opacity-90">
          <i class="fa-solid fa-print mr-1"></i>Ticket <kbd class="ml-1 text-[10px] bg-white/20 px-1.5 py-0.5 rounded font-mono">P</kbd>
        </button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  const close = () => {
    document.removeEventListener("keydown", onKeydown);
    overlay.remove();
    if (onClose) onClose();
  };
  const onKeydown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "Enter" || e.key.toLowerCase() === "p") {
      e.preventDefault();
      printSaleTicket(order, ticketSettings, posContext);
    }
  };
  document.addEventListener("keydown", onKeydown);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  overlay.querySelector("#sale-modal-close").addEventListener("click", close);
  overlay.querySelector("#sale-modal-print").addEventListener("click", () => printSaleTicket(order, ticketSettings, posContext));
}

// --- Sección "Cobrar": estilo caja registradora (ticket + catálogo rápido). ---
export function createSaleSection(onUnauthorized) {
  let products = [];
  let cart = []; // { product, variant, quantity }
  let search = "";
  let catalogCategoryFilter = "Todos";
  let selectedModelId = null;
  let variantFilter = "";
  let paymentMethod = "cash";
  let amountPaid = "";
  let customerName = "";
  let needsShipping = false;
  let shipping = { full_name: "", phone: "", street: "", colonia: "", city: "", state: "", postal_code: "", carrier: "" };
  let shippingCost = "";
  let error = null;
  let busy = false;
  let ticketSettings = {};

  // Mayoreo combinado: solo suma piezas de productos normales de la MISMA línea
  function combinedQtyForProductLine(product) {
    return cart
      .filter((item) => !item.product.is_bundle && item.product.category_id === product.category_id && item.product.print_type === product.print_type)
      .reduce((sum, item) => sum + item.quantity, 0);
  }

  function productLineTotals() {
    const totals = {};
    cart
      .filter((item) => !item.product.is_bundle)
      .forEach((item) => {
        const key = [item.product.category, item.product.print_type].filter(Boolean).join(" ");
        totals[key] = (totals[key] || 0) + item.quantity;
      });
    return totals;
  }

  // priceOverride: null = automático por cantidad combinada (comportamiento normal);
  // "normal" | "wholesale" | "super_wholesale" = fijado a mano para esta línea, sin
  // importar cuántas piezas combinadas haya en el carrito.
  function lineUnitPrice(item) {
    if (item.product.is_bundle) return Number(item.product.price_normal);
    if (item.priceOverride === "normal") return Number(item.product.price_normal);
    if (item.priceOverride === "medio") return Number(item.product.price_medio);
    if (item.priceOverride === "wholesale") return Number(item.product.price_wholesale);
    if (item.priceOverride === "super_wholesale") return Number(item.product.price_super_wholesale);
    return priceForQuantity(item.product, combinedQtyForProductLine(item.product));
  }

  function itemsTotal() {
    return cart.reduce((sum, item) => sum + lineUnitPrice(item) * item.quantity, 0);
  }

  function itemsSavings() {
    return cart.reduce((sum, item) => {
      if (item.product.is_bundle || item.priceOverride) return sum;
      return sum + (Number(item.product.price_normal) - lineUnitPrice(item)) * item.quantity;
    }, 0);
  }

  function shippingCostValue() {
    if (!needsShipping) return 0;
    const n = parseFloat(shippingCost);
    return isNaN(n) ? 0 : n;
  }

  function grandTotal() {
    return itemsTotal() + shippingCostValue();
  }

  function change() {
    const paid = parseFloat(amountPaid);
    if (isNaN(paid)) return 0;
    return Math.max(0, paid - grandTotal());
  }

  function findCartItem(variantId) {
    return cart.find((item) => item.variant.id === variantId);
  }

  function addToCart(product, variant, qty = 1) {
    const existing = findCartItem(variant.id);
    const currentQty = existing ? existing.quantity : 0;
    const newQty = Math.min(currentQty + qty, variant.stock);
    if (newQty === currentQty) return;
    if (existing) existing.quantity = newQty;
    else cart.push({ product, variant, quantity: newQty, priceOverride: null });
  }

  // Simple (no paquetes): cada variante es su propio "producto vendible" por SKU,
  // pero en la cuadrícula del catálogo mostramos 1 tarjeta por modelo y al hacer clic
  // revelamos todas sus variantes para elegir el color/diseño vendido.
  function sellableProducts() {
    return products.filter((p) => !p.is_bundle && Array.isArray(p.variants) && p.variants.length > 0);
  }

  function sellableFrom(list) {
    return list.filter((p) => !p.is_bundle).flatMap((p) => p.variants.map((v) => ({ product: p, variant: v })));
  }

  function sellableVariants() {
    return sellableFrom(products);
  }

  function catalogCategories() {
    return [...new Set(sellableProducts().map((product) => product.category))].sort();
  }

  function normalizeText(str) {
    return (str || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }

  function matchesSearch({ product, variant }) {
    if (!search.trim()) return true;
    const searchTerms = normalizeText(search).split(/\s+/).filter(Boolean);
    const searchableText = normalizeText([
      product.name,
      product.category,
      product.subcategory,
      product.description,
      variant.sku,
      variant.color,
    ].join(" "));
    return searchTerms.every((term) => searchableText.includes(term));
  }

  function productMatchesSearch(product) {
    if (!search.trim()) return true;
    return product.variants.some((variant) => matchesSearch({ product, variant }));
  }

  // "Catálogo Completo": variantes coincidentes (usado por lector SKU / Enter).
  function filteredFullCatalog() {
    return sellableVariants().filter(
      (entry) => (catalogCategoryFilter === "Todos" || entry.product.category === catalogCategoryFilter) && matchesSearch(entry)
    );
  }

  // Modelos agrupados para la vista principal del catálogo.
  function filteredModels() {
    return sellableProducts().filter(
      (product) => (catalogCategoryFilter === "Todos" || product.category === catalogCategoryFilter) && productMatchesSearch(product)
    );
  }

  function cartQtyForProduct(productId) {
    return cart.filter((item) => item.product.id === productId).reduce((sum, item) => sum + item.quantity, 0);
  }

  function cartQtyForVariant(variantId) {
    const item = findCartItem(variantId);
    return item ? item.quantity : 0;
  }

  function coverImageForProduct(product) {
    const withStockAndImg = product.variants.find((v) => v.stock > 0 && v.image_url);
    if (withStockAndImg) return withStockAndImg.image_url;
    const anyImg = product.variants.find((v) => v.image_url);
    return anyImg ? anyImg.image_url : null;
  }

  async function loadProducts() {
    ({ products } = await posAccessApi.listProducts());
  }

  function shippingFieldsHtml() {
    const field = (key, label, span = "") =>
      `<div class="${span}">
        <label class="block text-[10px] font-semibold text-slate-500 mb-0.5">${label}</label>
        <input data-shipping-field="${key}" type="text" value="${shipping[key]}" class="w-full px-2 py-1.5 border border-slate-200 rounded-md text-xs outline-none focus:border-brand-mexican focus:ring-2 focus:ring-brand-pink-light" />
      </div>`;
    return `
      <div class="mt-2 mb-3 pt-3 border-t border-slate-200 grid grid-cols-2 gap-2">
        ${field("full_name", "Nombre", "col-span-2")}
        ${field("phone", "Teléfono")}
        ${field("carrier", "Paquetería / método")}
        ${field("street", "Calle y número", "col-span-2")}
        ${field("colonia", "Colonia")}
        ${field("city", "Ciudad")}
        ${field("state", "Estado")}
        ${field("postal_code", "CP")}
        <div>
          <label class="block text-[10px] font-semibold text-slate-500 mb-0.5">Costo de envío</label>
          <input id="shipping-cost-input" type="text" inputmode="decimal" value="${shippingCost}" class="w-full px-2 py-1.5 border border-slate-200 rounded-md text-xs outline-none focus:border-brand-mexican focus:ring-2 focus:ring-brand-pink-light" />
        </div>
      </div>
    `;
  }

  function categoryPillsHtml(activeValue, dataAttr, categories, light) {
    const pillClass = (active) =>
      light
        ? active
          ? "bg-brand-mexican text-white shadow-md shadow-brand-mexican/20 scale-105"
          : "bg-white text-gray-500 hover:bg-gray-50 border border-gray-100 hover:text-gray-900"
        : active
          ? "bg-white text-brand-mexican shadow-sm"
          : "text-white/70 hover:text-white hover:bg-white/10";
    return `
      <div class="flex items-center gap-2 overflow-x-auto hide-scrollbar pb-1 -mb-1 px-1">
        <button data-${dataAttr}="Todos" class="${dataAttr}-btn flex-shrink-0 px-4 py-2 rounded-xl text-[10px] uppercase tracking-widest font-bold whitespace-nowrap transition-all duration-300 ${pillClass(activeValue === "Todos")}">Todos</button>
        ${categories
          .map(
            (cat) => `
          <button data-${dataAttr}="${cat}" class="${dataAttr}-btn flex-shrink-0 px-4 py-2 rounded-xl text-[10px] uppercase tracking-widest font-bold whitespace-nowrap transition-all duration-300 ${pillClass(activeValue === cat)}">${cat}</button>`
          )
          .join("")}
      </div>
    `;
  }

  // Card grande, para el Top 5 (destacado).
  function bigCardHtml(product, v) {
    return `
      <button data-quick-add="${v.id}" ${v.stock === 0 ? "disabled" : ""}
        class="relative group flex flex-col rounded-2xl overflow-hidden border border-gray-100 bg-white text-center shadow-sm transition-all duration-300 ${
          v.stock === 0 ? "opacity-50 cursor-not-allowed grayscale" : "hover:shadow-xl hover:-translate-y-1 hover:border-brand-pink/30"
        }">
        <div class="relative w-full h-36 sm:h-44 lg:h-40 xl:h-48 flex-shrink-0 bg-gray-50 overflow-hidden flex items-center justify-center p-2">
          ${
            v.image_url
              ? `<img src="${v.image_url}" class="w-full h-full object-contain mix-blend-multiply group-hover:scale-110 transition-transform duration-500" />`
              : `<i class="fa-solid fa-image text-4xl text-gray-200"></i>`
          }
          ${
            v.stock > 0
              ? `<div class="absolute inset-0 bg-gradient-to-t from-gray-900/80 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex flex-col justify-end items-center pb-4">
                  <span class="w-12 h-12 rounded-full bg-brand-mexican text-white shadow-lg shadow-brand-mexican/40 flex items-center justify-center transform translate-y-4 group-hover:translate-y-0 transition-transform duration-300">
                    <i class="fa-solid fa-plus text-xl"></i>
                  </span>
                </div>`
              : `<div class="absolute inset-0 bg-white/60 backdrop-blur-[2px] flex items-center justify-center"><span class="bg-red-500 text-white font-bold px-3 py-1 rounded-full text-xs tracking-widest uppercase">Agotado</span></div>`
          }
        </div>
        <div class="p-4 flex flex-col items-center">
          <p class="text-sm font-bold text-gray-900 leading-tight line-clamp-2 min-h-[40px]">${product.name}</p>
          <div class="mt-2 w-8 h-1 bg-gradient-to-r from-brand-pink to-brand-mexican rounded-full opacity-50 group-hover:opacity-100 transition-opacity"></div>
          <p class="text-xl font-black text-brand-mexican mt-3">${money(product.price_normal)}</p>
          <p class="text-[11px] font-semibold text-gray-400 mt-1 uppercase tracking-wider">Disp: <span class="${v.stock <= 5 && v.stock > 0 ? 'text-red-500' : 'text-gray-600'}">${v.stock}</span></p>
        </div>
      </button>`;
  }

  // Card de modelo agrupado (1 tarjeta por modelo; al hacer clic despliega sus variantes).
  function modelCardHtml(product) {
    const totalStock = product.variants.reduce((sum, v) => sum + Number(v.stock || 0), 0);
    const availVariants = product.variants.filter((v) => Number(v.stock || 0) > 0).length;
    const totalVariants = product.variants.length;
    const imgUrl = coverImageForProduct(product);
    const inCartQty = cartQtyForProduct(product.id);
    const singleVariant = totalVariants === 1 ? product.variants[0] : null;
    const actionAttr = singleVariant
      ? `data-quick-add="${escapeHtml(singleVariant.id)}"`
      : `data-open-model="${escapeHtml(product.id)}"`;

    return `
      <button type="button" ${actionAttr} ${totalStock === 0 ? "disabled" : ""}
        class="group flex flex-col rounded-xl overflow-hidden border bg-white text-left shadow-sm transition-all duration-300 ${
          totalStock === 0
            ? "border-gray-100 opacity-50 cursor-not-allowed grayscale"
            : inCartQty > 0
              ? "border-brand-mexican/50 ring-2 ring-brand-pink/25 hover:shadow-lg hover:-translate-y-1"
              : "border-gray-100 hover:shadow-lg hover:-translate-y-1 hover:border-brand-pink/40"
        }">
        <div class="relative w-full h-28 sm:h-36 flex-shrink-0 bg-gray-50 overflow-hidden flex items-center justify-center p-2">
          ${
            imgUrl
              ? `<img src="${escapeHtml(imgUrl)}" loading="lazy" decoding="async" alt="${escapeHtml(product.name)}" class="w-full h-full object-contain mix-blend-multiply group-hover:scale-105 transition-transform duration-500" />`
              : `<i class="fa-solid fa-image text-2xl text-gray-200"></i>`
          }
          ${product.is_on_sale ? `<span class="absolute top-2 left-2 bg-gradient-to-r from-red-500 to-rose-600 text-white text-[9px] font-bold px-2 py-0.5 rounded-md shadow-sm">OFERTA</span>` : ""}
          ${
            inCartQty > 0
              ? `<span class="absolute top-2 right-2 bg-brand-mexican text-white text-[10px] font-extrabold px-2 py-0.5 rounded-full shadow-sm">${inCartQty} en venta</span>`
              : `<span class="absolute bottom-2 right-2 bg-gray-900/75 text-white text-[10px] font-bold px-2 py-0.5 rounded-full backdrop-blur-sm">${totalVariants} ${totalVariants === 1 ? "variante" : "variantes"}</span>`
          }
          ${totalStock === 0 ? `<span class="absolute inset-0 bg-white/70 backdrop-blur-sm flex items-center justify-center text-xs font-black tracking-widest text-gray-800 uppercase">AGOTADO</span>` : ""}
        </div>
        <div class="p-3 flex-1 flex flex-col">
          <p class="text-[9px] text-gray-400 font-bold uppercase tracking-widest truncate mb-1">${escapeHtml(product.category)}</p>
          <p class="text-xs sm:text-sm font-bold text-gray-900 leading-tight line-clamp-2">${escapeHtml(product.name)}</p>
          <div class="flex items-center justify-between mt-auto pt-2.5">
            <div>
              <p class="text-sm sm:text-base font-black text-brand-mexican leading-none">${money(product.price_normal)}</p>
              <p class="text-[10px] text-gray-400 font-semibold mt-1">${availVariants} disp · ${totalStock} pzas</p>
            </div>
            <span class="w-7 h-7 rounded-full bg-brand-pink-light/40 text-brand-mexican flex items-center justify-center group-hover:bg-brand-mexican group-hover:text-white transition-colors flex-shrink-0">
              <i class="fa-solid ${singleVariant ? "fa-plus" : "fa-chevron-right"} text-[11px]"></i>
            </span>
          </div>
        </div>
      </button>`;
  }

  // Card de variante individual dentro del modelo seleccionado.
  function variantCardHtml(product, v) {
    const inCartQty = cartQtyForVariant(v.id);
    const remaining = Math.max(0, Number(v.stock || 0) - inCartQty);
    return `
      <button type="button" data-quick-add="${escapeHtml(v.id)}" ${v.stock === 0 || remaining === 0 ? "disabled" : ""}
        class="group flex flex-col rounded-xl overflow-hidden border bg-white text-left shadow-sm transition-all duration-200 ${
          v.stock === 0
            ? "border-gray-100 opacity-50 cursor-not-allowed grayscale"
            : inCartQty > 0
              ? "border-brand-mexican ring-2 ring-brand-pink/30 hover:shadow-md hover:-translate-y-0.5"
              : "border-gray-100 hover:shadow-md hover:-translate-y-0.5 hover:border-brand-pink/40"
        }">
        <div class="relative w-full h-28 sm:h-32 flex-shrink-0 bg-gray-50 overflow-hidden flex items-center justify-center p-2">
          ${
            v.image_url
              ? `<img src="${escapeHtml(v.image_url)}" loading="lazy" decoding="async" alt="${escapeHtml(v.color)}" class="w-full h-full object-contain mix-blend-multiply group-hover:scale-105 transition-transform duration-300" />`
              : `<i class="fa-solid fa-image text-2xl text-gray-200"></i>`
          }
          ${
            inCartQty > 0
              ? `<span class="absolute top-2 right-2 bg-brand-mexican text-white text-[11px] font-black px-2 py-0.5 rounded-full shadow">x${inCartQty}</span>`
              : ""
          }
          ${v.stock === 0 ? `<span class="absolute inset-0 bg-white/75 backdrop-blur-sm flex items-center justify-center text-xs font-black tracking-widest text-gray-800 uppercase">AGOTADO</span>` : ""}
        </div>
        <div class="p-3 flex-1 flex flex-col">
          <p class="text-xs sm:text-sm font-bold text-gray-900 leading-tight line-clamp-2">${escapeHtml(v.color || "Sin color")}</p>
          <p class="text-[10px] font-mono text-gray-400 mt-1 truncate">${escapeHtml(v.sku || "")}</p>
          <div class="flex items-center justify-between mt-auto pt-2">
            <span class="text-[11px] font-bold ${v.stock <= 5 && v.stock > 0 ? "text-amber-600" : "text-gray-500"}">Stock: ${v.stock}</span>
            <span class="w-7 h-7 rounded-full ${inCartQty > 0 ? "bg-brand-mexican text-white" : "bg-brand-pink-light/40 text-brand-mexican group-hover:bg-brand-mexican group-hover:text-white"} flex items-center justify-center transition-colors">
              <i class="fa-solid fa-plus text-[11px]"></i>
            </span>
          </div>
        </div>
      </button>`;
  }

  function html() {
    const totals = productLineTotals();
    const totalsLabel = Object.entries(totals)
      .map(([line, n]) => `${n} ${line}`)
      .join(" · ");
    const savings = itemsSavings();
    const categories = catalogCategories();
    const models = filteredModels();
    const selectedModel = selectedModelId ? sellableProducts().find((p) => p.id === selectedModelId) || null : null;
    if (selectedModelId && !selectedModel) selectedModelId = null;

    let visibleVariants = [];
    if (selectedModel) {
      const vf = normalizeText(variantFilter).trim();
      visibleVariants = [...selectedModel.variants]
        .filter((v) => {
          if (!vf) return true;
          return normalizeText(`${v.color || ""} ${v.sku || ""}`).includes(vf);
        })
        .sort((a, b) => {
          const aOut = Number(a.stock || 0) === 0 ? 1 : 0;
          const bOut = Number(b.stock || 0) === 0 ? 1 : 0;
          if (aOut !== bOut) return aOut - bOut;
          return (a.color || "").localeCompare(b.color || "", "es");
        });
    }
    return `
      <div class="fade-in flex flex-col gap-6">
      <div class="flex flex-col lg:flex-row gap-6">
        <!-- Columna Izquierda: Carrito y Cobro -->
        <div class="w-full lg:w-[450px] xl:w-[500px] flex-shrink-0 flex flex-col gap-4 min-w-0">
          
          <!-- Buscador -->
          <div class="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 relative z-20">
            <div class="flex items-center justify-between mb-2">
              <label class="text-[11px] font-bold uppercase tracking-widest text-gray-400 block">Buscar Producto</label>
              <kbd class="hidden sm:inline text-[10px] font-mono bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded border border-gray-200">F2</kbd>
            </div>
            <div class="relative group">
              <div class="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                <i class="fa-solid fa-barcode text-gray-400 group-focus-within:text-brand-pink transition-colors"></i>
              </div>
              <input id="barcode-input" type="text" autocomplete="off" placeholder="Escanea SKU o busca por nombre..."
                value="${escapeHtml(search)}"
                class="w-full pl-11 pr-4 py-3.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-brand-pink focus:bg-white focus:ring-4 focus:ring-brand-pink/10 font-mono text-sm transition-all" />
            </div>
          </div>

          <!-- Carrito -->
          <div class="bg-white rounded-2xl shadow-sm border border-gray-100 flex flex-col">
            <div class="px-5 py-4 border-b border-gray-50 flex items-center justify-between gap-2 bg-white rounded-t-2xl">
              <h3 class="font-display font-bold text-gray-900 text-base"><i class="fa-solid fa-cart-shopping text-brand-mexican mr-2"></i>Venta Actual</h3>
              <div class="flex items-center gap-2 min-w-0">
                ${totalsLabel ? `<span class="text-[10px] font-bold uppercase tracking-widest bg-brand-pink-light/30 text-brand-mexican px-3 py-1.5 rounded-full truncate" title="Mayoreo solo combina piezas de la misma línea">${escapeHtml(totalsLabel)}</span>` : ""}
                ${cart.length > 0 ? `<button type="button" id="clear-cart-btn" title="Vaciar carrito (Alt+Backspace)" class="text-xs text-gray-400 hover:text-red-500 px-2 py-1 rounded-lg hover:bg-red-50 transition-colors flex-shrink-0"><i class="fa-solid fa-trash-can"></i></button>` : ""}
              </div>
            </div>
            
            <div class="overflow-y-auto hide-scrollbar bg-gray-50/30 p-2 space-y-2 max-h-[350px] lg:max-h-[500px]">
              ${
                cart.length === 0
                  ? `<div class="flex flex-col items-center justify-center h-full py-16 text-gray-300">
                      <div class="w-16 h-16 rounded-full bg-gray-50 flex items-center justify-center mb-3">
                        <i class="fa-solid fa-basket-shopping text-3xl"></i>
                      </div>
                      <p class="text-sm font-medium">El carrito está vacío</p>
                    </div>`
                  : cart
                      .map(
                        (item) => `
                <div data-cart-row="${item.variant.id}" class="bg-white border border-gray-100 rounded-xl p-3 shadow-sm hover:shadow-md hover:border-brand-pink/20 transition-all flex flex-col sm:flex-row sm:items-center gap-3">
                  
                  <div class="flex-1 min-w-0">
                    <p class="font-bold text-gray-900 text-sm leading-tight mb-1 truncate">${item.product.name}</p>
                    <p class="text-[11px] text-gray-500 font-medium">${item.variant.color} <span class="mx-1 text-gray-300">•</span> <span class="font-mono text-brand-mexican bg-brand-pink-light/20 px-1.5 py-0.5 rounded">${item.variant.sku}</span></p>
                    ${
                      item.product.is_bundle
                        ? ""
                        : `<select data-price-tier="${item.variant.id}" class="mt-2 w-full sm:w-auto text-[11px] font-semibold border border-gray-200 bg-gray-50 rounded-lg px-2 py-1.5 text-gray-600 outline-none focus:border-brand-pink focus:ring-2 focus:ring-brand-pink/10 transition-all cursor-pointer appearance-none">
                            <option value="" ${!item.priceOverride ? "selected" : ""}>Automático (por cantidad)</option>
                            <option value="normal" ${item.priceOverride === "normal" ? "selected" : ""}>Menudeo</option>
                            <option value="medio" ${item.priceOverride === "medio" ? "selected" : ""}>Medio</option>
                            <option value="wholesale" ${item.priceOverride === "wholesale" ? "selected" : ""}>Mayoreo</option>
                            <option value="super_wholesale" ${item.priceOverride === "super_wholesale" ? "selected" : ""}>Súper Mayoreo</option>
                          </select>`
                    }
                  </div>

                  <div class="flex items-center justify-between sm:flex-col sm:items-end sm:justify-center gap-2 flex-shrink-0">
                    <p class="font-black text-gray-900 text-base">${money(lineUnitPrice(item))}</p>
                    <div class="flex items-center bg-gray-50 border border-gray-200 rounded-lg overflow-hidden">
                      <button data-qty-minus="${item.variant.id}" class="w-10 h-10 flex items-center justify-center text-gray-500 hover:bg-gray-200 hover:text-gray-900 transition-colors active:bg-gray-300">
                        <i class="fa-solid fa-minus text-xs"></i>
                      </button>
                      <span class="w-10 text-center text-sm font-bold text-gray-900">${item.quantity}</span>
                      <button data-qty-plus="${item.variant.id}" class="w-10 h-10 flex items-center justify-center bg-brand-pink-light/50 text-brand-mexican hover:bg-brand-pink-light hover:text-brand-pink transition-colors active:bg-brand-pink active:text-white">
                        <i class="fa-solid fa-plus text-xs"></i>
                      </button>
                    </div>
                  </div>
                </div>`
                      )
                      .join("")
              }
            </div>

            <div class="mt-auto border-t border-gray-100 bg-white p-5 rounded-b-2xl">
              <!-- Resumen Total -->
              <div class="flex flex-col gap-3 mb-5">
                <div class="flex justify-between items-end">
                  <div>
                    <span class="text-[10px] font-bold uppercase tracking-widest text-gray-400 block mb-1">Total a Cobrar</span>
                    <span class="text-4xl font-display font-black text-gray-900 leading-none">${money(grandTotal())}</span>
                  </div>
                  <div class="text-right">
                    ${needsShipping ? `<span class="text-[10px] text-gray-500 font-medium block">incl. ${money(shippingCostValue())} de envío</span>` : ""}
                    ${savings > 0 ? `<span class="text-xs text-emerald-600 font-bold bg-emerald-50 px-2 py-1 rounded-md mt-1 inline-block"><i class="fa-solid fa-piggy-bank mr-1"></i>Ahorro: ${money(savings)}</span>` : ""}
                  </div>
                </div>
              </div>

              <!-- Pagó Con y Cambio -->
              <div class="grid grid-cols-2 gap-3 mb-5">
                <div class="bg-gray-50 rounded-xl border border-gray-200 p-3 flex flex-col focus-within:border-brand-pink focus-within:ring-2 focus-within:ring-brand-pink/10 transition-all">
                  <div class="flex items-center justify-between mb-1">
                    <span class="text-[10px] font-bold uppercase tracking-widest text-gray-400">Pagó Con</span>
                    <kbd class="hidden sm:inline text-[9px] font-mono bg-white text-gray-400 px-1 rounded border border-gray-200">F4</kbd>
                  </div>
                  <div class="flex items-center">
                    <span class="text-gray-400 font-bold mr-1">$</span>
                    <input id="amount-paid" type="text" inputmode="decimal" class="w-full text-xl font-bold text-gray-900 outline-none bg-transparent" placeholder="0.00" value="${escapeHtml(amountPaid)}" />
                  </div>
                </div>
                <div class="bg-gray-50 rounded-xl border border-gray-200 p-3 flex flex-col">
                  <span class="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-1">Su Cambio</span>
                  <span class="text-xl font-black ${change() > 0 ? "text-emerald-600" : "text-gray-400"}">${money(change())}</span>
                </div>
              </div>

              <!-- Cliente y Envío -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
                <div class="relative group">
                  <i class="fa-solid fa-user absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-300 group-focus-within:text-brand-pink transition-colors"></i>
                  <input id="customer-name" type="text" placeholder="Cliente de mostrador" value="${escapeHtml(customerName)}"
                    class="w-full pl-10 pr-4 py-3 bg-white border border-gray-200 rounded-xl text-sm outline-none focus:border-brand-pink focus:ring-4 focus:ring-brand-pink/10 transition-all font-medium" />
                </div>
                <label class="flex items-center justify-between gap-3 cursor-pointer bg-white border border-gray-200 rounded-xl px-4 py-3 hover:border-gray-300 transition-colors" title="Activar/desactivar envío (F6)">
                  <span class="text-xs font-bold text-gray-600 uppercase tracking-wider flex items-center gap-1.5">
                    <i class="fa-solid fa-truck text-gray-400"></i>Envío
                    <kbd class="hidden sm:inline text-[9px] font-mono bg-gray-100 text-gray-400 px-1 rounded">F6</kbd>
                  </span>
                  <span class="relative inline-block w-10 h-6 flex-shrink-0">
                    <input type="checkbox" id="needs-shipping" ${needsShipping ? "checked" : ""} class="peer sr-only" />
                    <span class="block w-10 h-6 bg-gray-200 peer-checked:bg-gradient-to-r peer-checked:from-brand-pink peer-checked:to-brand-mexican rounded-full transition-colors shadow-inner"></span>
                    <span class="absolute left-1 top-1 w-4 h-4 bg-white rounded-full shadow-sm transition-transform peer-checked:translate-x-4"></span>
                  </span>
                </label>
              </div>
              ${needsShipping ? shippingFieldsHtml() : ""}

              <!-- Métodos de Pago -->
              <div class="grid grid-cols-3 gap-3 mb-5">
                <button data-payment="cash" title="Efectivo (F7)" class="payment-btn relative flex flex-col items-center justify-center gap-2 py-4 rounded-xl border-2 transition-all duration-300 ${
                  paymentMethod === "cash" ? "border-brand-pink bg-brand-pink-light/20 text-brand-mexican shadow-md shadow-brand-pink/10 scale-[1.02]" : "border-gray-100 bg-gray-50 text-gray-500 hover:bg-gray-100 hover:text-gray-900"
                }">
                  <kbd class="hidden sm:inline absolute top-1.5 right-1.5 text-[9px] font-mono bg-white/80 text-gray-400 px-1 rounded border border-gray-200">F7</kbd>
                  <i class="fa-solid fa-money-bill-wave text-xl"></i>
                  <span class="text-[10px] font-bold uppercase tracking-widest">Efectivo</span>
                </button>
                <button data-payment="card" title="Terminal (F8)" class="payment-btn relative flex flex-col items-center justify-center gap-2 py-4 rounded-xl border-2 transition-all duration-300 ${
                  paymentMethod === "card" ? "border-brand-pink bg-brand-pink-light/20 text-brand-mexican shadow-md shadow-brand-pink/10 scale-[1.02]" : "border-gray-100 bg-gray-50 text-gray-500 hover:bg-gray-100 hover:text-gray-900"
                }">
                  <kbd class="hidden sm:inline absolute top-1.5 right-1.5 text-[9px] font-mono bg-white/80 text-gray-400 px-1 rounded border border-gray-200">F8</kbd>
                  <i class="fa-solid fa-credit-card text-xl"></i>
                  <span class="text-[10px] font-bold uppercase tracking-widest">Terminal</span>
                </button>
                <button data-payment="spei" title="Transferencia (F9)" class="payment-btn relative flex flex-col items-center justify-center gap-2 py-4 rounded-xl border-2 transition-all duration-300 ${
                  paymentMethod === "spei" ? "border-brand-pink bg-brand-pink-light/20 text-brand-mexican shadow-md shadow-brand-pink/10 scale-[1.02]" : "border-gray-100 bg-gray-50 text-gray-500 hover:bg-gray-100 hover:text-gray-900"
                }">
                  <kbd class="hidden sm:inline absolute top-1.5 right-1.5 text-[9px] font-mono bg-white/80 text-gray-400 px-1 rounded border border-gray-200">F9</kbd>
                  <i class="fa-solid fa-building-columns text-xl"></i>
                  <span class="text-[10px] font-bold uppercase tracking-widest">Transf.</span>
                </button>
              </div>
              ${
                paymentMethod === "spei"
                  ? `<div class="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-4 flex items-start gap-3">
                      <i class="fa-solid fa-triangle-exclamation text-amber-500 mt-0.5"></i>
                      <p class="text-[11px] text-amber-800 font-medium leading-relaxed">Quedará pendiente de pago hasta que confirmes el depósito en el Dashboard.</p>
                    </div>`
                  : ""
              }
              ${error ? `<div class="bg-red-50 border border-red-200 rounded-xl p-3 mb-4 text-red-600 text-xs font-bold text-center">${escapeHtml(error)}</div>` : ""}
              
              <!-- Botón Final -->
              <button id="checkout-btn" ${cart.length === 0 || busy ? "disabled" : ""} title="Ejecutar cobro (F10 o Ctrl+Enter)"
                class="w-full h-16 bg-gradient-to-r from-brand-pink to-brand-mexican hover:opacity-90 text-white font-black text-xl rounded-xl shadow-lg shadow-brand-pink/30 disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none transition-all flex items-center justify-center gap-3">
                ${busy ? `<i class="fa-solid fa-spinner fa-spin text-2xl"></i><span>Procesando...</span>` : `<i class="fa-solid fa-cash-register text-2xl"></i><span>COBRAR ${money(grandTotal())}</span><kbd class="hidden sm:inline text-xs font-mono bg-white/20 px-2 py-0.5 rounded">F10</kbd>`}
              </button>
            </div>
          </div>
        </div>

        <!-- Columna Derecha: Catálogo por Modelos / Variantes -->
        <div class="flex-1 flex flex-col min-w-0">

          <div class="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden flex-1 flex flex-col">
            <div class="px-5 py-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3 bg-white">
              ${
                selectedModel
                  ? `
                <div class="flex items-center gap-3 min-w-0">
                  <button type="button" id="back-to-models-btn" title="Volver a modelos (Esc)"
                    class="flex-shrink-0 inline-flex items-center gap-1.5 bg-gray-100 hover:bg-brand-pink-light/30 hover:text-brand-mexican text-gray-700 px-3 py-2 rounded-xl text-xs font-bold transition-colors">
                    <i class="fa-solid fa-arrow-left"></i>
                    <span>Modelos</span>
                    <kbd class="hidden sm:inline text-[9px] font-mono bg-white border border-gray-200 px-1 rounded text-gray-400">Esc</kbd>
                  </button>
                  <div class="min-w-0">
                    <p class="text-[10px] font-bold uppercase tracking-widest text-gray-400 truncate">${escapeHtml(selectedModel.category)}</p>
                    <h4 class="text-base font-display font-bold text-gray-900 truncate">${escapeHtml(selectedModel.name)}</h4>
                  </div>
                </div>
                <div class="flex items-center gap-2 flex-shrink-0">
                  <span class="text-sm font-black text-brand-mexican bg-brand-pink-light/25 px-3 py-1.5 rounded-xl">${money(selectedModel.price_normal)}</span>
                  <span class="text-xs font-semibold text-gray-400">${selectedModel.variants.length} variantes</span>
                </div>`
                  : `
                <h4 class="text-base font-display font-bold text-gray-900"><i class="fa-solid fa-grip text-brand-mexican mr-2"></i>Catálogo por Modelo</h4>
                <span class="text-xs font-semibold text-gray-400">${models.length} ${models.length === 1 ? "modelo" : "modelos"}</span>`
              }
            </div>
            <div class="p-5 flex-1 bg-gray-50/30">
              ${
                selectedModel
                  ? `
                ${
                  selectedModel.variants.length > 6
                    ? `
                  <div class="mb-4 relative">
                    <i class="fa-solid fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 text-xs"></i>
                    <input id="variant-filter-input" type="text" autocomplete="off" placeholder="Filtrar color, diseño o SKU de este modelo..."
                      value="${escapeHtml(variantFilter)}"
                      class="w-full pl-9 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl text-xs sm:text-sm outline-none focus:border-brand-pink focus:ring-2 focus:ring-brand-pink/15" />
                  </div>`
                    : ""
                }
                <p class="text-xs text-gray-500 mb-4">Toca la variante vendida para agregarla a la venta actual. Puedes tocar varias seguidas.</p>
                <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  ${visibleVariants.map((v) => variantCardHtml(selectedModel, v)).join("")}
                  ${visibleVariants.length === 0 ? `<div class="col-span-full text-center text-gray-400 py-10"><p class="text-sm">Sin variantes que coincidan.</p></div>` : ""}
                </div>`
                  : `
                <div class="mb-5 border-b border-gray-100 pb-4">
                  ${categoryPillsHtml(catalogCategoryFilter, "catalog-category", categories, true)}
                </div>
                <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  ${models.map((product) => modelCardHtml(product)).join("")}
                  ${models.length === 0 ? `<div class="col-span-full text-center text-gray-400 py-12"><i class="fa-solid fa-magnifying-glass text-3xl mb-2"></i><p>Sin resultados.</p></div>` : ""}
                </div>`
              }
            </div>
          </div>
        </div>
      </div>
      </div>
    `;
  }

  function bind(el, rerender) {
    const barcodeInput = el.querySelector("#barcode-input");
    barcodeInput.addEventListener("input", () => {
      search = barcodeInput.value;
      if (selectedModelId) {
        selectedModelId = null;
        variantFilter = "";
      }
      rerender();
      const input = el.querySelector("#barcode-input");
      input.focus();
      input.selectionStart = input.value.length;
    });
    barcodeInput.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      const term = search.trim().toLowerCase();
      if (!term) return;
      const exact = sellableVariants().find(({ variant }) => variant.sku.toLowerCase() === term);
      const matches = exact ? [exact] : filteredFullCatalog().filter(({ variant }) => variant.stock > 0);
      if (exact || matches.length === 1) {
        const chosen = exact || matches[0];
        if (chosen.variant.stock > 0) {
          addToCart(chosen.product, chosen.variant, 1);
          search = "";
          rerender();
          el.querySelector("#barcode-input")?.focus();
        }
      } else {
        const matchedModels = filteredModels();
        if (matchedModels.length === 1) {
          selectedModelId = matchedModels[0].id;
          variantFilter = "";
          rerender();
        }
      }
    });

    el.querySelector("#back-to-models-btn")?.addEventListener("click", () => {
      selectedModelId = null;
      variantFilter = "";
      rerender();
    });

    const variantFilterInput = el.querySelector("#variant-filter-input");
    if (variantFilterInput) {
      variantFilterInput.addEventListener("input", () => {
        variantFilter = variantFilterInput.value;
        rerender();
        const inp = el.querySelector("#variant-filter-input");
        inp?.focus();
        if (inp) inp.selectionStart = inp.selectionEnd = inp.value.length;
      });
    }

    el.querySelectorAll("[data-open-model]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedModelId = btn.dataset.openModel;
        variantFilter = "";
        rerender();
      });
    });

    el.querySelector("#clear-cart-btn")?.addEventListener("click", () => {
      cart = [];
      amountPaid = "";
      error = null;
      rerender();
      showToast("Venta vaciada", "info");
    });


    el.querySelectorAll("[data-catalog-category]").forEach((btn) => {
      btn.addEventListener("click", () => {
        catalogCategoryFilter = btn.dataset.catalogCategory;
        selectedModelId = null;
        variantFilter = "";
        rerender();
      });
    });

    el.querySelectorAll("[data-quick-add]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const found = sellableVariants().find((sv) => sv.variant.id === btn.dataset.quickAdd);
        if (!found) return;
        addToCart(found.product, found.variant, 1);
        rerender();
      });
    });

    el.querySelectorAll("[data-qty-plus]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = findCartItem(btn.dataset.qtyPlus);
        if (item && item.quantity < item.variant.stock) item.quantity += 1;
        rerender();
      });
    });
    el.querySelectorAll("[data-qty-minus]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = findCartItem(btn.dataset.qtyMinus);
        if (item) item.quantity -= 1;
        cart = cart.filter((i) => i.quantity > 0);
        rerender();
      });
    });
    el.querySelectorAll("[data-price-tier]").forEach((select) => {
      select.addEventListener("change", (e) => {
        const item = findCartItem(select.dataset.priceTier);
        if (item) item.priceOverride = e.target.value || null;
        rerender();
      });
    });

    el.querySelectorAll(".payment-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        paymentMethod = btn.dataset.payment;
        rerender();
      });
    });

    el.querySelector("#amount-paid").addEventListener("input", (e) => {
      amountPaid = e.target.value;
      rerender();
      const input = el.querySelector("#amount-paid");
      input.focus();
      input.selectionStart = input.selectionEnd = input.value.length;
    });

    el.querySelector("#customer-name").addEventListener("input", (e) => {
      customerName = e.target.value;
    });

    el.querySelector("#needs-shipping").addEventListener("change", (e) => {
      needsShipping = e.target.checked;
      rerender();
    });

    if (needsShipping) {
      el.querySelectorAll("[data-shipping-field]").forEach((input) => {
        input.addEventListener("input", (e) => {
          shipping[input.dataset.shippingField] = e.target.value;
        });
      });
      const shippingCostInput = el.querySelector("#shipping-cost-input");
      shippingCostInput.addEventListener("input", (e) => {
        shippingCost = e.target.value;
        rerender();
        const input = el.querySelector("#shipping-cost-input");
        input.focus();
        input.selectionStart = input.selectionEnd = input.value.length;
      });
    }

    const checkoutBtn = el.querySelector("#checkout-btn");
    if (checkoutBtn) {
      checkoutBtn.addEventListener("click", async () => {
        error = null;
        busy = true;
        rerender();
        try {
          const payload = {
            items: cart.map((item) => ({ variant_id: item.variant.id, quantity: item.quantity, price_tier: item.priceOverride })),
            payment_method: paymentMethod,
            customer_name: customerName,
          };
          if (needsShipping) {
            payload.shipping = shipping;
            payload.shipping_cost = shippingCostValue();
          }
          const { order } = await posAccessApi.sale(payload);
          const totalOriginal = cart.reduce((acc, item) => acc + Number(item.product.price_normal) * item.quantity, 0) + shippingCostValue();
          const savings = totalOriginal - order.total;
          const paid = parseFloat(amountPaid) || order.total;
          const posContext = {
            amountPaid: paid,
            change: paid - order.total,
            savings: savings > 0 ? savings : 0
          };
          cart = [];
          amountPaid = "";
          customerName = "";
          needsShipping = false;
          selectedModelId = null;
          variantFilter = "";
          shipping = { full_name: "", phone: "", street: "", colonia: "", city: "", state: "", postal_code: "", carrier: "" };
          shippingCost = "";
          await loadProducts();
          busy = false;
          showSaleCompleteModal(order, ticketSettings, posContext, () => {
            el.querySelector("#barcode-input")?.focus();
          });
          rerender();
        } catch (err) {
          busy = false;
          if (err.status === 401 && onUnauthorized) {
            onUnauthorized();
            return;
          }
          error = err.message;
          rerender();
        }
      });
    }
  }

  let keydownHandler = null;

  return {
    unmount() {
      if (keydownHandler) {
        document.removeEventListener("keydown", keydownHandler);
        keydownHandler = null;
      }
    },

    async mount(el) {
      el.innerHTML = `<div class="text-center py-12 text-gray-400">Cargando catálogo...</div>`;
      try {
        await loadProducts();
      } catch (err) {
        if (err.status === 401 && onUnauthorized) {
          onUnauthorized();
          return;
        }
        el.innerHTML = `<p class="text-red-500 text-center py-12">${escapeHtml(err.message)}</p>`;
        return;
      }
      // No bloquea el cobro si falla -- el ticket simplemente se imprime con los
      // valores por default (sin logo/mensaje personalizado).
      posAccessApi.getTicketSettings().then((s) => { ticketSettings = s; }).catch(() => {});
      const rerender = () => {
        el.innerHTML = html();
        bind(el, rerender);
      };
      rerender();

      keydownHandler = (e) => {
        if (document.getElementById("sale-complete-modal") || document.getElementById("pos-shortcuts-modal")) return;

        if (e.key === "Escape" && selectedModelId) {
          e.preventDefault();
          selectedModelId = null;
          variantFilter = "";
          rerender();
          return;
        }

        if (e.key === "F2" || (e.key === "/" && !isTypingTarget(e.target))) {
          e.preventDefault();
          const input = el.querySelector("#barcode-input");
          input?.focus();
          input?.select();
          return;
        }
        if (e.key === "F4") {
          e.preventDefault();
          const input = el.querySelector("#amount-paid");
          input?.focus();
          input?.select();
          return;
        }
        if (e.key === "F6") {
          e.preventDefault();
          needsShipping = !needsShipping;
          rerender();
          return;
        }
        if (e.key === "F7") {
          e.preventDefault();
          paymentMethod = "cash";
          rerender();
          return;
        }
        if (e.key === "F8") {
          e.preventDefault();
          paymentMethod = "card";
          rerender();
          return;
        }
        if (e.key === "F9") {
          e.preventDefault();
          paymentMethod = "spei";
          rerender();
          return;
        }
        if (e.key === "F10" || ((e.ctrlKey || e.metaKey) && e.key === "Enter")) {
          e.preventDefault();
          const btn = el.querySelector("#checkout-btn");
          if (btn && !btn.disabled) btn.click();
          return;
        }
        if (e.altKey && e.key === "Backspace" && cart.length > 0) {
          e.preventDefault();
          cart = [];
          amountPaid = "";
          error = null;
          rerender();
          showToast("Venta vaciada", "info");
          return;
        }
        if (!isTypingTarget(e.target) && cart.length > 0) {
          const last = cart[cart.length - 1];
          if (e.key === "+" || e.key === "=") {
            e.preventDefault();
            if (last.quantity < last.variant.stock) {
              last.quantity += 1;
              rerender();
            }
          } else if (e.key === "-") {
            e.preventDefault();
            last.quantity -= 1;
            cart = cart.filter((i) => i.quantity > 0);
            rerender();
          }
        }
      };
      document.addEventListener("keydown", keydownHandler);

      // Solo al cargar la sección enfocamos el buscador (listo para un lector de
      // código de barras); en cada rerender posterior NO se debe robar el foco, o
      // cualquier clic (categoría, +/-, etc.) manda la página de vuelta al buscador.
      el.querySelector("#barcode-input")?.focus();
    },
  };
}
