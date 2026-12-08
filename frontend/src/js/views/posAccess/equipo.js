import { posAccessApi } from "../../api.js";
import { openFormModal, showToast, timeAgo } from "./shared.js";
import { escapeHtml } from "../../html.js";
import {
  getCurrentPushState,
  enablePosPushNotifications,
  disablePosPushNotifications,
  isStandalonePwa,
} from "./pushHelper.js";

function generateTempPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

// --- Sección "Equipo": gestión de cuentas individuales para trabajadores (correo +
// contraseña), activación/desactivación inmediata y alertas push en tiempo real. ---
export function createEquipoSection(onUnauthorized) {
  return {
    async mount(container) {
      container.innerHTML = `<div class="text-center py-12 text-gray-400">Cargando equipo...</div>`;

      let staffList = [];
      let pushState = { supported: false, subscribed: false, permission: "default" };
      let subscribedDevicesCount = 0;
      let lastCreatedCreds = null;

      try {
        const [{ staff }, ps, keyInfo] = await Promise.all([
          posAccessApi.listStaff(),
          getCurrentPushState(),
          posAccessApi.getPushPublicKey().catch(() => ({ subscribed_count: 0 })),
        ]);
        staffList = staff || [];
        pushState = ps;
        subscribedDevicesCount = keyInfo.subscribed_count || 0;
      } catch (err) {
        if (err.status === 401 && onUnauthorized) {
          onUnauthorized();
          return;
        }
        container.innerHTML = `<p class="text-red-500 text-center py-12">${escapeHtml(err.message)}</p>`;
        return;
      }

      const posUrl = `${window.location.origin}/venta-local/`;

      function render() {
        const activeCount = staffList.filter((s) => s.is_active).length;
        const isIosNotInstalled = /iPhone|iPad/i.test(navigator.userAgent || "") && !isStandalonePwa();

        container.innerHTML = `
          <div class="fade-in space-y-6">
            <!-- Tarjeta de Alertas en Tiempo Real al Celular -->
            <div class="bg-gradient-to-r from-gray-900 to-slate-800 text-white rounded-2xl p-5 sm:p-6 shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div class="space-y-1">
                <div class="flex items-center gap-2">
                  <span class="w-8 h-8 rounded-lg bg-brand-mexican/20 text-brand-pink flex items-center justify-center">
                    <i class="fa-solid fa-bell"></i>
                  </span>
                  <h3 class="text-lg font-display font-bold">Notificaciones de Ventas en Tiempo Real</h3>
                </div>
                <p class="text-xs sm:text-sm text-gray-300 max-w-2xl">
                  Recibe una alerta al instante en tu celular cada vez que un trabajador cobre una venta (quién vendió, monto y modelos).
                  ${subscribedDevicesCount > 0 ? `<span class="text-emerald-400 font-semibold">· ${subscribedDevicesCount} dispositivo${subscribedDevicesCount === 1 ? "" : "s"} conectado${subscribedDevicesCount === 1 ? "" : "s"}</span>` : ""}
                </p>
                ${
                  isIosNotInstalled
                    ? `<p class="text-xs text-amber-300 font-semibold pt-1"><i class="fa-solid fa-mobile-screen mr-1"></i>En iPhone: toca Compartir → "Agregar a inicio" para instalar la app POS y poder activar alertas.</p>`
                    : ""
                }
              </div>
              <div class="flex flex-wrap items-center gap-2.5 flex-shrink-0">
                ${
                  pushState.subscribed
                    ? `
                  <span class="text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-3 py-1.5 rounded-full">
                    <i class="fa-solid fa-circle-check mr-1"></i>Alertas activas aquí
                  </span>
                  <button type="button" id="push-test-btn" class="bg-white/10 hover:bg-white/20 text-white text-xs font-bold px-3.5 py-2 rounded-xl transition-colors">
                    <i class="fa-solid fa-paper-plane mr-1"></i>Probar alerta
                  </button>
                  <button type="button" id="push-disable-btn" class="bg-red-500/20 hover:bg-red-500/30 text-red-200 text-xs font-bold px-3.5 py-2 rounded-xl transition-colors">
                    Desactivar
                  </button>`
                    : `
                  <button type="button" id="push-enable-btn" class="bg-brand-mexican hover:opacity-90 text-white text-xs sm:text-sm font-bold px-5 py-2.5 rounded-xl shadow-lg transition-opacity">
                    <i class="fa-solid fa-bell mr-1.5"></i>Activar alertas en este dispositivo
                  </button>`
                }
              </div>
            </div>

            ${
              lastCreatedCreds
                ? `
            <div class="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p class="text-sm font-bold text-emerald-900 mb-1"><i class="fa-solid fa-user-check mr-1.5"></i>Cuenta creada para ${escapeHtml(lastCreatedCreds.name)}</p>
                <p class="text-xs text-emerald-800">Comparte estos datos con tu trabajador para que entre a la app del Punto de Venta:</p>
                <div class="mt-2 bg-white border border-emerald-200 rounded-lg p-3 text-xs font-mono text-gray-800 space-y-1">
                  <div>Link POS: <strong>${escapeHtml(posUrl)}</strong></div>
                  <div>Correo: <strong>${escapeHtml(lastCreatedCreds.email)}</strong></div>
                  <div>Contraseña: <strong>${escapeHtml(lastCreatedCreds.password)}</strong></div>
                </div>
              </div>
              <div class="flex gap-2 flex-shrink-0">
                <button type="button" id="copy-creds-btn" class="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-4 py-2.5 rounded-xl">
                  <i class="fa-regular fa-copy mr-1.5"></i>Copiar para WhatsApp
                </button>
                <button type="button" id="dismiss-creds-btn" class="text-emerald-700 hover:text-emerald-900 text-xs font-bold px-3 py-2">Cerrar</button>
              </div>
            </div>`
                : ""
            }

            <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <!-- Formulario: Dar de alta trabajador -->
              <div class="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
                <h3 class="text-lg font-display font-bold text-gray-900 mb-1">Nuevo Trabajador</h3>
                <p class="text-xs text-gray-500 mb-4">Crea su correo y contraseña; cada venta que registre quedará ligada a su nombre.</p>
                <form id="create-staff-form" class="space-y-3.5">
                  <div>
                    <label class="block text-xs font-bold text-gray-700 mb-1">Nombre completo</label>
                    <input type="text" name="name" required placeholder="Ej. María López" class="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
                  </div>
                  <div>
                    <label class="block text-xs font-bold text-gray-700 mb-1">Correo de acceso</label>
                    <input type="email" name="email" required placeholder="maria@bolsasdelbajio.com" class="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
                  </div>
                  <div>
                    <div class="flex items-center justify-between mb-1">
                      <label class="block text-xs font-bold text-gray-700">Contraseña (mín. 6 caracteres)</label>
                      <button type="button" id="gen-pwd-btn" class="text-[11px] font-bold text-brand-mexican hover:underline">Generar</button>
                    </div>
                    <input type="text" name="password" id="new-staff-password" required minlength="6" placeholder="Ej. bajio2027" class="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono" />
                  </div>
                  <div>
                    <label class="block text-xs font-bold text-gray-700 mb-1">Rol</label>
                    <select name="role" class="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white">
                      <option value="employee" selected>Cajero / Vendedor (solo caja y consulta)</option>
                      <option value="admin">Administrador (acceso total + alertas)</option>
                    </select>
                  </div>
                  <p id="staff-form-error" class="text-xs text-red-600 font-semibold hidden"></p>
                  <button type="submit" id="create-staff-btn" class="w-full bg-brand-mexican hover:opacity-90 text-white font-bold py-2.5 rounded-xl text-sm shadow-sm transition-opacity">
                    <i class="fa-solid fa-user-plus mr-1.5"></i>Crear cuenta
                  </button>
                </form>
              </div>

              <!-- Lista de equipo -->
              <div class="lg:col-span-2 bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
                <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <div>
                    <h3 class="text-lg font-display font-bold text-gray-900">Equipo del Punto de Venta</h3>
                    <p class="text-xs text-gray-500">${activeCount} activo${activeCount === 1 ? "" : "s"} de ${staffList.length} registrado${staffList.length === 1 ? "" : "s"}</p>
                  </div>
                  <button type="button" id="copy-pos-link-btn" class="text-xs font-bold bg-gray-100 hover:bg-gray-200 text-gray-700 px-3 py-2 rounded-lg">
                    <i class="fa-solid fa-link mr-1"></i>Copiar link del POS
                  </button>
                </div>

                ${
                  staffList.length === 0
                    ? `<div class="text-center py-12 text-gray-400">
                         <i class="fa-solid fa-users text-4xl mb-3 opacity-40"></i>
                         <p class="text-sm font-semibold text-gray-600">Todavía no has dado de alta trabajadores.</p>
                         <p class="text-xs mt-1">Crea primero tu cuenta de Administradora y luego las de tus vendedores.</p>
                       </div>`
                    : `<div class="divide-y divide-gray-100">
                        ${staffList
                          .map(
                            (s) => `
                          <div class="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${s.is_active ? "" : "opacity-60"}">
                            <div class="min-w-0">
                              <div class="flex items-center gap-2 flex-wrap">
                                <p class="font-bold text-gray-900 text-sm">${escapeHtml(s.name)}</p>
                                <span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                                  s.role === "admin" ? "bg-purple-100 text-purple-700" : "bg-blue-50 text-blue-700"
                                }">${s.role === "admin" ? "Admin" : "Cajero"}</span>
                                <span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                                  s.is_active ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-600"
                                }">${s.is_active ? "Activo" : "Desactivado"}</span>
                              </div>
                              <p class="text-xs text-gray-500 font-mono mt-0.5 truncate">${escapeHtml(s.email)}</p>
                              <p class="text-[11px] text-gray-400 mt-0.5">${s.sales_count || 0} venta${s.sales_count === 1 ? "" : "s"} registrada${s.sales_count === 1 ? "" : "s"}${s.created_at ? ` · Alta ${timeAgo(s.created_at)}` : ""}</p>
                            </div>
                            <div class="flex items-center gap-2 flex-shrink-0">
                              <button type="button" data-edit-staff="${escapeHtml(s.id)}" class="text-xs font-bold px-3 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700">
                                Editar / Clave
                              </button>
                              <button type="button" data-toggle-staff="${escapeHtml(s.id)}" class="text-xs font-bold px-3 py-1.5 rounded-lg ${
                                s.is_active
                                  ? "bg-red-50 hover:bg-red-100 text-red-600"
                                  : "bg-emerald-50 hover:bg-emerald-100 text-emerald-700"
                              }">
                                ${s.is_active ? "Desactivar" : "Reactivar"}
                              </button>
                            </div>
                          </div>`
                          )
                          .join("")}
                      </div>`
                }
              </div>
            </div>
          </div>
        `;

        bindEvents();
      }

      function bindEvents() {
        container.querySelector("#gen-pwd-btn")?.addEventListener("click", () => {
          const inp = container.querySelector("#new-staff-password");
          if (inp) inp.value = generateTempPassword();
        });

        container.querySelector("#copy-pos-link-btn")?.addEventListener("click", async () => {
          await navigator.clipboard?.writeText(posUrl).catch(() => {});
          showToast("Link del Punto de Venta copiado");
        });

        container.querySelector("#copy-creds-btn")?.addEventListener("click", async () => {
          if (!lastCreatedCreds) return;
          const text = `Hola ${lastCreatedCreds.name}, aquí tienes tu acceso al Punto de Venta de Bolsas del Bajío:\nLink: ${posUrl}\nCorreo: ${lastCreatedCreds.email}\nContraseña: ${lastCreatedCreds.password}`;
          await navigator.clipboard?.writeText(text).catch(() => {});
          showToast("Accesos copiados para pegar en WhatsApp");
        });

        container.querySelector("#dismiss-creds-btn")?.addEventListener("click", () => {
          lastCreatedCreds = null;
          render();
        });

        container.querySelector("#push-enable-btn")?.addEventListener("click", async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-1.5"></i>Activando...`;
          try {
            const res = await enablePosPushNotifications();
            pushState = await getCurrentPushState();
            subscribedDevicesCount = res.subscribedCount || subscribedDevicesCount + 1;
            showToast("Alertas de ventas activadas en este dispositivo");
            render();
          } catch (err) {
            showToast(err.message, "error");
            render();
          }
        });

        container.querySelector("#push-disable-btn")?.addEventListener("click", async () => {
          await disablePosPushNotifications();
          pushState = await getCurrentPushState();
          subscribedDevicesCount = Math.max(0, subscribedDevicesCount - 1);
          showToast("Alertas desactivadas en este dispositivo", "info");
          render();
        });

        container.querySelector("#push-test-btn")?.addEventListener("click", async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          try {
            await posAccessApi.sendTestPush();
            showToast("Notificación de prueba enviada");
          } catch (err) {
            showToast(err.message, "error");
          } finally {
            btn.disabled = false;
          }
        });

        const form = container.querySelector("#create-staff-form");
        const errorEl = container.querySelector("#staff-form-error");
        form?.addEventListener("submit", async (e) => {
          e.preventDefault();
          errorEl.classList.add("hidden");
          const fd = new FormData(form);
          const payload = {
            name: String(fd.get("name") || "").trim(),
            email: String(fd.get("email") || "").trim(),
            password: String(fd.get("password") || ""),
            role: String(fd.get("role") || "employee"),
          };
          const btn = container.querySelector("#create-staff-btn");
          btn.disabled = true;
          try {
            const { staff: created } = await posAccessApi.createStaff(payload);
            staffList.unshift(created);
            lastCreatedCreds = { name: created.name, email: created.email, password: payload.password };
            showToast(`Cuenta creada para ${created.name}`);
            render();
          } catch (err) {
            if (err.status === 401 && onUnauthorized) {
              onUnauthorized();
              return;
            }
            errorEl.textContent = err.message;
            errorEl.classList.remove("hidden");
            btn.disabled = false;
          }
        });

        container.querySelectorAll("[data-toggle-staff]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            const member = staffList.find((s) => s.id === btn.dataset.toggleStaff);
            if (!member) return;
            btn.disabled = true;
            try {
              const { staff: updated } = await posAccessApi.updateStaff(member.id, { is_active: !member.is_active });
              Object.assign(member, updated);
              showToast(updated.is_active ? `${updated.name} reactivado` : `${updated.name} desactivado`, "info");
              render();
            } catch (err) {
              showToast(err.message, "error");
              btn.disabled = false;
            }
          });
        });

        container.querySelectorAll("[data-edit-staff]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const member = staffList.find((s) => s.id === btn.dataset.editStaff);
            if (!member) return;
            openEditModal(member);
          });
        });
      }

      function openEditModal(member) {
        const modal = openFormModal();
        modal.body.innerHTML = `
          <div class="p-6">
            <div class="flex justify-between items-center mb-5 pb-3 border-b border-gray-100">
              <h3 class="text-xl font-bold text-gray-900">Editar: ${escapeHtml(member.name)}</h3>
              <button type="button" id="close-staff-modal" class="text-gray-400 hover:text-gray-600"><i class="fa-solid fa-xmark text-xl"></i></button>
            </div>
            <form id="edit-staff-form" class="space-y-4">
              <div>
                <label class="block text-xs font-bold text-gray-700 mb-1">Nombre</label>
                <input name="name" required value="${escapeHtml(member.name)}" class="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
              </div>
              <div>
                <label class="block text-xs font-bold text-gray-700 mb-1">Correo</label>
                <input type="email" name="email" required value="${escapeHtml(member.email)}" class="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm" />
              </div>
              <div>
                <label class="block text-xs font-bold text-gray-700 mb-1">Rol</label>
                <select name="role" class="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white">
                  <option value="employee" ${member.role === "employee" ? "selected" : ""}>Cajero / Vendedor</option>
                  <option value="admin" ${member.role === "admin" ? "selected" : ""}>Administrador</option>
                </select>
              </div>
              <div>
                <label class="block text-xs font-bold text-gray-700 mb-1">Nueva contraseña <span class="font-normal text-gray-400">(déjalo vacío para mantener la actual)</span></label>
                <input type="text" name="password" minlength="6" placeholder="Opcional · mínimo 6 caracteres" class="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono" />
              </div>
              <p id="edit-staff-error" class="text-xs text-red-600 font-semibold hidden"></p>
              <div class="flex justify-end gap-2 pt-2">
                <button type="button" id="cancel-staff-modal" class="px-4 py-2 rounded-full text-sm font-semibold text-gray-600 hover:bg-gray-100">Cancelar</button>
                <button type="submit" class="bg-brand-mexican text-white px-6 py-2 rounded-full text-sm font-bold hover:opacity-90">Guardar</button>
              </div>
            </form>
          </div>
        `;
        modal.body.querySelector("#close-staff-modal").addEventListener("click", () => modal.close());
        modal.body.querySelector("#cancel-staff-modal").addEventListener("click", () => modal.close());

        modal.body.querySelector("#edit-staff-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          const errEl = modal.body.querySelector("#edit-staff-error");
          errEl.classList.add("hidden");
          const fd = new FormData(e.currentTarget);
          const payload = {
            name: String(fd.get("name") || "").trim(),
            email: String(fd.get("email") || "").trim(),
            role: String(fd.get("role") || "employee"),
          };
          const newPwd = String(fd.get("password") || "").trim();
          if (newPwd) payload.password = newPwd;
          try {
            const { staff: updated } = await posAccessApi.updateStaff(member.id, payload);
            Object.assign(member, updated);
            modal.close();
            showToast("Cuenta actualizada");
            render();
          } catch (err) {
            errEl.textContent = err.message;
            errEl.classList.remove("hidden");
          }
        });
      }

      render();
    },
  };
}
