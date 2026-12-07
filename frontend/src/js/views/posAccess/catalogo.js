import { posAccessApi } from "../../api.js";
import { showConfirmModal } from "../../components/confirmModal.js";
import { getCategories } from "../../catalogCache.js";
import { renderVariantsSection, renderNewVariantsBuilder } from "../../components/productVariants.js";
import { money, marginHtml, openFormModal, getNextSku, showToast } from "./shared.js";
import { escapeHtml } from "../../html.js";

function isTypingTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

// --- Sección "Catálogo": CRUD simplificado de productos (no paquetes), con búsqueda,
// duplicado rápido, subida de fotos en lote y atajos de teclado. ---
export function createCatalogoSection(onUnauthorized) {
  let keydownHandler = null;

  return {
    unmount() {
      if (keydownHandler) {
        document.removeEventListener("keydown", keydownHandler);
        keydownHandler = null;
      }
    },

    async mount(container) {
      container.innerHTML = `<div class="text-center py-12 text-gray-400">Cargando catálogo...</div>`;

      let categories, subcategories, print_types, products, allProducts;
      try {
        [{ categories, subcategories, print_types }, { products: allProducts }] = await Promise.all([
          getCategories(),
          posAccessApi.listProducts(),
        ]);
        products = allProducts.filter((p) => !p.is_bundle);
      } catch (err) {
        if (err.status === 401 && onUnauthorized) {
          onUnauthorized();
          return;
        }
        container.innerHTML = `<p class="text-red-500 text-center py-12">${escapeHtml(err.message)}</p>`;
        return;
      }

      let searchTerm = "";
      let filterCategory = "Todas";
      let filterSubcategory = "Todas";
      let filterPrintType = "Todos";
      let viewMode = "list";
      let activeModal = null;

      function normalize(str) {
        return String(str || "")
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase();
      }

      function filteredProducts() {
        const terms = normalize(searchTerm).trim().split(/\s+/).filter(Boolean);
        return products.filter((p) => {
          if (filterCategory !== "Todas" && p.category !== filterCategory) return false;
          if (filterSubcategory !== "Todas" && (p.subcategory || "Ninguna") !== filterSubcategory) return false;
          if (filterPrintType !== "Todos" && p.print_type !== filterPrintType) return false;
          if (terms.length > 0) {
            const haystack = normalize(
              [
                p.name,
                p.category,
                p.subcategory,
                p.print_type,
                ...(p.variants || []).flatMap((v) => [v.color, v.sku]),
              ].join(" ")
            );
            if (!terms.every((t) => haystack.includes(t))) return false;
          }
          return true;
        });
      }

      function renderTableAndGrid() {
        const visible = filteredProducts();
        const isAdmin = window.posRole !== "employee";
        const countEl = container.querySelector("#catalog-count");
        if (countEl) countEl.textContent = `${visible.length} de ${products.length} productos`;

        const host = container.querySelector("#catalog-items-host");
        if (!host) return;

        host.innerHTML =
          viewMode === "list"
            ? `
          <div class="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-x-auto mb-8">
            <table class="w-full text-left">
              <thead class="bg-gray-50 text-xs uppercase text-gray-600">
                <tr>
                  <th class="px-4 py-3">Nombre</th>
                  <th class="px-4 py-3">Categoría</th>
                  <th class="px-4 py-3">Estampado</th>
                  ${isAdmin ? '<th class="px-4 py-3">Costo</th>' : ""}
                  <th class="px-4 py-3">Precio</th>
                  ${isAdmin ? '<th class="px-4 py-3">Margen</th>' : ""}
                  <th class="px-4 py-3">Stock</th>
                  ${isAdmin ? '<th class="px-4 py-3 text-right">Acciones</th>' : ""}
                </tr>
              </thead>
              <tbody>
                ${
                  visible.length === 0
                    ? `<tr><td colspan="${isAdmin ? 8 : 5}" class="px-4 py-10 text-center text-gray-400">No hay productos que coincidan.</td></tr>`
                    : visible
                        .map((p) => {
                          const stock = p.variants.reduce((sum, v) => sum + v.stock, 0);
                          const thumb = p.variants[0]?.image_url;
                          return `
                    <tr class="border-t border-gray-100 hover:bg-gray-50/50 transition-colors">
                      <td class="px-4 py-3">
                        <div class="flex items-center gap-3">
                          ${
                            thumb
                              ? `<img src="${escapeHtml(thumb)}" class="w-10 h-10 rounded-lg object-cover border border-gray-100 flex-shrink-0" />`
                              : `<div class="w-10 h-10 rounded-lg bg-gray-100 flex items-center justify-center text-gray-300 flex-shrink-0"><i class="fa-regular fa-image"></i></div>`
                          }
                          <div class="min-w-0">
                            <p class="font-semibold text-gray-900 truncate">${escapeHtml(p.name)}${p.is_on_sale ? ' <span class="bg-red-500 text-white text-[9px] font-bold px-1.5 py-0.5 rounded ml-1">OFERTA</span>' : ""}</p>
                            <p class="text-[11px] text-gray-400">${p.variants.length} variante${p.variants.length === 1 ? "" : "s"}${p.subcategory ? ` · ${escapeHtml(p.subcategory)}` : ""}</p>
                          </div>
                        </div>
                      </td>
                      <td class="px-4 py-3 text-sm">${escapeHtml(p.category)}</td>
                      <td class="px-4 py-3 text-sm">${escapeHtml(p.print_type || "—")}</td>
                      ${isAdmin ? `<td class="px-4 py-3 text-sm text-gray-500">${p.cost_price != null ? money(p.cost_price) : "—"}</td>` : ""}
                      <td class="px-4 py-3 text-sm">${p.is_on_sale ? `<span class="line-through text-gray-400 text-xs">${money(p.price_normal)}</span> <span class="text-red-500 font-bold">${money(p.sale_price)}</span>` : money(p.price_normal)}</td>
                      ${isAdmin ? `<td class="px-4 py-3 text-sm">${marginHtml(p)}</td>` : ""}
                      <td class="px-4 py-3 text-sm">${stock === 0 ? '<span class="text-red-500 font-bold text-xs">AGOTADO</span>' : stock}</td>
                      ${
                        isAdmin
                          ? `
                      <td class="px-4 py-3 text-right whitespace-nowrap">
                        <button data-edit="${escapeHtml(p.id)}" class="text-brand-mexican font-semibold hover:underline mr-2.5 text-sm">Editar</button>
                        <button data-duplicate="${escapeHtml(p.id)}" class="text-gray-500 hover:text-gray-900 mr-2.5 text-sm" title="Duplicar producto (copia precios, categoría y medidas)"><i class="fa-regular fa-copy"></i></button>
                        <button data-delete="${escapeHtml(p.id)}" class="text-red-400 hover:text-red-600" title="Eliminar"><i class="fa-solid fa-trash-can"></i></button>
                      </td>`
                          : ""
                      }
                    </tr>`;
                        })
                        .join("")
                }
              </tbody>
            </table>
          </div>
          `
            : `
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-4 mb-8">
            ${
              visible.length === 0
                ? `<p class="col-span-full text-center text-gray-400 py-10">No hay productos que coincidan.</p>`
                : visible
                    .map((p) => {
                      const stock = p.variants.reduce((sum, v) => sum + v.stock, 0);
                      const imageUrl = p.variants[0]?.image_url || "";
                      return `
                <div class="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden flex flex-col group relative hover:shadow-md transition-shadow">
                  <div class="aspect-square bg-gray-50 relative">
                    ${imageUrl ? `<img src="${escapeHtml(imageUrl)}" class="w-full h-full object-contain mix-blend-multiply group-hover:scale-105 transition-transform" />` : '<div class="flex items-center justify-center h-full text-gray-300"><i class="fa-solid fa-image text-3xl"></i></div>'}
                    ${p.is_on_sale ? '<span class="absolute top-2 left-2 bg-gradient-to-r from-red-500 to-rose-600 text-white text-[9px] font-bold px-2 py-0.5 rounded shadow-sm">OFERTA</span>' : ""}
                    ${stock === 0 ? '<span class="absolute inset-0 bg-white/70 backdrop-blur-[2px] flex items-center justify-center font-black text-gray-800 tracking-widest text-xs uppercase">Agotado</span>' : ""}
                    ${
                      isAdmin
                        ? `
                    <div class="absolute top-2 right-2 flex flex-col gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button data-edit="${escapeHtml(p.id)}" title="Editar" class="w-8 h-8 rounded-full bg-white/90 backdrop-blur shadow flex items-center justify-center text-brand-mexican hover:bg-white"><i class="fa-solid fa-pen text-xs"></i></button>
                      <button data-duplicate="${escapeHtml(p.id)}" title="Duplicar" class="w-8 h-8 rounded-full bg-white/90 backdrop-blur shadow flex items-center justify-center text-gray-700 hover:bg-white"><i class="fa-regular fa-copy text-xs"></i></button>
                      <button data-delete="${escapeHtml(p.id)}" title="Eliminar" class="w-8 h-8 rounded-full bg-white/90 backdrop-blur shadow flex items-center justify-center text-red-500 hover:bg-white hover:text-red-600"><i class="fa-solid fa-trash-can text-xs"></i></button>
                    </div>`
                        : ""
                    }
                  </div>
                  <div class="p-3 flex flex-col flex-1">
                    <p class="text-[9px] font-bold text-gray-400 uppercase tracking-widest mb-1 truncate">${escapeHtml(p.category)}</p>
                    <h4 class="font-bold text-gray-900 text-xs leading-tight mb-2 flex-1">${escapeHtml(p.name)}</h4>
                    <div class="flex justify-between items-end mt-auto pt-2 border-t border-gray-50">
                      <div>
                        ${p.is_on_sale ? `<p class="text-[9px] text-gray-400 line-through">${money(p.price_normal)}</p><p class="text-red-500 font-bold text-sm">${money(p.sale_price)}</p>` : `<p class="font-bold text-gray-900 text-sm">${money(p.price_normal)}</p>`}
                      </div>
                      <div class="text-right">
                        <p class="text-[10px] ${stock === 0 ? "text-red-500 font-bold" : "text-gray-500 font-medium"}">${stock === 0 ? "AGOTADO" : `${stock} pzas`}</p>
                        ${isAdmin && p.cost_price != null ? `<p class="text-[9px] text-gray-400 font-bold mt-0.5" title="Costo">C: ${money(p.cost_price)}</p>` : ""}
                      </div>
                    </div>
                  </div>
                </div>`;
                    })
                    .join("")
            }
          </div>`;

        host.querySelectorAll("[data-edit]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const product = products.find((p) => p.id === btn.dataset.edit);
            if (product) openProductModal(product);
          });
        });

        host.querySelectorAll("[data-duplicate]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const source = products.find((p) => p.id === btn.dataset.duplicate);
            if (source) openProductModal(null, source);
          });
        });

        host.querySelectorAll("[data-delete]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const product = products.find((p) => p.id === btn.dataset.delete);
            showConfirmModal({
              title: `¿Eliminar "${product?.name}"?`,
              message: "Esta acción no se puede deshacer. Si el producto tiene pedidos asociados, no se podrá eliminar.",
              confirmLabel: "Eliminar",
              onConfirm: async () => {
                try {
                  await posAccessApi.deleteProduct(btn.dataset.delete);
                  const idx = products.findIndex((p) => p.id === btn.dataset.delete);
                  if (idx > -1) products.splice(idx, 1);
                  const allIdx = allProducts.findIndex((p) => p.id === btn.dataset.delete);
                  if (allIdx > -1) allProducts.splice(allIdx, 1);
                  renderTableAndGrid();
                  showToast("Producto eliminado", "info");
                } catch (err) {
                  if (err.status === 401 && onUnauthorized) {
                    onUnauthorized();
                    return;
                  }
                  showToast(err.message, "error");
                }
              },
            });
          });
        });
      }

      function render() {
        const isAdmin = window.posRole !== "employee";

        container.innerHTML = `
          <div class="flex flex-wrap justify-between items-center gap-3 mb-4">
            <div class="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
              <div class="relative flex-1 min-w-[200px] max-w-xs">
                <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs"></i>
                <input id="catalog-search" type="search" value="${escapeHtml(searchTerm)}" placeholder="Buscar nombre, color o SKU... (F2)"
                  class="w-full pl-8 pr-3 py-2 bg-white border border-gray-300 rounded-lg text-sm outline-none focus:border-brand-mexican" />
              </div>
              <select id="filter-category" class="bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm">
                <option value="Todas">Todas las categorías</option>
                ${categories.map((c) => `<option value="${escapeHtml(c.name)}" ${filterCategory === c.name ? "selected" : ""}>${escapeHtml(c.name)}</option>`).join("")}
              </select>
              <select id="filter-subcategory" class="bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm">
                <option value="Todas">Todas las subcategorías</option>
                <option value="Ninguna">(Ninguna)</option>
                ${subcategories.map((s) => `<option value="${escapeHtml(s)}" ${filterSubcategory === s ? "selected" : ""}>${escapeHtml(s)}</option>`).join("")}
              </select>
              <select id="filter-print-type" class="bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm">
                <option value="Todos">Todos los estampados</option>
                ${print_types.map((p) => `<option value="${escapeHtml(p)}" ${filterPrintType === p ? "selected" : ""}>${escapeHtml(p)}</option>`).join("")}
              </select>
            </div>
            <div class="flex items-center gap-3">
              <div class="bg-gray-100 p-1 rounded-lg flex items-center gap-1">
                <button id="view-list-btn" title="Vista lista" class="${viewMode === "list" ? "bg-white shadow-sm text-brand-mexican" : "text-gray-500 hover:text-gray-700"} px-3 py-1.5 rounded-md text-sm transition-all"><i class="fa-solid fa-list"></i></button>
                <button id="view-grid-btn" title="Vista cuadrícula" class="${viewMode === "grid" ? "bg-white shadow-sm text-brand-mexican" : "text-gray-500 hover:text-gray-700"} px-3 py-1.5 rounded-md text-sm transition-all"><i class="fa-solid fa-border-all"></i></button>
              </div>
              ${
                isAdmin
                  ? `
              <button id="new-product-btn" class="bg-brand-mexican text-white px-5 py-2 rounded-full font-semibold hover:opacity-90 flex items-center gap-2 shadow-sm">
                <i class="fa-solid fa-plus"></i><span>Nuevo Producto</span>
                <kbd class="hidden sm:inline text-[10px] bg-white/20 px-1.5 py-0.5 rounded font-mono">Alt+N</kbd>
              </button>`
                  : ""
              }
            </div>
          </div>
          <p id="catalog-count" class="text-gray-500 mb-4 text-sm font-medium"></p>
          <div id="catalog-items-host"></div>
        `;

        container.querySelector("#catalog-search").addEventListener("input", (e) => {
          searchTerm = e.target.value;
          renderTableAndGrid();
        });
        container.querySelector("#filter-category").addEventListener("change", (e) => {
          filterCategory = e.target.value;
          renderTableAndGrid();
        });
        container.querySelector("#filter-subcategory").addEventListener("change", (e) => {
          filterSubcategory = e.target.value;
          renderTableAndGrid();
        });
        container.querySelector("#filter-print-type")?.addEventListener("change", (e) => {
          filterPrintType = e.target.value;
          renderTableAndGrid();
        });
        container.querySelector("#view-list-btn").addEventListener("click", () => {
          viewMode = "list";
          render();
        });
        container.querySelector("#view-grid-btn").addEventListener("click", () => {
          viewMode = "grid";
          render();
        });
        container.querySelector("#new-product-btn")?.addEventListener("click", () => {
          openProductModal(null);
        });

        renderTableAndGrid();
      }

      function openProductModal(product, template = null) {
        const modal = openFormModal();
        activeModal = modal;
        const origClose = modal.close;
        modal.close = () => {
          if (activeModal === modal) activeModal = null;
          origClose();
        };
        renderProductForm(modal.body, product, modal, template);
      }

      function renderProductForm(el, product, modal, template = null) {
        const isNew = !product;
        const src = product || template;
        const newVariants = []; // { tempId, color, sku, stock, image_urls } — solo para isNew
        const hasTechDetails = Boolean(src?.description || src?.material || src?.medidas || src?.caracteristicas);
        const hasAdvancedOptions = Boolean(
          src?.is_on_sale ||
            src?.is_bundle_exclusive ||
            src?.subcategory ||
            (src && (src.medio_min_qty !== 3 || src.wholesale_min_qty !== 6 || src.super_wholesale_min_qty !== 50))
        );

        el.innerHTML = `
          <div class="p-5 sm:p-6">
            <div class="flex justify-between items-center mb-5 pb-3 border-b border-gray-100">
              <div>
                <h3 class="text-xl sm:text-2xl font-bold text-gray-900">
                  ${isNew ? (template ? "Duplicar Producto" : "Nuevo Producto") : escapeHtml(product.name)}
                </h3>
                <p class="text-xs text-gray-500 mt-0.5">
                  ${isNew ? "Completa lo básico, sube tus fotos y guarda con Ctrl+S." : "Edita producto o variantes; todo se guarda junto con un solo clic (Ctrl+S)."}
                </p>
              </div>
              <button type="button" id="close-detail" class="text-gray-400 hover:text-gray-600 p-1"><i class="fa-solid fa-xmark text-2xl"></i></button>
            </div>

            <form id="product-form" class="space-y-5">
              <!-- BLOQUE 1: Lo esencial y precios -->
              <div class="bg-gray-50/70 border border-gray-100 rounded-2xl p-4 space-y-4">
                <h4 class="text-xs font-extrabold uppercase tracking-widest text-brand-mexican">1. Datos básicos y precios</h4>
                <div class="grid grid-cols-1 sm:grid-cols-6 gap-3">
                  <div class="sm:col-span-6">
                    <label class="block text-xs font-bold text-gray-700 mb-1">Nombre del producto</label>
                    <input name="name" required value="${escapeHtml(isNew && template ? `${template.name} (Copia)` : src?.name || "")}" placeholder="Ej. Bolsa Tote Artesanal" class="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm" />
                  </div>
                  <div class="sm:col-span-3">
                    <label class="block text-xs font-bold text-gray-700 mb-1">Categoría</label>
                    <select name="category_id" required class="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm">
                      ${categories.map((c) => `<option value="${escapeHtml(c.id)}" ${src?.category_id === c.id ? "selected" : ""}>${escapeHtml(c.name)}</option>`).join("")}
                    </select>
                  </div>
                  <div class="sm:col-span-3">
                    <label class="block text-xs font-bold text-gray-700 mb-1">Tipo de Estampado</label>
                    <select name="print_type" required class="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm">
                      ${print_types.map((p) => `<option value="${escapeHtml(p)}" ${src?.print_type === p ? "selected" : ""}>${escapeHtml(p)}</option>`).join("")}
                    </select>
                  </div>

                  <div class="sm:col-span-3">
                    <label class="block text-xs font-bold text-gray-700 mb-1">Precio Normal (\$ MXN)</label>
                    <input type="number" step="0.01" min="0.01" name="price_normal" required value="${src?.price_normal ?? ""}" placeholder="Ej. 180" class="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm font-bold" />
                  </div>
                  ${
                    window.posRole !== "employee"
                      ? `
                  <div class="sm:col-span-3">
                    <label class="block text-xs font-bold text-gray-700 mb-1">Costo de compra (\$ MXN) <span class="font-normal text-gray-400">(opcional)</span></label>
                    <input type="number" step="0.01" min="0" name="cost_price" value="${src?.cost_price ?? ""}" placeholder="Ej. 90" class="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm" />
                    <p id="margin-preview" class="text-[11px] font-semibold text-emerald-700 mt-1"></p>
                  </div>`
                      : `<input type="hidden" name="cost_price" value="${src?.cost_price ?? ""}" />`
                  }

                  <div class="sm:col-span-2">
                    <label class="block text-[11px] font-bold text-gray-600 mb-1">Precio Medio ${isNew && !template ? '<span class="font-normal text-gray-400">(auto)</span>' : ""}</label>
                    <input type="number" step="0.01" min="0.01" name="price_medio" required value="${src?.price_medio ?? ""}" class="w-full px-3 py-1.5 bg-white border border-gray-300 rounded-lg text-sm" />
                  </div>
                  <div class="sm:col-span-2">
                    <label class="block text-[11px] font-bold text-gray-600 mb-1">Precio Mayoreo ${isNew && !template ? '<span class="font-normal text-gray-400">(auto)</span>' : ""}</label>
                    <input type="number" step="0.01" min="0.01" name="price_wholesale" required value="${src?.price_wholesale ?? ""}" class="w-full px-3 py-1.5 bg-white border border-gray-300 rounded-lg text-sm" />
                  </div>
                  <div class="sm:col-span-2">
                    <label class="block text-[11px] font-bold text-gray-600 mb-1">Súper Mayoreo ${isNew && !template ? '<span class="font-normal text-gray-400">(auto)</span>' : ""}</label>
                    <input type="number" step="0.01" min="0.01" name="price_super_wholesale" required value="${src?.price_super_wholesale ?? ""}" class="w-full px-3 py-1.5 bg-white border border-gray-300 rounded-lg text-sm" />
                  </div>
                </div>

                <!-- Opciones avanzadas colapsables (mínimos, subcategoría, oferta, exclusivo) -->
                <details ${hasAdvancedOptions ? "open" : ""} class="border-t border-gray-200/80 pt-3">
                  <summary class="text-xs font-bold text-gray-600 cursor-pointer hover:text-brand-mexican select-none">
                    Mínimos de piezas (3 / 6 / 50), subcategoría, oferta y opciones
                  </summary>
                  <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3">
                    <div>
                      <label class="block text-[11px] font-bold text-gray-600 mb-1">Mín. Medio</label>
                      <input type="number" min="1" name="medio_min_qty" required value="${src?.medio_min_qty ?? 3}" class="w-full px-3 py-1.5 bg-white border border-gray-300 rounded-lg text-sm" />
                    </div>
                    <div>
                      <label class="block text-[11px] font-bold text-gray-600 mb-1">Mín. Mayoreo</label>
                      <input type="number" min="1" name="wholesale_min_qty" required value="${src?.wholesale_min_qty ?? 6}" class="w-full px-3 py-1.5 bg-white border border-gray-300 rounded-lg text-sm" />
                    </div>
                    <div>
                      <label class="block text-[11px] font-bold text-gray-600 mb-1">Mín. Súper Mayoreo</label>
                      <input type="number" min="1" name="super_wholesale_min_qty" required value="${src?.super_wholesale_min_qty ?? 50}" class="w-full px-3 py-1.5 bg-white border border-gray-300 rounded-lg text-sm" />
                    </div>
                    <div class="sm:col-span-3">
                      <label class="block text-[11px] font-bold text-gray-600 mb-1">Subcategoría <span class="font-normal text-gray-400">(opcional)</span></label>
                      <select name="subcategory" class="w-full px-3 py-1.5 bg-white border border-gray-300 rounded-lg text-sm">
                        <option value="">(Ninguna)</option>
                        ${subcategories.map((s) => `<option value="${escapeHtml(s)}" ${src?.subcategory === s ? "selected" : ""}>${escapeHtml(s)}</option>`).join("")}
                      </select>
                    </div>
                    <div class="sm:col-span-3 flex flex-wrap gap-6 pt-1">
                      <div>
                        <label class="flex items-center gap-2 text-xs font-bold text-gray-700 cursor-pointer">
                          <input type="checkbox" id="is-on-sale-checkbox" ${src?.is_on_sale ? "checked" : ""} class="w-4 h-4 accent-brand-mexican" />
                          Producto en oferta
                        </label>
                        <div id="sale-price-field" class="${src?.is_on_sale ? "" : "hidden"} mt-2">
                          <input type="number" step="0.01" min="0.01" name="sale_price" value="${src?.sale_price ?? ""}" placeholder="Precio oferta" class="w-40 px-3 py-1.5 bg-white border border-gray-300 rounded-lg text-sm" />
                        </div>
                      </div>
                      <div>
                        <label class="flex items-center gap-2 text-xs font-bold text-gray-700 cursor-pointer">
                          <input type="checkbox" id="is-bundle-exclusive-checkbox" ${src?.is_bundle_exclusive ? "checked" : ""} class="w-4 h-4 accent-brand-mexican" />
                          Exclusivo para paquetes
                        </label>
                      </div>
                    </div>
                  </div>
                </details>
              </div>

              <!-- BLOQUE 2: Fotos y Variantes -->
              <div class="bg-gray-50/70 border border-gray-100 rounded-2xl p-4">
                ${
                  isNew
                    ? `<h4 class="text-xs font-extrabold uppercase tracking-widest text-brand-mexican mb-3">2. Fotos y variantes iniciales</h4>
                       <div id="new-variants-builder"></div>`
                    : `<div id="variants-section"></div>`
                }
              </div>

              <!-- BLOQUE 3: Ficha técnica (Descripción, Material, Medidas, Características) -->
              <details ${hasTechDetails ? "open" : ""} class="bg-gray-50/70 border border-gray-100 rounded-2xl p-4">
                <summary class="text-xs font-extrabold uppercase tracking-widest text-brand-mexican cursor-pointer select-none">
                  3. Ficha técnica (Descripción, Material, Medidas y Características)
                </summary>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                  <div class="sm:col-span-2">
                    <label class="block text-xs font-bold text-gray-700 mb-1">Descripción</label>
                    <textarea name="description" rows="2" placeholder="Describe brevemente el producto..." class="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm">${escapeHtml(src?.description || "")}</textarea>
                  </div>
                  <div>
                    <label class="block text-xs font-bold text-gray-700 mb-1">Material</label>
                    <input name="material" value="${escapeHtml(src?.material || "")}" placeholder="Ej. Yute laminado / Vinipiel" class="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm" />
                  </div>
                  <div>
                    <label class="block text-xs font-bold text-gray-700 mb-1">Medidas</label>
                    <input name="medidas" value="${escapeHtml(src?.medidas || "")}" placeholder="Ej. 35cm alto × 30cm ancho" class="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm" />
                  </div>
                  <div class="sm:col-span-2">
                    <label class="block text-xs font-bold text-gray-700 mb-1">Características</label>
                    <textarea name="caracteristicas" rows="2" placeholder="Ej. Cierre reforzado, asas de algodón..." class="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm">${escapeHtml(src?.caracteristicas || "")}</textarea>
                  </div>
                </div>
              </details>

              <p id="form-error" class="text-red-500 text-sm hidden font-semibold"></p>

              <div class="flex items-center justify-end gap-3 pt-2 border-t border-gray-100">
                <button type="button" id="cancel-form-btn" class="px-5 py-2.5 rounded-full text-sm font-semibold text-gray-600 hover:bg-gray-100">
                  Cancelar <kbd class="hidden sm:inline ml-1 text-[10px] bg-gray-200 px-1.5 py-0.5 rounded font-mono">Esc</kbd>
                </button>
                <button type="submit" id="save-product-btn" class="bg-brand-mexican text-white px-6 py-2.5 rounded-full font-semibold hover:opacity-90 flex items-center gap-2 shadow-sm">
                  <span>${isNew ? "Crear Producto" : "Guardar Cambios"}</span>
                  <kbd class="hidden sm:inline text-[10px] bg-white/20 px-1.5 py-0.5 rounded font-mono">Ctrl+S</kbd>
                </button>
              </div>
            </form>
          </div>
        `;

        el.querySelector("#close-detail").addEventListener("click", () => modal.close());
        el.querySelector("#cancel-form-btn").addEventListener("click", () => modal.close());

        let variantsCtrl = null;
        if (isNew) {
          renderNewVariantsBuilder(el.querySelector("#new-variants-builder"), newVariants, () => getNextSku(allProducts));
        } else {
          variantsCtrl = renderVariantsSection(el.querySelector("#variants-section"), product, () => getNextSku(allProducts));
        }

        el.querySelector("#is-on-sale-checkbox").addEventListener("change", (e) => {
          el.querySelector("#sale-price-field").classList.toggle("hidden", !e.target.checked);
        });

        const form = el.querySelector("#product-form");
        const errorEl = el.querySelector("#form-error");
        const saveBtn = el.querySelector("#save-product-btn");

        function updateMarginPreview() {
          const price = parseFloat(form.querySelector('[name="price_normal"]').value);
          const cost = parseFloat(form.querySelector('[name="cost_price"]').value);
          const preview = el.querySelector("#margin-preview");
          if (!preview) return;
          if (!isNaN(price) && !isNaN(cost) && price > 0) {
            const margin = price - cost;
            preview.textContent = `Margen: ${money(margin)} (${((margin / price) * 100).toFixed(0)}%)`;
          } else {
            preview.textContent = "";
          }
        }
        form.querySelector('[name="price_normal"]').addEventListener("input", updateMarginPreview);
        form.querySelector('[name="cost_price"]')?.addEventListener("input", updateMarginPreview);
        updateMarginPreview();

        // Sugerencia automática de precios por volumen para productos NUEVOS (sin plantilla).
        if (isNew && !template) {
          const tierInputs = {
            price_medio: form.querySelector('[name="price_medio"]'),
            price_wholesale: form.querySelector('[name="price_wholesale"]'),
            price_super_wholesale: form.querySelector('[name="price_super_wholesale"]'),
          };
          const SUGGESTED_DISCOUNTS = { price_medio: 0.9, price_wholesale: 0.8, price_super_wholesale: 0.7 };
          Object.values(tierInputs).forEach((input) => {
            input.addEventListener("input", () => {
              input.dataset.touched = "1";
            });
          });
          form.querySelector('[name="price_normal"]').addEventListener("input", () => {
            const price = parseFloat(form.querySelector('[name="price_normal"]').value);
            if (isNaN(price) || price <= 0) return;
            Object.entries(tierInputs).forEach(([key, input]) => {
              if (input.dataset.touched) return;
              input.value = (price * SUGGESTED_DISCOUNTS[key]).toFixed(2);
            });
          });
        }

        form.addEventListener("submit", async (e) => {
          e.preventDefault();
          errorEl.classList.add("hidden");
          const fd = new FormData(form);

          const payload = {
            name: fd.get("name"),
            category_id: fd.get("category_id"),
            subcategory: fd.get("subcategory") || null,
            print_type: fd.get("print_type") || null,
            description: fd.get("description"),
            material: fd.get("material"),
            medidas: fd.get("medidas"),
            caracteristicas: fd.get("caracteristicas"),
            price_normal: parseFloat(fd.get("price_normal")),
            price_medio: parseFloat(fd.get("price_medio")),
            price_wholesale: parseFloat(fd.get("price_wholesale")),
            price_super_wholesale: parseFloat(fd.get("price_super_wholesale")),
            cost_price: fd.get("cost_price") ? parseFloat(fd.get("cost_price")) : null,
            medio_min_qty: parseInt(fd.get("medio_min_qty"), 10),
            wholesale_min_qty: parseInt(fd.get("wholesale_min_qty"), 10),
            super_wholesale_min_qty: parseInt(fd.get("super_wholesale_min_qty"), 10),
            is_on_sale: el.querySelector("#is-on-sale-checkbox").checked,
            sale_price: fd.get("sale_price") ? parseFloat(fd.get("sale_price")) : null,
            is_bundle_exclusive: el.querySelector("#is-bundle-exclusive-checkbox").checked,
            is_bundle: false,
          };

          if (isNew && newVariants.length) {
            const incomplete = newVariants.some((v) => !v.color.trim() || !v.sku.trim());
            if (incomplete) {
              errorEl.textContent = "Cada variante necesita al menos color y SKU (o quítala con la papelera).";
              errorEl.classList.remove("hidden");
              return;
            }
            payload.variants = newVariants.map(({ color, sku, stock, image_urls }) => ({
              color: color.trim(),
              sku: sku.trim(),
              stock: parseInt(stock, 10) || 0,
              image_urls,
            }));
          }

          saveBtn.disabled = true;
          try {
            if (isNew) {
              const { product: created } = await posAccessApi.createProduct(payload);
              products.push(created);
              allProducts.push(created);
              renderTableAndGrid();
              modal.close();
              showToast(`"${created.name}" creado correctamente`);
            } else {
              if (variantsCtrl) {
                await variantsCtrl.saveAllDirty();
              }
              const { product: updated } = await posAccessApi.updateProduct(product.id, payload);
              Object.assign(product, updated);
              renderTableAndGrid();
              modal.close();
              showToast("Cambios guardados");
            }
          } catch (err) {
            if (err.status === 401 && onUnauthorized) {
              onUnauthorized();
              return;
            }
            errorEl.textContent = err.message;
            errorEl.classList.remove("hidden");
            saveBtn.disabled = false;
          }
        });

        // Enfocar el campo Nombre al abrir modal nuevo.
        if (isNew) {
          form.querySelector('[name="name"]')?.focus();
        }
      }

      // Atajos de teclado propios de la sección Catálogo
      keydownHandler = (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && activeModal) {
          e.preventDefault();
          activeModal.body.querySelector("#product-form")?.requestSubmit();
          return;
        }
        if (activeModal) return;

        if (e.key === "F2" || (e.key === "/" && !isTypingTarget(e.target))) {
          e.preventDefault();
          const searchInput = container.querySelector("#catalog-search");
          searchInput?.focus();
          searchInput?.select();
          return;
        }
        if (e.altKey && e.key.toLowerCase() === "n" && window.posRole !== "employee") {
          e.preventDefault();
          openProductModal(null);
        }
      };
      document.addEventListener("keydown", keydownHandler);

      render();
    },
  };
}
