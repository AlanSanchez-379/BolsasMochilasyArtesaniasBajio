import { navigate, currentRenderToken } from "../router.js";
import { supabase } from "../supabaseClient.js";
import { setPageMetadata } from "../seo.js";

function extractRecoveryTokens() {
  const hash = window.location.hash || "";
  const queryPart = hash.includes("access_token=")
    ? hash.slice(hash.indexOf("access_token="))
    : "";
  if (!queryPart) return null;
  const params = new URLSearchParams(queryPart);
  const access_token = params.get("access_token");
  const refresh_token = params.get("refresh_token");
  return access_token && refresh_token ? { access_token, refresh_token } : null;
}

export async function renderUpdatePassword(container) {
  const token = currentRenderToken();
  setPageMetadata({ title: "Nueva contraseña", noindex: true });

  container.innerHTML = `<div class="max-w-md mx-auto px-4 py-20 text-center text-gray-500">Validando enlace de recuperación...</div>`;

  let ready = false;
  try {
    const code = new URLSearchParams(window.location.search).get("code");
    const tokens = extractRecoveryTokens();
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) throw error;
      ready = true;
    } else if (tokens) {
      const { error } = await supabase.auth.setSession(tokens);
      if (error) throw error;
      ready = true;
    } else {
      const { data } = await supabase.auth.getSession();
      ready = Boolean(data?.session);
    }
  } catch {
    ready = false;
  }

  if (token !== currentRenderToken()) return;

  if (!ready) {
    container.innerHTML = `
      <div class="max-w-md mx-auto px-4 py-16 fade-in">
        <div class="bg-white rounded-2xl shadow-lg border border-gray-100 p-8 text-center">
          <h1 class="text-2xl font-bold text-gray-900 mb-3">Enlace expirado o inválido</h1>
          <p class="text-sm text-gray-600 mb-6">Solicita un nuevo correo de recuperación desde la pantalla de inicio de sesión.</p>
          <button data-nav="/login" class="w-full bg-brand-blue-dark text-white py-3 rounded-full font-semibold hover:bg-brand-blue">
            Ir a Iniciar Sesión
          </button>
        </div>
      </div>
    `;
    container.querySelector("[data-nav]")?.addEventListener("click", () => navigate("/login"));
    return;
  }

  container.innerHTML = `
    <div class="max-w-md mx-auto px-4 py-16 fade-in">
      <div class="bg-white rounded-2xl shadow-lg border border-gray-100 p-8">
        <h1 class="text-2xl font-bold text-gray-900 mb-2 text-center">Crear nueva contraseña</h1>
        <p class="text-sm text-gray-500 mb-6 text-center">Elige una contraseña de al menos 6 caracteres.</p>
        <form id="update-password-form" class="space-y-4">
          <div>
            <label for="new-password" class="block text-sm font-bold text-gray-700 mb-1">Nueva contraseña</label>
            <input id="new-password" type="password" required minlength="6" autocomplete="new-password"
              class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:border-brand-teal" />
          </div>
          <div>
            <label for="confirm-password" class="block text-sm font-bold text-gray-700 mb-1">Confirmar contraseña</label>
            <input id="confirm-password" type="password" required minlength="6" autocomplete="new-password"
              class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:border-brand-teal" />
          </div>
          <p id="update-password-msg" class="text-sm hidden"></p>
          <button type="submit" id="update-password-btn"
            class="w-full bg-brand-blue-dark text-white py-3 rounded-full text-lg font-semibold hover:bg-brand-blue">
            Guardar contraseña
          </button>
        </form>
      </div>
    </div>
  `;

  const form = container.querySelector("#update-password-form");
  const msgEl = container.querySelector("#update-password-msg");
  const submitBtn = container.querySelector("#update-password-btn");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pwd = container.querySelector("#new-password").value;
    const confirm = container.querySelector("#confirm-password").value;
    msgEl.classList.add("hidden");

    if (pwd !== confirm) {
      msgEl.textContent = "Las contraseñas no coinciden.";
      msgEl.className = "text-sm text-red-500";
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "Guardando...";
    try {
      const { error } = await supabase.auth.updateUser({ password: pwd });
      if (error) throw error;
      await supabase.auth.signOut();
      msgEl.textContent = "Contraseña actualizada correctamente. Redirigiendo a Iniciar Sesión...";
      msgEl.className = "text-sm text-emerald-600 font-semibold";
      setTimeout(() => navigate("/login"), 1500);
    } catch (err) {
      msgEl.textContent = err.message || "No se pudo actualizar la contraseña.";
      msgEl.className = "text-sm text-red-500";
      submitBtn.disabled = false;
      submitBtn.textContent = "Guardar contraseña";
    }
  });
}
