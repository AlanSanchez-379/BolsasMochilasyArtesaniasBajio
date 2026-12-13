import { posAccessApi } from "../../api.js";
import { money, timeAgo, showToast } from "./shared.js";
import { escapeHtml } from "../../html.js";
import { getCurrentPushState, enablePosPushNotifications } from "./pushHelper.js";

function paymentLabel(method) {
  if (method === "spei") return "Transferencia";
  if (method === "paypal") return "PayPal";
  if (method === "card") return "Terminal";
  if (method === "mercado_pago") return "Mercado Pago";
  return "Efectivo";
}

// --- Sección "Dashboard": resumen de ventas, rendimiento detallado por trabajador,
// alertas push, inventario bajo y pedidos por validar. ---
export function createDashboardSection(onUnauthorized) {
  let stats = null;
  let error = null;
  let period = "day";
  let isLoading = true;
  let expandedStaffKey = null;
  let pushState = { supported: false, subscribed: false };

  function statCard(icon, label, value, sub, colorClass) {
    return `
      <div class="bg-white rounded-xl shadow-sm border border-gray-100 p-5 flex items-center gap-4">
        <div class="w-12 h-12 rounded-full flex items-center justify-center ${colorClass} flex-shrink-0">
          <i class="fa-solid ${icon} text-xl"></i>
        </div>
        <div class="min-w-0">
          <p class="text-gray-500 text-xs">${label}</p>
          <p class="text-2xl font-bold truncate">${value}</p>
          ${sub ? `<p class="text-xs text-gray-400">${sub}</p>` : ""}
        </div>
      </div>
    `;
  }

  function pendingRowHtml(o) {
    return `
      <div class="border border-gray-100 rounded-xl p-3" data-pending-row="${escapeHtml(o.id)}">
        <div class="flex justify-between items-start mb-2">
          <div>
            <p class="font-semibold text-sm">
              ${escapeHtml(o.order_number)}
              <span class="text-gray-400 font-normal">· ${escapeHtml(o.customer_name || "Cliente")}</span>
              ${o.sold_by_name ? `<span class="ml-1 text-[10px] bg-purple-50 text-purple-700 px-2 py-0.5 rounded-full font-bold">${escapeHtml(o.sold_by_name)}</span>` : ""}
              ${o.channel === "online" ? `<span class="ml-1 text-[10px] bg-brand-blue bg-opacity-30 text-brand-blue-dark px-2 py-0.5 rounded-full">ONLINE</span>` : ""}
            </p>
            <p class="text-xs text-gray-500 uppercase">${paymentLabel(o.payment_method)} · ${money(o.total)}</p>
            ${
              o.spei_payment_deadline
                ? `<p class="text-xs text-brand-salmon font-semibold mt-1"><i class="fa-solid fa-clock mr-1"></i>Vence: ${timeAgo(o.spei_payment_deadline)}</p>`
                : ""
            }
          </div>
          <span class="text-[10px] font-bold uppercase text-gray-400">${timeAgo(o.created_at)}</span>
        </div>
        <div class="flex gap-2">
          <button data-mark-paid="${escapeHtml(o.id)}" class="flex-1 bg-brand-teal text-white text-xs font-bold py-2 rounded-full hover:opacity-90">
            <i class="fa-solid fa-check mr-1"></i>Confirmar pago
          </button>
          <button data-cancel-pending="${escapeHtml(o.id)}" class="flex-1 bg-gray-100 text-gray-600 text-xs font-bold py-2 rounded-full hover:bg-gray-200">
            Cancelar
          </button>
        </div>
      </div>
    `;
  }

  function staffPerformanceSectionHtml() {
    const list = stats?.staff_performance || [];
    return `
      <div class="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 class="font-bold text-lg text-gray-900"><i class="fa-solid fa-user-check text-brand-mexican mr-2"></i>Ventas por Trabajador</h3>
            <p class="text-xs text-gray-500">Haz clic en cualquier persona para ver qué modelos vendió, a qué hora y cada ticket del periodo.</p>
          </div>
        </div>
        ${
          list.length === 0
            ? `<p class="text-gray-400 text-sm text-center py-6">Aún no hay trabajadores ni ventas físicas registradas en este periodo. Crea cuentas desde la pestaña <strong>Equipo</strong>.</p>`
            : `<div class="space-y-3">
                ${list
                  .map((s) => {
                    const key = s.staff_id || "__unassigned__";
                    const expanded = expandedStaffKey === key;
                    return `
                  <div class="border ${expanded ? "border-brand-pink bg-brand-pink-light/10" : "border-gray-100 bg-gray-50/40"} rounded-xl overflow-hidden transition-colors">
                    <button type="button" data-toggle-staff-perf="${escapeHtml(key)}" class="w-full p-4 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-gray-50 transition-colors">
                      <div class="min-w-0">
                        <div class="flex items-center gap-2 flex-wrap">
                          <span class="font-bold text-gray-900 text-sm">${escapeHtml(s.name)}</span>
                          ${
                            s.staff_id
                              ? `<span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                                  s.role === "admin" ? "bg-purple-100 text-purple-700" : "bg-blue-50 text-blue-700"
                                }">${s.role === "admin" ? "Admin" : "Cajero"}</span>`
                              : ""
                          }
                          ${!s.is_active ? `<span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-red-50 text-red-600">Desactivado</span>` : ""}
                        </div>
                        ${s.email ? `<p class="text-xs text-gray-400 font-mono">${escapeHtml(s.email)}</p>` : ""}
                      </div>
                      <div class="flex items-center gap-4 sm:gap-6">
                        <div class="text-right">
                          <p class="text-base font-black text-gray-900">${money(s.total_earnings)}</p>
                          <p class="text-[11px] text-gray-500">${s.sales_count} venta${s.sales_count === 1 ? "" : "s"} · ${s.total_pieces} pz</p>
                        </div>
                        <i class="fa-solid ${expanded ? "fa-chevron-up text-brand-mexican" : "fa-chevron-down text-gray-400"}"></i>
                      </div>
                    </button>

                    ${
                      expanded
                        ? `
                      <div class="px-4 pb-4 pt-2 border-t border-gray-200/70 bg-white space-y-4">
                        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
                          <!-- Modelos vendidos -->
                          <div class="bg-gray-50 rounded-xl p-4">
                            <h4 class="text-xs font-extrabold uppercase tracking-widest text-gray-600 mb-3">Modelos vendidos (${s.total_pieces} pzas)</h4>
                            ${
                              s.top_models.length === 0
                                ? `<p class="text-xs text-gray-400">Sin ventas en este periodo.</p>`
                                : `<ul class="space-y-2 max-h-60 overflow-y-auto pr-1">
                                    ${s.top_models
                                      .map(
                                        (m) => `
                                      <li class="flex items-center justify-between text-xs border-b border-gray-200/60 pb-1.5 last:border-0">
                                        <span class="font-semibold text-gray-800 truncate pr-2">${escapeHtml(m.product_name)}</span>
                                        <span class="flex-shrink-0 text-gray-600"><strong>${m.pieces} pz</strong> · ${money(m.revenue)}</span>
                                      </li>`
                                      )
                                      .join("")}
                                  </ul>`
                            }
                          </div>

                          <!-- Historial detallado con día, hora y piezas -->
                          <div class="bg-gray-50 rounded-xl p-4">
                            <h4 class="text-xs font-extrabold uppercase tracking-widest text-gray-600 mb-3">Detalle por día y hora</h4>
                            ${
                              s.recent_sales.length === 0
                                ? `<p class="text-xs text-gray-400">Sin movimientos en este periodo.</p>`
                                : `<div class="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                                    ${s.recent_sales
                                      .map(
                                        (sale) => `
                                      <div class="bg-white border border-gray-100 rounded-lg p-2.5 text-xs">
                                        <div class="flex items-center justify-between gap-2 mb-1">
                                          <span class="font-bold text-gray-900">${escapeHtml(sale.order_number)} · ${money(sale.total)}</span>
                                          <span class="text-[11px] text-gray-500">${timeAgo(sale.created_at)} · ${paymentLabel(sale.payment_method)}</span>
                                        </div>
                                        <p class="text-[11px] text-gray-600">
                                          ${sale.items
                                            .map((it) => `${it.quantity}x ${escapeHtml(it.product_name)}${it.variant_color ? ` (${escapeHtml(it.variant_color)})` : ""}`)
                                            .join(", ")}
                                        </p>
                                      </div>`
                                      )
                                      .join("")}
                                  </div>`
                            }
                          </div>
                        </div>
                      </div>`
                        : ""
                    }
                  </div>`;
                  })
                  .join("")}
              </div>`
        }
      </div>
    `;
  }

  function html() {
    if (error) return `<p class="text-red-500 text-center py-12">${escapeHtml(error)}</p>`;
    if (isLoading && !stats) return `<div class="text-center py-12 text-gray-400">Cargando dashboard...</div>`;

    const pending = stats.pending_validation_orders;

    return `
      <div class="fade-in space-y-6">
        <div class="flex flex-wrap justify-between items-center gap-4 bg-white p-4 rounded-2xl shadow-sm border border-gray-100">
          <div>
            <h2 class="text-lg font-bold">Resumen de Ventas</h2>
            <p class="text-xs text-gray-500">Filtrar estadísticas y rendimiento por periodo</p>
          </div>
          <div class="flex flex-wrap items-center gap-3">
            ${
              pushState.supported && !pushState.subscribed
                ? `<button type="button" id="dash-enable-push" class="bg-gray-900 hover:bg-brand-mexican text-white text-xs font-bold px-3.5 py-2 rounded-xl transition-colors">
                     <i class="fa-solid fa-bell mr-1.5"></i>Activar alertas en celular
                   </button>`
                : ""
            }
            <div class="flex bg-gray-100 p-1 rounded-lg">
              <button data-period="day" class="px-3 py-1.5 text-sm font-semibold rounded-md transition-all ${period === "day" ? "bg-white shadow-sm text-brand-mexican" : "text-gray-500 hover:text-gray-800"}">Hoy</button>
              <button data-period="week" class="px-3 py-1.5 text-sm font-semibold rounded-md transition-all ${period === "week" ? "bg-white shadow-sm text-brand-mexican" : "text-gray-500 hover:text-gray-800"}">Semana</button>
              <button data-period="month" class="px-3 py-1.5 text-sm font-semibold rounded-md transition-all ${period === "month" ? "bg-white shadow-sm text-brand-mexican" : "text-gray-500 hover:text-gray-800"}">Mes</button>
              <button data-period="year" class="px-3 py-1.5 text-sm font-semibold rounded-md transition-all ${period === "year" ? "bg-white shadow-sm text-brand-mexican" : "text-gray-500 hover:text-gray-800"}">Año</button>
              <button data-period="all" class="px-3 py-1.5 text-sm font-semibold rounded-md transition-all ${period === "all" ? "bg-white shadow-sm text-brand-mexican" : "text-gray-500 hover:text-gray-800"}">Histórico</button>
            </div>
          </div>
        </div>
        
        ${
          isLoading
            ? `<div class="text-center py-8 text-gray-400 text-sm">Actualizando datos...</div>`
            : `
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          ${statCard("fa-sack-dollar", "Ganancias Totales", money(stats.total_earnings), `${stats.total_sales} ventas`, "bg-brand-teal bg-opacity-30 text-teal-700")}
          ${statCard("fa-chart-line", "Utilidad Estimada", money(stats.total_profit), "ingresos − costo", "bg-brand-teal bg-opacity-30 text-teal-700")}
          ${statCard("fa-boxes-stacked", "Valor de Inventario Físico", money(stats.inventory_cost), "capital invertido", "bg-brand-pink-light text-brand-mexican")}
          ${statCard("fa-globe", "Ventas Online", money(stats.online.earnings), `${stats.online.sales} pedidos`, "bg-brand-blue bg-opacity-30 text-brand-blue-dark")}
          ${statCard("fa-store", "Ventas Tienda", money(stats.in_store.earnings), `${stats.in_store.sales} ventas`, "bg-brand-cream text-orange-700")}
          ${statCard("fa-hourglass-half", "Por Validar", pending.length, "pagos pendientes", "bg-brand-salmon bg-opacity-30 text-orange-700")}
        </div>

        ${staffPerformanceSectionHtml()}
        `
        }

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div class="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
            <h3 class="font-bold text-lg mb-1"><i class="fa-solid fa-clock-rotate-left text-brand-salmon mr-2"></i>Pedidos por Validar</h3>
            <p class="text-xs text-gray-400 mb-4">Confirma pagos pendientes (efectivo/tarjeta por confirmar o transferencias), en línea y en tienda.</p>
            ${
              pending.length === 0
                ? `<p class="text-gray-400 text-sm text-center py-8">No hay pagos pendientes.</p>`
                : `<div class="space-y-3 max-h-96 overflow-y-auto pr-1">${pending.map(pendingRowHtml).join("")}</div>`
            }
          </div>

          <div class="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
            <h3 class="font-bold text-lg mb-1"><i class="fa-solid fa-triangle-exclamation text-red-400 mr-2"></i>Alertas de Inventario</h3>
            <p class="text-xs text-gray-400 mb-4">Colores/modelos a punto de agotarse.</p>
            ${
              stats.low_stock.length === 0
                ? `<p class="text-gray-400 text-sm text-center py-8">Todo el inventario está en niveles saludables.</p>`
                : `<div class="space-y-2 max-h-96 overflow-y-auto pr-1">
                    ${stats.low_stock
                      .map(
                        (v) => `
                      <div class="flex items-center justify-between border-b border-gray-50 pb-2">
                        <div>
                          <p class="text-sm font-semibold">${escapeHtml(v.product_name)}</p>
                          <p class="text-xs text-gray-500">${escapeHtml(v.color)} · SKU ${escapeHtml(v.sku)}</p>
                        </div>
                        <span class="text-sm font-bold ${v.stock === 0 ? "text-red-500" : "text-orange-500"}">
                          ${v.stock === 0 ? "AGOTADO" : `${v.stock} pzs`}
                        </span>
                      </div>`
                      )
                      .join("")}
                  </div>`
            }
          </div>
        </div>

        <div class="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-x-auto">
          <div class="p-6 pb-0">
            <h3 class="font-bold text-lg mb-1"><i class="fa-solid fa-receipt text-brand-blue-dark mr-2"></i>Últimas Transacciones</h3>
            <p class="text-xs text-gray-400 mb-4">Las 10 ventas más recientes, en línea y en tienda física.</p>
          </div>
          <table class="w-full text-left">
            <thead class="bg-brand-cream text-xs uppercase text-gray-600">
              <tr>
                <th class="px-4 py-3">Folio</th>
                <th class="px-4 py-3">Origen</th>
                <th class="px-4 py-3">Vendedor</th>
                <th class="px-4 py-3">Cliente</th>
                <th class="px-4 py-3">Total</th>
                <th class="px-4 py-3">Estatus</th>
                <th class="px-4 py-3">Fecha</th>
              </tr>
            </thead>
            <tbody>
              ${
                stats.recent_orders.length === 0
                  ? `<tr><td colspan="7" class="px-4 py-8 text-center text-gray-400">Aún no hay transacciones.</td></tr>`
                  : stats.recent_orders
                      .map(
                        (o) => `
                <tr class="border-t border-gray-100">
                  <td class="px-4 py-3 font-semibold text-sm">${escapeHtml(o.order_number)}</td>
                  <td class="px-4 py-3 text-xs">
                    ${
                      o.channel === "online"
                        ? `<span class="text-brand-blue-dark font-semibold"><i class="fa-solid fa-globe mr-1"></i>Online</span>`
                        : `<span class="text-orange-700 font-semibold"><i class="fa-solid fa-store mr-1"></i>Tienda</span>`
                    }
                  </td>
                  <td class="px-4 py-3 text-xs font-semibold text-gray-700">${escapeHtml(o.sold_by_name || (o.channel === "online" ? "Web" : "—"))}</td>
                  <td class="px-4 py-3 text-sm">${escapeHtml(o.customer_name)}</td>
                  <td class="px-4 py-3 font-bold text-sm">${money(o.total)}</td>
                  <td class="px-4 py-3 text-xs">${escapeHtml(o.status)}</td>
                  <td class="px-4 py-3 text-xs text-gray-500">${timeAgo(o.created_at)}</td>
                </tr>`
                      )
                      .join("")
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function bind(el, rerender) {
    el.querySelector("#dash-enable-push")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        await enablePosPushNotifications();
        pushState = await getCurrentPushState();
        showToast("Alertas de ventas activadas en este dispositivo");
        rerender();
      } catch (err) {
        showToast(err.message, "error");
        btn.disabled = false;
      }
    });

    el.querySelectorAll("[data-toggle-staff-perf]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.toggleStaffPerf;
        expandedStaffKey = expandedStaffKey === key ? null : key;
        rerender();
      });
    });

    el.querySelectorAll("[data-mark-paid]").forEach((btn) => {
      btn.addEventListener("click", () => updateOrder(btn.dataset.markPaid, "Pago confirmado", btn, rerender));
    });
    el.querySelectorAll("[data-cancel-pending]").forEach((btn) => {
      btn.addEventListener("click", () => updateOrder(btn.dataset.cancelPending, "Cancelado / Reembolsado", btn, rerender));
    });
    el.querySelectorAll("[data-period]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (period === btn.dataset.period) return;
        period = btn.dataset.period;
        fetchStats(rerender);
      });
    });
  }

  async function updateOrder(orderId, status, btn, rerender) {
    const row = btn.closest("[data-pending-row]");
    row.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try {
      await posAccessApi.updateOrderStatus(orderId, status);
      stats.pending_validation_orders = stats.pending_validation_orders.filter((o) => o.id !== orderId);
      rerender();
    } catch (err) {
      if (err.status === 401 && onUnauthorized) {
        onUnauthorized();
        return;
      }
      showToast(err.message, "error");
      row.querySelectorAll("button").forEach((b) => (b.disabled = false));
    }
  }

  async function fetchStats(rerender) {
    isLoading = true;
    rerender();
    try {
      stats = await posAccessApi.stats(period);
    } catch (err) {
      if (err.status === 401 && onUnauthorized) {
        onUnauthorized();
        return;
      }
      error = err.message;
    }
    isLoading = false;
    rerender();
  }

  return {
    async mount(el) {
      const rerender = () => {
        el.innerHTML = html();
        bind(el, rerender);
      };
      getCurrentPushState().then((ps) => {
        pushState = ps;
        if (stats) rerender();
      });
      fetchStats(rerender);
    },
  };
}
