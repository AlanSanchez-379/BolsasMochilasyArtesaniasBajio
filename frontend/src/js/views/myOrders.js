import { api } from "../api.js";
import { state as appState } from "../state.js";
import { bindNavLinks } from "../dom.js";
import { navigate, currentRenderToken } from "../router.js";
import { escapeHtml } from "../html.js";

function safeHttpUrl(url) {
  return typeof url === "string" && /^https?:\/\//i.test(url) ? url : null;
}

const currencyFormatter = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });
function money(n) {
  return currencyFormatter.format(n);
}

const STATUS_COLORS = {
  "Pendiente de pago": "bg-yellow-100 text-yellow-700",
  "Pago en validación": "bg-blue-100 text-blue-700",
  "Pago confirmado": "bg-brand-teal bg-opacity-30 text-teal-800",
  "Preparando pedido": "bg-brand-salmon bg-opacity-30 text-orange-800",
  Enviado: "bg-purple-100 text-purple-700",
  Entregado: "bg-green-100 text-green-700",
  "Cancelado / Reembolsado": "bg-red-100 text-red-700",
};

function carrierLabel(carrier) {
  if (!carrier) return "-";
  if (carrier === "3guerras") return "Tres Guerras";
  if (carrier === "zone_shipping") return "Envío";
  if (carrier === "international_pending") return "Envío internacional (pendiente)";
  if (carrier === "international_quoted") return "Envío internacional";
  if (carrier.startsWith("skydropx:")) return "Paquetería (cotizado)";
  if (carrier === "fixed_estafeta") return "Estafeta";
  if (carrier === "fixed_dhl") return "DHL";
  return carrier.toUpperCase();
}

function voucherWidgetHtml(order) {
  if (order.payment_method !== "spei" || !["Pendiente de pago", "Pago en validación"].includes(order.status)) return "";
  return `
    <div class="mt-4 pt-4 border-t border-orange-200 bg-orange-50 rounded p-4">
      <p class="text-sm font-semibold text-orange-800 mb-2">
        <i class="fa-solid fa-file-arrow-up mr-1"></i>${order.payment_voucher_url ? "Comprobante enviado" : "Sube tu comprobante SPEI"}
      </p>
      ${order.payment_voucher_url ? `<p class="text-xs text-orange-800 mb-2">Tu comprobante está en revisión. Puedes reemplazarlo si es necesario.</p>` : ""}
      <div class="flex flex-wrap gap-2 items-center">
        <input type="file" data-voucher-file="${order.id}" accept="image/*,.pdf" class="flex-1 min-w-[12rem] text-sm text-orange-800" />
        <button data-voucher-upload="${order.id}" class="bg-orange-800 text-white text-sm font-semibold px-4 py-2 rounded hover:opacity-90">Subir</button>
      </div>
      <p data-voucher-status="${order.id}" class="text-xs mt-2"></p>
    </div>
  `;
}

function orderCardHtml(order) {
  const badge = STATUS_COLORS[order.status] || "bg-gray-100 text-gray-700";
  const trackingUrl = safeHttpUrl(order.shipping.tracking_url_provider);
  return `
    <div class="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 mb-5">
      <div class="flex flex-wrap justify-between items-center gap-2 mb-4">
        <div>
          <p class="text-lg font-bold">${escapeHtml(order.order_number)}</p>
          <p class="text-sm text-gray-500">${new Date(order.created_at).toLocaleString("es-MX")}</p>
        </div>
        <span class="px-3 py-1 rounded-full text-sm font-semibold ${badge}">${escapeHtml(order.status)}</span>
      </div>
      <div class="space-y-1 mb-4">
        ${order.items
          .filter((i) => !i.bundle_parent_item_id)
          .map((i) => `<p class="text-sm text-gray-600">${i.quantity}x ${escapeHtml(i.product_name)} <span class="text-gray-400">(${escapeHtml(i.variant_color)})</span></p>`)
          .join("")}
      </div>
      <div class="flex justify-between items-center border-t pt-4">
        <span class="text-gray-500">Envío: ${escapeHtml(carrierLabel(order.shipping.carrier))}</span>
        <span class="text-xl font-bold text-brand-blue-dark">${money(order.total)}</span>
      </div>
      ${
        order.status === "Pendiente de pago" && order.spei_payment_deadline
          ? `<p class="text-sm text-brand-salmon font-semibold mt-2">
              <i class="fa-solid fa-clock mr-1"></i> Completa tu pago antes de ${new Date(order.spei_payment_deadline).toLocaleString("es-MX")}
            </p>`
          : ""
      }
          ${voucherWidgetHtml(order)}
      ${
        order.shipping.carrier === "international_pending" || order.shipping.carrier === "international_quoted"
          ? `<p class="text-sm text-brand-mexican font-semibold mt-2">
              <i class="fa-solid fa-globe mr-1"></i> ${
                order.shipping.carrier === "international_quoted"
                  ? `Costo de envío confirmado: ${money(order.shipping.cost)} (se cobra aparte).`
                  : "Cotizando tu envío internacional, puede tardar unos minutos -- vuelve a revisar pronto."
              }
            </p>`
          : ""
      }
      ${
        order.shipping.tracking_number
          ? `<p class="text-sm text-gray-600 mt-2">
              <i class="fa-solid fa-truck mr-1"></i>Guía: <strong>${escapeHtml(order.shipping.tracking_number)}</strong>
              ${trackingUrl ? ` — <a href="${escapeHtml(trackingUrl)}" target="_blank" rel="noopener" class="text-brand-blue-dark underline">Rastrear</a>` : ""}
            </p>`
          : ""
      }
    </div>
  `;
}

export async function renderMyOrders(container) {
  if (!appState.currentUser) {
    container.innerHTML = `
      <div class="max-w-xl mx-auto px-4 py-24 text-center fade-in">
        <h2 class="text-3xl font-bold mb-4">Inicia sesión para ver tus pedidos</h2>
        <button data-nav="/login" class="bg-brand-blue-dark text-white px-6 py-3 rounded-full font-semibold hover:bg-brand-blue">Iniciar Sesión</button>
      </div>`;
    container.querySelector("[data-nav]").addEventListener("click", () => navigate("/login"));
    return;
  }

  const token = currentRenderToken();
  container.innerHTML = `<div class="max-w-7xl mx-auto px-4 py-20 text-center text-xl text-gray-400">Cargando...</div>`;
  const { orders } = await api.myOrders();
  if (token !== currentRenderToken()) return;

  if (orders.length === 0) {
    container.innerHTML = `
      <div class="max-w-xl mx-auto px-4 py-24 text-center fade-in">
        <i class="fa-solid fa-box-open text-5xl text-brand-cream mb-6"></i>
        <h2 class="text-3xl font-bold mb-4">Aún no tienes pedidos</h2>
        <button data-nav="/categoria/Todos" class="bg-brand-blue-dark text-white px-6 py-3 rounded-full font-semibold hover:bg-brand-blue">Ir al catálogo</button>
      </div>`;
    bindNavLinks(container);
    return;
  }

  container.innerHTML = `
    <div class="max-w-3xl mx-auto px-4 py-10 fade-in">
      <h1 class="text-3xl font-bold mb-8">Mis Pedidos</h1>
      ${orders.map(orderCardHtml).join("")}
    </div>
  `;

  container.querySelectorAll("[data-voucher-upload]").forEach((uploadButton) => {
    uploadButton.addEventListener("click", async () => {
      const orderId = uploadButton.dataset.voucherUpload;
      const fileInput = container.querySelector(`[data-voucher-file="${orderId}"]`);
      const statusEl = container.querySelector(`[data-voucher-status="${orderId}"]`);
      const file = fileInput.files[0];
      if (!file) {
        statusEl.textContent = "Selecciona un archivo primero.";
        statusEl.className = "text-xs mt-2 text-red-600 font-semibold";
        return;
      }
      uploadButton.disabled = true;
      uploadButton.textContent = "Subiendo...";
      try {
        await api.uploadOrderVoucher(orderId, file);
        statusEl.textContent = "Comprobante recibido. Lo revisaremos y confirmaremos tu pago.";
        statusEl.className = "text-xs mt-2 text-emerald-700 font-semibold";
        uploadButton.textContent = "Subido";
      } catch (err) {
        statusEl.textContent = err.message;
        statusEl.className = "text-xs mt-2 text-red-600 font-semibold";
        uploadButton.disabled = false;
        uploadButton.textContent = "Subir";
      }
    });
  });
}
