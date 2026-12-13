import { posAccessApi } from "../../api.js";
import { onRouteChange } from "../../router.js";
import { escapeHtml } from "../../html.js";
import { createDashboardSection } from "./dashboard.js";
import { createSaleSection } from "./cobrar.js";
import { createCatalogoSection } from "./catalogo.js";
import { createPaquetesSection } from "./paquetes.js";
import { createPedidosSection } from "./pedidos.js";
import { createAjustesSection } from "./ajustes.js";
import { createTicketSection } from "./ticket.js";
import { createEquipoSection } from "./equipo.js";

function isTypingTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function showShortcutsModal(allowedSections) {
  const existing = document.getElementById("pos-shortcuts-modal");
  if (existing) {
    existing.remove();
    return;
  }

  const navRows = allowedSections
    .map(
      (s, i) => `
      <div class="flex items-center justify-between py-1.5 border-b border-gray-100 last:border-0 text-sm">
        <span class="text-gray-700">${s.label}</span>
        <kbd class="px-2 py-0.5 rounded bg-gray-100 border border-gray-200 font-mono text-xs font-bold text-gray-800">Alt + ${i + 1}</kbd>
      </div>`
    )
    .join("");

  const row = (label, keys) => `
    <div class="flex items-center justify-between py-1.5 border-b border-gray-100 last:border-0 text-sm">
      <span class="text-gray-700">${label}</span>
      <kbd class="px-2 py-0.5 rounded bg-gray-100 border border-gray-200 font-mono text-xs font-bold text-gray-800">${keys}</kbd>
    </div>`;

  const overlay = document.createElement("div");
  overlay.id = "pos-shortcuts-modal";
  overlay.className = "fixed inset-0 bg-black/50 flex items-center justify-center p-4 fade-in z-[10002]";
  overlay.innerHTML = `
    <div class="bg-white rounded-2xl shadow-2xl max-w-2xl w-full p-6 max-h-[85vh] overflow-y-auto">
      <div class="flex items-center justify-between mb-4 pb-3 border-b border-gray-100">
        <h3 class="text-lg font-display font-bold text-gray-900"><i class="fa-solid fa-keyboard text-brand-mexican mr-2"></i>Atajos Rápidos de Teclado</h3>
        <button id="close-shortcuts-btn" class="text-gray-400 hover:text-gray-700"><i class="fa-solid fa-xmark text-xl"></i></button>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div>
          <h4 class="text-xs font-extrabold uppercase tracking-widest text-brand-mexican mb-2">Caja (Cobrar)</h4>
          ${row("Buscar / Escanear SKU", "F2  o  /")}
          ${row("Enfocar Pagó con ($)", "F4")}
          ${row("Activar / desactivar Envío", "F6")}
          ${row("Pago en Efectivo", "F7")}
          ${row("Pago con Terminal", "F8")}
          ${row("Pago por Transferencia", "F9")}
          ${row("Ejecutar Cobro", "F10  o  Ctrl+Enter")}
          ${row("Sumar / restar al último ítem", "+  /  -")}
          ${row("Vaciar venta actual", "Alt + Backspace")}
          ${row("Imprimir / cerrar ticket", "P  /  Esc")}
        </div>
        <div class="space-y-5">
          <div>
            <h4 class="text-xs font-extrabold uppercase tracking-widest text-brand-mexican mb-2">Cambiar de pestaña</h4>
            ${navRows}
          </div>
          <div>
            <h4 class="text-xs font-extrabold uppercase tracking-widest text-brand-mexican mb-2">Catálogo y Formularios</h4>
            ${row("Buscar producto / SKU", "F2  o  /")}
            ${row("Nuevo Producto (admin)", "Alt + N")}
            ${row("Guardar formulario abierto", "Ctrl + S")}
            ${row("Abrir / cerrar esta guía", "F1  o  ?")}
          </div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const close = () => {
    document.removeEventListener("keydown", onEsc);
    overlay.remove();
  };
  const onEsc = (e) => {
    if (e.key === "Escape") close();
  };
  document.addEventListener("keydown", onEsc);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  overlay.querySelector("#close-shortcuts-btn").addEventListener("click", close);
}

function gateHtml(mode = "email") {
  return `
    <div class="min-h-screen flex items-center justify-center bg-gray-50 px-4 relative overflow-hidden">
      <div class="absolute -top-32 -right-32 w-96 h-96 bg-brand-pink/20 rounded-full blur-3xl mix-blend-multiply"></div>
      <div class="absolute -bottom-32 -left-32 w-96 h-96 bg-brand-mexican/10 rounded-full blur-3xl mix-blend-multiply"></div>

      <div class="bg-white/90 backdrop-blur-xl rounded-3xl shadow-xl border border-white p-7 sm:p-9 w-full max-w-sm relative z-10 animate-fade-in-up">
        <div class="text-center mb-6">
          <div class="w-16 h-16 mx-auto bg-gradient-to-tr from-brand-pink to-brand-mexican rounded-2xl flex items-center justify-center mb-4 shadow-lg shadow-brand-pink/30">
            <i class="fa-solid fa-cash-register text-3xl text-white"></i>
          </div>
          <h1 class="text-2xl font-display font-bold text-gray-900 tracking-tight">Punto de Venta</h1>
          <p class="text-xs text-gray-500 mt-1">Bolsas, Mochilas y Artesanías del Bajío</p>
        </div>

        <div class="grid grid-cols-2 bg-gray-100 p-1 rounded-xl mb-5">
          <button type="button" data-login-mode="email" class="py-2 rounded-lg text-xs font-bold transition-all ${
            mode === "email" ? "bg-white text-brand-mexican shadow-sm" : "text-gray-500 hover:text-gray-800"
          }"><i class="fa-solid fa-user mr-1"></i>Cuenta personal</button>
          <button type="button" data-login-mode="pin" class="py-2 rounded-lg text-xs font-bold transition-all ${
            mode === "pin" ? "bg-white text-brand-mexican shadow-sm" : "text-gray-500 hover:text-gray-800"
          }"><i class="fa-solid fa-key mr-1"></i>PIN de tienda</button>
        </div>

        <form id="pos-login-form" class="space-y-3.5">
          ${
            mode === "email"
              ? `
            <div>
              <label for="pos-email-input" class="block text-xs font-bold text-gray-700 mb-1">Correo</label>
              <input id="pos-email-input" type="email" required autocomplete="username" placeholder="nombre@bolsasdelbajio.com"
                class="w-full px-4 py-3 bg-gray-50/70 border border-gray-200 rounded-xl text-sm outline-none focus:border-brand-pink focus:bg-white focus:ring-4 focus:ring-brand-pink/10 transition-all" />
            </div>
            <div>
              <label for="pos-password-input" class="block text-xs font-bold text-gray-700 mb-1">Contraseña</label>
              <input id="pos-password-input" type="password" required autocomplete="current-password" placeholder="••••••••"
                class="w-full px-4 py-3 bg-gray-50/70 border border-gray-200 rounded-xl text-sm outline-none focus:border-brand-pink focus:bg-white focus:ring-4 focus:ring-brand-pink/10 transition-all" />
            </div>`
              : `
            <div>
              <label for="pin-input" class="block text-xs font-bold text-gray-700 mb-1 text-center">PIN de seguridad</label>
              <input id="pin-input" type="password" inputmode="numeric" required autocomplete="off" placeholder="••••"
                class="w-full text-center text-3xl tracking-[0.8em] px-4 py-3.5 bg-gray-50/70 border border-gray-200 rounded-xl outline-none focus:border-brand-pink focus:bg-white focus:ring-4 focus:ring-brand-pink/10 transition-all font-mono" />
            </div>`
          }

          <p id="pin-error" class="text-red-500 text-xs text-center hidden font-semibold"></p>
          <button id="pin-submit" type="submit" class="w-full bg-gray-900 hover:bg-brand-mexican text-white font-bold py-3.5 rounded-xl transition-colors shadow-md hover:shadow-lg uppercase tracking-wider text-xs">
            Ingresar al Sistema
          </button>
        </form>
      </div>
    </div>
  `;
}

const SECTIONS = [
  { id: "cobrar", label: "Cobrar", icon: "fa-cash-register", create: createSaleSection },
  { id: "dashboard", label: "Dashboard", icon: "fa-chart-pie", create: createDashboardSection },
  { id: "equipo", label: "Equipo", icon: "fa-users", create: createEquipoSection },
  { id: "catalogo", label: "Catálogo", icon: "fa-box", create: createCatalogoSection },
  { id: "paquetes", label: "Paquetes", icon: "fa-gift", create: createPaquetesSection },
  { id: "pedidos", label: "Pedidos", icon: "fa-truck", create: createPedidosSection },
  { id: "ticket", label: "Ticket", icon: "fa-receipt", create: createTicketSection },
  { id: "ajustes", label: "Ajustes", icon: "fa-gear", create: createAjustesSection },
];

let activeCleanup = null;
onRouteChange((path) => {
  if (path !== "/venta-local" && activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
});

export async function renderPosAccess(container) {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }

  let unlocked = false;
  let userRole = "admin";
  let currentStaff = null;
  try {
    const res = await posAccessApi.me();
    unlocked = true;
    userRole = res.role || "admin";
    currentStaff = res.staff || null;
    window.posRole = userRole;
    window.posStaff = currentStaff;
  } catch {
    unlocked = false;
  }

  let loginMode = "email";

  function renderGate() {
    if (activeCleanup) {
      activeCleanup();
      activeCleanup = null;
    }
    container.innerHTML = gateHtml(loginMode);

    container.querySelectorAll("[data-login-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        loginMode = btn.dataset.loginMode;
        renderGate();
      });
    });

    const form = container.querySelector("#pos-login-form");
    const errorEl = container.querySelector("#pin-error");
    const submitBtn = container.querySelector("#pin-submit");

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      errorEl.classList.add("hidden");
      submitBtn.disabled = true;
      submitBtn.textContent = "Verificando...";
      try {
        const payload =
          loginMode === "email"
            ? {
                email: container.querySelector("#pos-email-input").value.trim(),
                password: container.querySelector("#pos-password-input").value,
              }
            : { password: container.querySelector("#pin-input").value };

        const res = await posAccessApi.login(payload);
        if (res.token) {
          sessionStorage.setItem("pos_token", res.token);
          localStorage.removeItem("pos_token");
        }
        userRole = res.role || "admin";
        currentStaff = res.staff || null;
        window.posRole = userRole;
        window.posStaff = currentStaff;
        renderMain();
      } catch (err) {
        errorEl.textContent = err.message;
        errorEl.classList.remove("hidden");
        submitBtn.disabled = false;
        submitBtn.textContent = "Ingresar al Sistema";
      }
    });

    if (loginMode === "email") {
      container.querySelector("#pos-email-input")?.focus();
    } else {
      container.querySelector("#pin-input")?.focus();
    }
  }

  function renderMain() {
    let activeSection = "cobrar";
    let sectionToken = 0;
    let currentSectionInstance = null;
    const allowedSections = SECTIONS.filter((s) => {
      if (
        userRole === "employee" &&
        (s.id === "dashboard" || s.id === "equipo" || s.id === "pedidos" || s.id === "ajustes" || s.id === "ticket")
      ) {
        return false;
      }
      return true;
    });

    function cleanupCurrentSection() {
      if (currentSectionInstance && typeof currentSectionInstance.unmount === "function") {
        currentSectionInstance.unmount();
      }
      currentSectionInstance = null;
    }

    const onGlobalKeydown = (e) => {
      if (e.key === "F1" || (e.key === "?" && !isTypingTarget(e.target))) {
        e.preventDefault();
        showShortcutsModal(allowedSections);
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const num = parseInt(e.key, 10);
        if (num >= 1 && num <= allowedSections.length) {
          e.preventDefault();
          const targetSection = allowedSections[num - 1];
          if (targetSection && targetSection.id !== activeSection) {
            activeSection = targetSection.id;
            render();
          }
        }
      }
    };
    document.addEventListener("keydown", onGlobalKeydown);

    activeCleanup = () => {
      cleanupCurrentSection();
      document.removeEventListener("keydown", onGlobalKeydown);
      document.getElementById("pos-shortcuts-modal")?.remove();
    };

    const userBadgeLabel = currentStaff
      ? `${currentStaff.name.split(" ")[0]} · ${userRole === "admin" ? "Admin" : "Cajero"}`
      : userRole === "admin"
        ? "Admin (PIN)"
        : "Cajero (PIN)";

    function render() {
      cleanupCurrentSection();
      container.innerHTML = `
        <div class="min-h-screen bg-[#F4F4F9]">
          <header class="bg-white/85 backdrop-blur-md border-b border-gray-200/60 sticky top-0 z-30 shadow-sm">
            <div class="px-4 sm:px-6 py-3 flex items-center justify-between gap-3 overflow-hidden">
              
              <!-- Logo / Título -->
              <div class="flex items-center gap-3 flex-shrink-0">
                <span class="w-10 h-10 rounded-xl bg-gradient-to-tr from-brand-pink to-brand-mexican text-white flex items-center justify-center flex-shrink-0 shadow-md">
                  <i class="fa-solid fa-store text-lg"></i>
                </span>
                <div class="hidden md:block leading-tight">
                  <h1 class="font-display font-bold text-gray-900 tracking-tight text-base">Punto de Venta</h1>
                  <p class="text-[11px] font-semibold text-gray-500">${escapeHtml(userBadgeLabel)}</p>
                </div>
              </div>
              
              <!-- Navegación -->
              <div class="flex items-center gap-1.5 overflow-x-auto flex-1 min-w-0 hide-scrollbar pb-1 -mb-1 px-1">
                ${allowedSections
                  .map(
                    (s, idx) => `
                  <button data-section="${s.id}" title="${s.label} (Alt+${idx + 1})" class="section-btn flex-shrink-0 px-3 py-2 rounded-xl text-[11px] sm:text-xs font-bold uppercase tracking-wider whitespace-nowrap transition-all duration-300 flex items-center gap-1.5 ${
                      activeSection === s.id ? "bg-brand-mexican text-white shadow-md shadow-brand-mexican/20" : "text-gray-500 hover:bg-gray-100 hover:text-gray-900"
                    }">
                    <i class="fa-solid ${s.icon}"></i>
                    <span class="hidden sm:inline">${s.label}</span>
                    <kbd class="hidden xl:inline text-[9px] font-mono px-1 py-0.5 rounded ${
                      activeSection === s.id ? "bg-white/20 text-white" : "bg-gray-100 text-gray-400"
                    }">${idx + 1}</kbd>
                  </button>`
                  )
                  .join("")}
              </div>

              <!-- Atajos y Salir -->
              <div class="flex items-center gap-2 flex-shrink-0">
                <button id="shortcuts-help-btn" title="Atajos de teclado (F1 o ?)" class="hidden sm:flex items-center gap-1.5 text-gray-500 hover:text-brand-mexican text-xs font-bold bg-gray-50 hover:bg-brand-pink-light/20 px-3 py-2 rounded-xl transition-colors">
                  <i class="fa-solid fa-keyboard"></i>
                  <kbd class="text-[9px] font-mono bg-white border border-gray-200 px-1 rounded">?</kbd>
                </button>
                <button id="logout-btn" title="Cerrar Sesión" class="flex items-center gap-2 text-gray-400 hover:text-red-500 text-sm font-bold bg-gray-50 hover:bg-red-50 px-3 py-2 rounded-xl transition-colors">
                  <i class="fa-solid fa-power-off"></i><span class="hidden lg:inline uppercase text-[10px] tracking-widest">Salir</span>
                </button>
              </div>
            </div>
          </header>
          
          <div class="max-w-[1400px] mx-auto px-4 sm:px-6 py-6 sm:py-8" id="pos-access-content"></div>
        </div>
      `;

      container.querySelectorAll(".section-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeSection = btn.dataset.section;
          render();
        });
      });

      container.querySelector("#shortcuts-help-btn")?.addEventListener("click", () => {
        showShortcutsModal(allowedSections);
      });

      container.querySelector("#logout-btn").addEventListener("click", async () => {
        sessionStorage.removeItem("pos_token");
        localStorage.removeItem("pos_token");
        window.posRole = null;
        window.posStaff = null;
        currentStaff = null;
        try {
          await posAccessApi.logout();
        } finally {
          renderGate();
        }
      });

      const contentEl = container.querySelector("#pos-access-content");
      const myToken = ++sectionToken;
      const isCurrentSection = () => myToken === sectionToken;

      const section = allowedSections.find((s) => s.id === activeSection) || allowedSections[0];
      if (activeSection !== section.id) activeSection = section.id;

      currentSectionInstance = section.create(() => {
        if (isCurrentSection()) renderGate();
      });
      currentSectionInstance.mount(contentEl);
    }

    render();
  }

  if (unlocked) renderMain();
  else renderGate();
}
