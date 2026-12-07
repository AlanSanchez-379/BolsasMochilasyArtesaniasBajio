import { posAccessApi } from "../api.js";
import { showConfirmModal } from "./confirmModal.js";
import { renderImageHistoryPicker, invalidateProductImageHistory } from "./imageHistoryPicker.js";
import { compressImageFile, colorNameFromFilename } from "../imageCompress.js";
import { escapeHtml } from "../html.js";
import { showToast } from "../views/posAccess/shared.js";

// Cada variante admite hasta esta cantidad de fotos; debe coincidir con
// MAX_VARIANT_IMAGES en backend/app/models/product.py.
const MAX_VARIANT_IMAGES = 3;

function computeNextSku(existingSkus, fallbackCb) {
  let maxSku = 0;
  const fallback = fallbackCb ? fallbackCb() : "";
  const fbMatch = String(fallback || "").match(/(\d+)$/);
  if (fbMatch) maxSku = Math.max(maxSku, parseInt(fbMatch[1], 10) - 1);

  for (const sku of existingSkus) {
    const match = String(sku || "").match(/(\d+)$/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (num > maxSku) maxSku = num;
    }
  }
  return maxSku > 0 ? String(maxSku + 1) : fallback || String(Date.now()).slice(-6);
}

function photoSlotsHtml(images, { fileAttr, historyAttr, removeAttr }) {
  const remaining = MAX_VARIANT_IMAGES - images.length;
  const thumbs = images
    .map(
      (url, i) => `
    <div class="relative w-14 h-14 flex-shrink-0">
      <img src="${escapeHtml(url)}" class="w-14 h-14 rounded-lg object-cover border border-gray-200" />
      <button type="button" data-${removeAttr}${i}" title="Quitar foto"
        class="absolute -top-1.5 -right-1.5 w-5 h-5 bg-red-500 text-white rounded-full text-xs leading-none flex items-center justify-center hover:bg-red-600 shadow">
        <i class="fa-solid fa-xmark"></i>
      </button>
    </div>`
    )
    .join("");

  const uploader =
    remaining > 0
      ? `
    <div class="flex items-center gap-2 flex-wrap">
      <label class="inline-flex items-center gap-1.5 text-xs font-semibold bg-gray-900 hover:bg-brand-mexican text-white px-3 py-2 rounded-lg cursor-pointer transition-colors">
        <i class="fa-solid fa-camera"></i>
        <span>Subir foto${remaining > 1 ? "s" : ""}</span>
        <input type="file" data-${fileAttr} accept="image/png,image/jpeg,image/webp" ${remaining > 1 ? "multiple" : ""} class="hidden" />
      </label>
      <button type="button" data-${historyAttr} class="text-xs text-brand-blue-dark hover:underline font-medium">
        o reutilizar anterior
      </button>
    </div>`
      : `<span class="text-xs text-gray-400">Máximo ${MAX_VARIANT_IMAGES} fotos</span>`;

  return `<div class="flex items-center gap-2 flex-wrap">${thumbs}${uploader}</div>`;
}

function bulkUploaderHtml(prefix) {
  return `
    <div class="bg-brand-pink-light/20 border border-dashed border-brand-pink/50 rounded-xl p-3.5 mb-4 flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0 flex-1">
        <p class="text-xs font-bold text-gray-900"><i class="fa-solid fa-images text-brand-mexican mr-1.5"></i>Subida rápida en lote (1 foto = 1 color/variante)</p>
        <p class="text-[11px] text-gray-600">Elige varias fotos a la vez: se comprimen solas y se crean las variantes con SKU automático.</p>
      </div>
      <div class="flex items-center gap-2 flex-wrap">
        <label class="flex items-center gap-1.5 text-xs text-gray-700 font-semibold bg-white px-2.5 py-1.5 rounded-lg border border-gray-200">
          <span>Stock c/u:</span>
          <input type="number" min="0" value="10" id="${prefix}-bulk-stock" class="w-14 text-center font-bold outline-none" />
        </label>
        <label id="${prefix}-bulk-label" class="inline-flex items-center gap-1.5 bg-brand-mexican hover:opacity-90 text-white text-xs font-bold px-3.5 py-2 rounded-lg cursor-pointer shadow-sm transition-opacity">
          <i class="fa-solid fa-cloud-arrow-up"></i>
          <span>Subir fotos en lote</span>
          <input type="file" id="${prefix}-bulk-input" accept="image/png,image/jpeg,image/webp" multiple class="hidden" />
        </label>
      </div>
      <p id="${prefix}-bulk-status" class="w-full text-xs text-brand-mexican font-semibold hidden"></p>
    </div>
  `;
}

// Editor de variantes de un producto (o paquete) ya guardado:
// - Subida automática al seleccionar 1-3 fotos (con compresión en navegador).
// - Subida en lote: N fotos crean N variantes con SKU consecutivo.
// - Rastrea cambios sin guardar y expone `saveAllDirty()` para que el botón principal
//   "Guardar Cambios" del producto también guarde todas las variantes modificadas.
export function renderVariantsSection(el, product, getNextSkuCb) {
  const dirtyIds = new Set();

  el.innerHTML = `
    <div class="flex items-center justify-between gap-2 mb-3">
      <h4 class="text-lg font-bold text-gray-900">Fotos y Variantes (${product.variants.length})</h4>
      <button type="button" id="add-variant-btn" class="text-xs bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold px-3 py-1.5 rounded-lg transition-colors">
        <i class="fa-solid fa-plus mr-1"></i>Agregar color vacío
      </button>
    </div>
    ${bulkUploaderHtml("edit")}
    <div id="variants-list" class="space-y-3"></div>
  `;
  const listEl = el.querySelector("#variants-list");
  const titleEl = el.querySelector("h4");

  function readRowPayload(row) {
    return {
      color: row.querySelector('[data-field="color"]').value.trim(),
      sku: row.querySelector('[data-field="sku"]').value.trim(),
      stock: parseInt(row.querySelector('[data-field="stock"]').value, 10) || 0,
    };
  }

  async function saveSingleRow(variantId, { silent = false } = {}) {
    const row = listEl.querySelector(`[data-variant-row="${variantId}"]`);
    if (!row) return;
    const payload = readRowPayload(row);
    const { product: updated } = await posAccessApi.updateVariant(variantId, payload);
    Object.assign(product, updated);
    dirtyIds.delete(variantId);
    if (!silent) {
      renderList();
      showToast("Variante guardada");
    }
  }

  async function saveAllDirty() {
    if (dirtyIds.size === 0) return;
    const ids = [...dirtyIds];
    for (const id of ids) {
      await saveSingleRow(id, { silent: true });
    }
    renderList();
  }

  function renderList() {
    titleEl.textContent = `Fotos y Variantes (${product.variants.length})`;
    listEl.innerHTML = product.variants
      .map((v) => {
        const isDirty = dirtyIds.has(v.id);
        return `
      <div class="border ${isDirty ? "border-amber-400 bg-amber-50/30" : "border-gray-200 bg-white"} rounded-xl p-3 transition-colors" data-variant-row="${escapeHtml(v.id)}">
        <div class="grid grid-cols-12 gap-2 items-center mb-2">
          <div class="col-span-2 sm:col-span-1 flex items-center justify-center">
            ${
              v.image_url
                ? `<img src="${escapeHtml(v.image_url)}" class="w-10 h-10 rounded-lg object-cover border border-gray-200" />`
                : `<div class="w-10 h-10 rounded-lg bg-gray-100 flex items-center justify-center text-gray-300"><i class="fa-regular fa-image"></i></div>`
            }
          </div>
          <input class="col-span-4 sm:col-span-4 px-2.5 py-1.5 border border-gray-300 rounded-lg text-sm" data-field="color" value="${escapeHtml(v.color)}" placeholder="Color / Diseño" />
          <input class="col-span-3 sm:col-span-3 px-2.5 py-1.5 border border-gray-300 rounded-lg text-sm font-mono" data-field="sku" value="${escapeHtml(v.sku)}" placeholder="SKU" />
          <input type="number" min="0" class="col-span-2 sm:col-span-2 px-2 py-1.5 border border-gray-300 rounded-lg text-sm ${v.stock === 0 ? "border-red-300 text-red-600 font-bold" : ""}" data-field="stock" value="${v.stock}" placeholder="Stock" title="Stock disponible" />
          <div class="col-span-1 sm:col-span-2 flex items-center justify-end gap-1.5">
            <button type="button" data-save-variant="${escapeHtml(v.id)}" class="w-8 h-8 rounded-lg ${isDirty ? "bg-emerald-600 text-white" : "bg-gray-100 text-emerald-600 hover:bg-emerald-50"} flex items-center justify-center transition-colors" title="Guardar esta variante"><i class="fa-solid fa-check text-xs"></i></button>
            <button type="button" data-delete-variant="${escapeHtml(v.id)}" class="w-8 h-8 rounded-lg bg-gray-100 text-red-400 hover:bg-red-50 hover:text-red-600 flex items-center justify-center transition-colors" title="Eliminar variante"><i class="fa-solid fa-trash-can text-xs"></i></button>
          </div>
        </div>
        <div class="pl-0 sm:pl-12">
          ${photoSlotsHtml(v.image_urls || [], {
            fileAttr: `image-file="${escapeHtml(v.id)}"`,
            historyAttr: `toggle-history="${escapeHtml(v.id)}"`,
            removeAttr: `remove-image="${escapeHtml(v.id)}:`,
          })}
        </div>
        <div data-history-picker="${escapeHtml(v.id)}" class="hidden flex flex-wrap gap-2 mt-2 pl-0 sm:pl-12"></div>
      </div>`;
      })
      .join("");

    listEl.querySelectorAll("[data-field]").forEach((input) => {
      input.addEventListener("input", () => {
        const row = input.closest("[data-variant-row]");
        const id = row.dataset.variantRow;
        dirtyIds.add(id);
        row.classList.add("border-amber-400", "bg-amber-50/30");
        const saveBtn = row.querySelector(`[data-save-variant="${id}"]`);
        if (saveBtn) {
          saveBtn.className = "w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center transition-colors";
        }
      });
    });

    listEl.querySelectorAll("[data-save-variant]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await saveSingleRow(btn.dataset.saveVariant);
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });

    listEl.querySelectorAll("[data-image-file]").forEach((fileInput) => {
      fileInput.addEventListener("change", async () => {
        const variantId = fileInput.dataset.imageFile;
        const files = Array.from(fileInput.files || []);
        if (!files.length) return;
        const v = product.variants.find((pv) => pv.id === variantId);
        const remaining = MAX_VARIANT_IMAGES - (v?.image_urls?.length || 0);
        const toUpload = files.slice(0, remaining);
        const label = fileInput.closest("label");
        const labelSpan = label?.querySelector("span");
        if (labelSpan) labelSpan.textContent = "Subiendo...";

        try {
          for (const rawFile of toUpload) {
            const compressed = await compressImageFile(rawFile);
            const { product: updated } = await posAccessApi.uploadVariantImage(variantId, compressed);
            Object.assign(product, updated);
          }
          invalidateProductImageHistory();
          renderList();
          showToast(toUpload.length > 1 ? `${toUpload.length} fotos subidas` : "Foto subida");
        } catch (err) {
          showToast(err.message, "error");
          renderList();
        }
      });
    });

    listEl.querySelectorAll("[data-remove-image]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const [variantId, indexStr] = btn.dataset.removeImage.split(":");
        const v = product.variants.find((pv) => pv.id === variantId);
        const nextUrls = (v.image_urls || []).filter((_, i) => i !== parseInt(indexStr, 10));
        try {
          const { product: updated } = await posAccessApi.updateVariant(variantId, { image_urls: nextUrls });
          Object.assign(product, updated);
          renderList();
          showToast("Foto eliminada", "info");
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });

    listEl.querySelectorAll("[data-toggle-history]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const variantId = btn.dataset.toggleHistory;
        const picker = listEl.querySelector(`[data-history-picker="${variantId}"]`);
        const wasHidden = picker.classList.contains("hidden");
        picker.classList.toggle("hidden");
        if (wasHidden) {
          const v = product.variants.find((pv) => pv.id === variantId);
          renderImageHistoryPicker(picker, {
            currentUrl: v.image_url,
            onSelect: async (url) => {
              const current = v.image_urls || [];
              if (current.length >= MAX_VARIANT_IMAGES) {
                showToast(`Máximo ${MAX_VARIANT_IMAGES} fotos por variante.`, "error");
                return;
              }
              try {
                const { product: updated } = await posAccessApi.updateVariant(variantId, {
                  image_urls: [...current, url],
                });
                Object.assign(product, updated);
                renderList();
                showToast("Foto agregada");
              } catch (err) {
                showToast(err.message, "error");
              }
            },
          });
        }
      });
    });

    listEl.querySelectorAll("[data-delete-variant]").forEach((btn) => {
      btn.addEventListener("click", () => {
        showConfirmModal({
          title: "¿Eliminar esta variante?",
          message: "Esta acción no se puede deshacer.",
          onConfirm: async () => {
            try {
              const { product: updated } = await posAccessApi.deleteVariant(btn.dataset.deleteVariant);
              dirtyIds.delete(btn.dataset.deleteVariant);
              Object.assign(product, updated);
              renderList();
              showToast("Variante eliminada", "info");
            } catch (err) {
              showToast(err.message, "error");
            }
          },
        });
      });
    });
  }

  renderList();

  el.querySelector("#add-variant-btn").addEventListener("click", async () => {
    try {
      const nextSku = computeNextSku(
        product.variants.map((v) => v.sku),
        getNextSkuCb
      );
      const { product: updated } = await posAccessApi.createVariant(product.id, {
        color: `Diseño ${product.variants.length + 1}`,
        sku: nextSku,
        stock: parseInt(el.querySelector("#edit-bulk-stock")?.value, 10) || 10,
      });
      Object.assign(product, updated);
      renderList();
      showToast("Variante agregada");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  el.querySelector("#edit-bulk-input").addEventListener("change", async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;

    const defaultStock = Math.max(0, parseInt(el.querySelector("#edit-bulk-stock")?.value, 10) || 0);
    const statusEl = el.querySelector("#edit-bulk-status");
    statusEl.classList.remove("hidden");

    let createdCount = 0;
    try {
      for (let i = 0; i < files.length; i++) {
        statusEl.textContent = `Comprimiendo y subiendo foto ${i + 1} de ${files.length}...`;
        const compressed = await compressImageFile(files[i]);
        const { url } = await posAccessApi.uploadImage(compressed);
        const nextSku = computeNextSku(
          product.variants.map((v) => v.sku),
          getNextSkuCb
        );
        const colorName = colorNameFromFilename(files[i].name, `Diseño ${product.variants.length + 1}`);
        const { product: updated } = await posAccessApi.createVariant(product.id, {
          color: colorName,
          sku: nextSku,
          stock: defaultStock,
          image_urls: [url],
        });
        Object.assign(product, updated);
        createdCount++;
      }
      invalidateProductImageHistory();
      renderList();
      showToast(`${createdCount} variante${createdCount === 1 ? "" : "s"} creada${createdCount === 1 ? "" : "s"} con foto`);
    } catch (err) {
      showToast(err.message, "error");
      renderList();
    } finally {
      statusEl.classList.add("hidden");
    }
  });

  return { saveAllDirty, hasDirty: () => dirtyIds.size > 0 };
}

// Constructor de variantes iniciales para un producto (o paquete) todavía no
// guardado:
// - Subida automática en 1 clic por fila + subida en lote (N fotos -> N variantes).
// - `variants` se muta in-place para que el caller lea su contenido final al hacer submit.
export function renderNewVariantsBuilder(el, variants, getNextSkuCb) {
  if (variants.length === 0) {
    variants.push({
      tempId: `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      color: "Diseño 1",
      sku: getNextSkuCb ? getNextSkuCb() : "",
      stock: 10,
      image_urls: [],
    });
  }

  el.innerHTML = `
    ${bulkUploaderHtml("new")}
    <div id="new-variants-list" class="space-y-3 mb-3"></div>
    <button type="button" id="add-new-variant-row" class="text-xs bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold px-3 py-1.5 rounded-lg transition-colors">
      <i class="fa-solid fa-plus mr-1"></i>Agregar otro color manualmente
    </button>
  `;
  const listEl = el.querySelector("#new-variants-list");

  function renderList() {
    listEl.innerHTML = variants
      .map(
        (v) => `
      <div class="border border-gray-200 bg-white rounded-xl p-3" data-new-variant-row="${escapeHtml(v.tempId)}">
        <div class="grid grid-cols-12 gap-2 items-center mb-2">
          <input class="col-span-5 sm:col-span-4 px-2.5 py-1.5 border border-gray-300 rounded-lg text-sm" data-new-field="color" value="${escapeHtml(v.color)}" placeholder="Color / Diseño" />
          <input class="col-span-4 sm:col-span-4 px-2.5 py-1.5 border border-gray-300 rounded-lg text-sm font-mono" data-new-field="sku" value="${escapeHtml(v.sku)}" placeholder="SKU" />
          <input type="number" min="0" class="col-span-2 sm:col-span-3 px-2 py-1.5 border border-gray-300 rounded-lg text-sm" data-new-field="stock" value="${v.stock}" placeholder="Stock" title="Stock inicial" />
          <button type="button" data-remove-new-variant="${escapeHtml(v.tempId)}" class="col-span-1 text-red-400 hover:text-red-600 flex justify-center" title="Quitar"><i class="fa-solid fa-trash-can"></i></button>
        </div>
        <div>
          ${photoSlotsHtml(v.image_urls || [], {
            fileAttr: `new-image-file="${escapeHtml(v.tempId)}"`,
            historyAttr: `toggle-new-history="${escapeHtml(v.tempId)}"`,
            removeAttr: `remove-new-image="${escapeHtml(v.tempId)}:`,
          })}
        </div>
        <div data-new-history-picker="${escapeHtml(v.tempId)}" class="hidden flex flex-wrap gap-2 mt-2"></div>
      </div>`
      )
      .join("");

    listEl.querySelectorAll("[data-new-field]").forEach((input) => {
      input.addEventListener("input", () => {
        const row = input.closest("[data-new-variant-row]");
        const tempId = row.dataset.newVariantRow;
        const v = variants.find((nv) => nv.tempId === tempId);
        if (v) v[input.dataset.newField] = input.value;
      });
    });

    listEl.querySelectorAll("[data-remove-new-variant]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = variants.findIndex((nv) => nv.tempId === btn.dataset.removeNewVariant);
        if (idx > -1) variants.splice(idx, 1);
        renderList();
      });
    });

    listEl.querySelectorAll("[data-remove-new-image]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [tempId, indexStr] = btn.dataset.removeNewImage.split(":");
        const v = variants.find((nv) => nv.tempId === tempId);
        if (v) v.image_urls = (v.image_urls || []).filter((_, i) => i !== parseInt(indexStr, 10));
        renderList();
      });
    });

    listEl.querySelectorAll("[data-new-image-file]").forEach((fileInput) => {
      fileInput.addEventListener("change", async () => {
        const tempId = fileInput.dataset.newImageFile;
        const files = Array.from(fileInput.files || []);
        if (!files.length) return;
        const v = variants.find((nv) => nv.tempId === tempId);
        if (!v) return;
        const remaining = MAX_VARIANT_IMAGES - (v.image_urls?.length || 0);
        const toUpload = files.slice(0, remaining);
        const labelSpan = fileInput.closest("label")?.querySelector("span");
        if (labelSpan) labelSpan.textContent = "Subiendo...";

        try {
          for (const rawFile of toUpload) {
            const compressed = await compressImageFile(rawFile);
            const { url } = await posAccessApi.uploadImage(compressed);
            v.image_urls = [...(v.image_urls || []), url];
          }
          invalidateProductImageHistory();
          renderList();
          showToast(toUpload.length > 1 ? `${toUpload.length} fotos subidas` : "Foto subida");
        } catch (err) {
          showToast(err.message, "error");
          renderList();
        }
      });
    });

    listEl.querySelectorAll("[data-toggle-new-history]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tempId = btn.dataset.toggleNewHistory;
        const picker = listEl.querySelector(`[data-new-history-picker="${tempId}"]`);
        const wasHidden = picker.classList.contains("hidden");
        picker.classList.toggle("hidden");
        if (wasHidden) {
          const v = variants.find((nv) => nv.tempId === tempId);
          renderImageHistoryPicker(picker, {
            currentUrl: (v.image_urls || [])[0],
            onSelect: (url) => {
              if ((v.image_urls || []).length >= MAX_VARIANT_IMAGES) {
                showToast(`Máximo ${MAX_VARIANT_IMAGES} fotos por variante.`, "error");
                return;
              }
              v.image_urls = [...(v.image_urls || []), url];
              renderList();
            },
          });
        }
      });
    });
  }

  el.querySelector("#add-new-variant-row").addEventListener("click", () => {
    const nextSku = computeNextSku(
      variants.map((v) => v.sku),
      getNextSkuCb
    );
    const defaultStock = Math.max(0, parseInt(el.querySelector("#new-bulk-stock")?.value, 10) || 10);
    variants.push({
      tempId: `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      color: `Diseño ${variants.length + 1}`,
      sku: nextSku,
      stock: defaultStock,
      image_urls: [],
    });
    renderList();
  });

  el.querySelector("#new-bulk-input").addEventListener("change", async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;

    const defaultStock = Math.max(0, parseInt(el.querySelector("#new-bulk-stock")?.value, 10) || 0);
    const statusEl = el.querySelector("#new-bulk-status");
    statusEl.classList.remove("hidden");

    // Si solo había la fila inicial vacía sin foto ("Diseño 1"), la reemplazamos limpiamente.
    if (variants.length === 1 && variants[0].color === "Diseño 1" && (variants[0].image_urls || []).length === 0) {
      variants.splice(0, 1);
    }

    let uploadedCount = 0;
    try {
      for (let i = 0; i < files.length; i++) {
        statusEl.textContent = `Comprimiendo y subiendo foto ${i + 1} de ${files.length}...`;
        const compressed = await compressImageFile(files[i]);
        const { url } = await posAccessApi.uploadImage(compressed);
        const nextSku = computeNextSku(
          variants.map((v) => v.sku),
          getNextSkuCb
        );
        const colorName = colorNameFromFilename(files[i].name, `Diseño ${variants.length + 1}`);
        variants.push({
          tempId: `tmp-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          color: colorName,
          sku: nextSku,
          stock: defaultStock,
          image_urls: [url],
        });
        uploadedCount++;
        renderList();
      }
      invalidateProductImageHistory();
      showToast(`${uploadedCount} foto${uploadedCount === 1 ? "" : "s"} lista${uploadedCount === 1 ? "" : "s"} como variantes`);
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      statusEl.classList.add("hidden");
    }
  });

  renderList();
}
