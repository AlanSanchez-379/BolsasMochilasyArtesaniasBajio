import { route, initRouter, onRouteChange } from "./router.js";
import { renderNavbar } from "./components/navbar.js";
import { renderFooter } from "./components/footer.js";
import { renderWhatsappFloat } from "./components/whatsappFloat.js";
import { renderHome } from "./views/home.js";
import { renderCategory } from "./views/category.js";
import { renderProductDetail } from "./views/productDetail.js";
import { renderCart } from "./views/cart.js";
import { renderCheckout } from "./views/checkout.js";
import { renderLogin } from "./views/login.js";
import { renderRegister } from "./views/register.js";
import { renderAuthCallback } from "./views/authCallback.js";
import { renderUpdatePassword } from "./views/updatePassword.js";
import { renderMyOrders } from "./views/myOrders.js";
import { renderPosAccess } from "./views/posAccess/index.js";
import { renderShippingPolicy, renderPrivacyPolicy, renderTerms } from "./views/legal.js";
import { subscribe, setCurrentUser } from "./state.js";
import { api } from "./api.js";
import { getCategories } from "./catalogCache.js";
import { getSettings } from "./settingsCache.js";
import { initHalloweenTheme, renderThemeToggle } from "./components/halloweenTheme.js";

const root = document.getElementById("root");
root.className = "flex flex-col min-h-screen";
root.innerHTML = `
  <div id="navbar-slot"></div>
  <main id="view" class="flex-grow w-full"></main>
  <div id="footer-slot" class="mt-auto"></div>
  <div id="whatsapp-float-slot"></div>
`;

const navbarSlot = document.getElementById("navbar-slot");
const view = document.getElementById("view");
const footerSlot = document.getElementById("footer-slot");
const whatsappFloatSlot = document.getElementById("whatsapp-float-slot");
renderWhatsappFloat(whatsappFloatSlot);

// En portada, /api/home ya devuelve categorías y settings en una sola llamada;
// fuera de portada precargamos categorías y settings en paralelo para evitar esperas.
if (window.location.pathname !== "/" && window.location.pathname !== "/index.html") {
  getCategories();
}
getSettings();

renderNavbar(navbarSlot);
renderFooter(footerSlot);
subscribe(() => renderNavbar(navbarSlot));

initHalloweenTheme();
renderThemeToggle();

// El checkout no debe llevar footer (evita distracciones durante el pago). La liga de
// venta local es una pantalla de terminal aparte: sin navbar ni footer del sitio público.
onRouteChange((path) => {
  footerSlot.style.display = path === "/checkout" || path === "/venta-local" ? "none" : "";
  navbarSlot.style.display = path === "/venta-local" ? "none" : "";
  whatsappFloatSlot.style.display = path === "/venta-local" ? "none" : "";
});

// Verificamos si hay sesión de cliente en segundo plano sin bloquear el pintado de
// las páginas públicas (Home, catálogo, ficha). Solo las rutas privadas (/checkout y
// /mis-pedidos) esperan a que termine esta comprobación.
const authReady = api
  .me()
  .then(({ user }) => setCurrentUser(user))
  .catch(() => {});

route("/", () => renderHome(view));
route("/categoria/:name", ({ params, query }) => renderCategory(view, params.name, query));
route("/producto/:slug", ({ params }) => renderProductDetail(view, params.slug));
route("/carrito", () => renderCart(view));
route("/checkout", async () => {
  await authReady;
  return renderCheckout(view);
});
route("/login", () => renderLogin(view));
route("/registro", () => renderRegister(view));
route("/auth/callback", () => renderAuthCallback(view));
route("/auth/update-password", () => renderUpdatePassword(view));
route("/mis-pedidos", async () => {
  await authReady;
  return renderMyOrders(view);
});
route("/politica-envios", () => renderShippingPolicy(view));
route("/politica-privacidad", () => renderPrivacyPolicy(view));
route("/terminos-y-condiciones", () => renderTerms(view));
route("/venta-local", () => renderPosAccess(view));

initRouter();

if ("serviceWorker" in navigator && (window.location.protocol === "https:" || window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")) {
  window.addEventListener("load", () => {
    const isPos = window.location.pathname.startsWith("/venta-local");
    if (isPos) {
      navigator.serviceWorker.register("/venta-local/sw.js", { scope: "/venta-local/" }).catch(() => {});
    } else {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  });
}
