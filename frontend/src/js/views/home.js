import { api } from "../api.js";
import { productCardHtml } from "../components/productCard.js";
import { bindNavLinks } from "../dom.js";
import { currentRenderToken } from "../router.js";
import { getSettings, primeSettingsCache } from "../settingsCache.js";
import { getCategories, getCachedOrFetch, primeCategoriesCache } from "../catalogCache.js";
import { escapeHtml, optimizeSupabaseImageUrl } from "../html.js";

function categoryIconClass(name) {
  const key = name.toLowerCase();
  if (key.includes("mochila")) return "fa-bag-shopping";
  if (key.includes("cartera")) return "fa-wallet";
  if (key.includes("cosmetiquera")) return "fa-spray-can";
  if (key.includes("monedero")) return "fa-coins";
  if (key.includes("porta") && key.includes("celular")) return "fa-mobile-screen-button";
  return "fa-bag-shopping";
}

function paint(container, { categories, bundles, bestsellers, settings }) {
  const bannerSrcOrig = settings.banner_url || "https://placehold.co/1200x500/ffffff/FE81D4?text=Emprende+Con+Nosotros";
  const bannerSrc = optimizeSupabaseImageUrl(bannerSrcOrig, 1600, 700);
  const isLaunch2027 = settings.theme_2027_enabled !== false;

  container.innerHTML = `
    <div class="animate-fade-in max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-20 bg-gray-50">

      <div class="relative w-full min-h-[380px] md:h-[70vh] md:min-h-[520px] mt-6 ${isLaunch2027 ? "mb-8 md:mb-10" : "mb-12 md:mb-24"} rounded-3xl overflow-hidden shadow-2xl group">
        <div class="absolute inset-0 bg-gradient-to-r from-slate-950/85 via-slate-900/45 to-transparent z-10"></div>
        <img src="${escapeHtml(bannerSrc)}" width="1600" height="700" alt="Colección de bolsas artesanales del Bajío" fetchpriority="high" decoding="async" class="absolute inset-0 w-full h-full object-cover z-0 opacity-100 group-hover:scale-105 transition-transform duration-1000 ease-in-out" />
        <div class="relative z-20 flex items-center h-full max-w-3xl px-4 py-8 md:px-16 animate-fade-in-up">
          <div class="${isLaunch2027 ? "launch-2027-hero-card" : "glass-dark border-l-4 border-l-brand-salmon"} p-6 md:p-12 rounded-2xl max-w-xl">
            ${
              isLaunch2027
                ? `<div class="inline-flex items-center gap-2 launch-2027-pill px-3.5 py-1.5 rounded-full text-[11px] font-extrabold uppercase tracking-[0.18em] mb-5">
                    <span>✦</span><span>Estreno 2027 · Nueva Temporada</span>
                  </div>`
                : ""
            }
            <h1 class="text-3xl md:text-5xl font-display font-bold text-white mb-5 leading-tight">
              ${
                isLaunch2027
                  ? `Estrena tu negocio en <span class="launch-2027-gold">2027</span> con <span class="text-brand-pink">precios de fábrica</span>`
                  : `Inicia tu negocio hoy con <span class="text-brand-salmon">precios de fábrica</span>`
              }
            </h1>
            <p class="text-gray-200 mb-8 font-sans text-base md:text-lg leading-relaxed">
              ${
                isLaunch2027
                  ? "Nueva tienda en línea renovada: combina modelos de la misma línea para alcanzar mayoreo y surte tu negocio desde cualquier lugar de México."
                  : "Impulsa tu emprendimiento con los diseños más innovadores del Bajío."
              }
            </p>
            <div class="flex flex-wrap items-center gap-3">
              <button data-nav="/categoria/Todos" class="bg-brand-mexican hover:bg-white hover:text-brand-mexican text-white font-bold py-3.5 px-8 transition-all duration-300 uppercase text-sm tracking-widest rounded-full shadow-lg hover:shadow-xl hover:-translate-y-0.5">
                Descubrir Colección <i class="fa-solid fa-arrow-right ml-2"></i>
              </button>
              ${
                isLaunch2027
                  ? `<button data-nav="/categoria/Nuevos" class="bg-white/10 hover:bg-white/20 text-white border border-amber-200/40 font-bold py-3.5 px-6 transition-all duration-300 uppercase text-xs tracking-widest rounded-full">
                      Ver Novedades 2027
                    </button>`
                  : ""
              }
            </div>
          </div>
        </div>
      </div>

      ${
        isLaunch2027
          ? `
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-16 md:mb-20">
        <div class="bg-white border border-gray-100 rounded-2xl p-4 sm:p-5 flex items-center gap-3.5 shadow-sm">
          <span class="w-11 h-11 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center flex-shrink-0"><i class="fa-solid fa-tags text-lg"></i></span>
          <div>
            <p class="font-display font-bold text-gray-900 text-sm">Precios de fábrica</p>
            <p class="text-xs text-gray-500">Medio, mayoreo y súper</p>
          </div>
        </div>
        <div class="bg-white border border-gray-100 rounded-2xl p-4 sm:p-5 flex items-center gap-3.5 shadow-sm">
          <span class="w-11 h-11 rounded-xl bg-brand-pink-light/30 text-brand-mexican flex items-center justify-center flex-shrink-0"><i class="fa-solid fa-layer-group text-lg"></i></span>
          <div>
            <p class="font-display font-bold text-gray-900 text-sm">Mayoreo combinable</p>
            <p class="text-xs text-gray-500">Mezcla diseños de tu línea</p>
          </div>
        </div>
        <div class="bg-white border border-gray-100 rounded-2xl p-4 sm:p-5 flex items-center gap-3.5 shadow-sm">
          <span class="w-11 h-11 rounded-xl bg-blue-50 text-brand-blue-dark flex items-center justify-center flex-shrink-0"><i class="fa-solid fa-truck-fast text-lg"></i></span>
          <div>
            <p class="font-display font-bold text-gray-900 text-sm">Envíos a todo México</p>
            <p class="text-xs text-gray-500">Cotiza directo en carrito</p>
          </div>
        </div>
        <div class="bg-white border border-gray-100 rounded-2xl p-4 sm:p-5 flex items-center gap-3.5 shadow-sm">
          <span class="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center flex-shrink-0"><i class="fa-solid fa-mobile-screen-button text-lg"></i></span>
          <div>
            <p class="font-display font-bold text-gray-900 text-sm">Nueva App 2027</p>
            <p class="text-xs text-gray-500">Instálala en tu celular</p>
          </div>
        </div>
      </div>`
          : ""
      }

      <div class="glass p-6 md:p-16 text-center max-w-4xl mx-auto rounded-3xl mb-24 shadow-sm border-white/50 relative overflow-hidden">
        <div class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-brand-salmon via-brand-mexican to-brand-salmon"></div>
        <h2 class="text-3xl md:text-4xl font-display font-bold text-gray-900 mb-6 tracking-tight">Sobre Nuestra Tienda</h2>
        <p class="text-gray-600 leading-relaxed text-lg max-w-2xl mx-auto font-sans">
          Somos los principales distribuidores del Bajío. Nuestro objetivo es impulsar tu emprendimiento con productos de alta calidad,
          precios competitivos y paquetes diseñados especialmente para ayudarte a surtir tu negocio. Ofrecemos los diseños más
          innovadores en bolsas, mochilas, carteras, monederos y cosmetiqueras.
        </p>
      </div>

      ${
        bestsellers.length
          ? `
      <div class="mb-24">
        <h2 class="text-3xl md:text-4xl font-display font-bold text-center text-gray-900 mb-12 tracking-tight">Lo Más Vendido</h2>
        <div class="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 gap-4 md:gap-8">
          ${bestsellers.map((p) => productCardHtml(p)).join("")}
        </div>
      </div>`
          : ""
      }

      <div class="mb-24">
        <h2 class="text-3xl md:text-4xl font-display font-bold text-center text-gray-900 mb-12 tracking-tight">¿Qué buscas hoy?</h2>
        <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-6">
          ${categories
            .map(
              (cat) => `
            <div data-nav="/categoria/${encodeURIComponent(cat.name)}"
              class="aspect-square bg-white border border-gray-100 rounded-2xl flex flex-col items-center justify-center p-4 cursor-pointer transition-all duration-300 hover:shadow-xl hover:-translate-y-2 group relative overflow-hidden">
              <div class="absolute inset-0 bg-gradient-to-br from-brand-peach-light/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity"></div>
              <div class="w-16 h-16 rounded-full bg-brand-pink-light/30 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform duration-300">
                <i class="fa-solid ${categoryIconClass(cat.name)} text-2xl text-brand-mexican"></i>
              </div>
              <span class="font-display font-bold text-xs text-center uppercase tracking-widest text-gray-800 group-hover:text-brand-mexican z-10">${escapeHtml(cat.name)}</span>
            </div>`
            )
            .join("")}
        </div>
      </div>

      ${
        bundles.length
          ? `
      <div class="bg-gray-900 rounded-3xl py-16 px-6 md:px-12 mb-10 shadow-2xl relative overflow-hidden">
        <div class="absolute top-0 right-0 w-64 h-64 bg-brand-salmon rounded-full mix-blend-multiply filter blur-3xl opacity-20"></div>
        <div class="absolute bottom-0 left-0 w-64 h-64 bg-brand-mexican rounded-full mix-blend-multiply filter blur-3xl opacity-20"></div>
        <div class="max-w-6xl mx-auto relative z-10">
          <div class="text-center mb-12">
            <span class="bg-brand-mexican text-white px-4 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-widest shadow-md">Oferta Especial</span>
            <h2 class="text-3xl md:text-5xl font-display font-bold mt-6 text-white tracking-tight">Paquetes Emprendedores</h2>
            <p class="text-lg text-gray-300 mt-4 max-w-2xl mx-auto">La forma más fácil y económica de surtir tu primer inventario con precios por paquete.</p>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-8">
            ${bundles.map((b) => productCardHtml(b)).join("")}
          </div>
        </div>
      </div>`
          : ""
      }
    </div>
  `;

  bindNavLinks(container);
}

async function loadHomeDataLegacy() {
  const [
    categoriesData,
    { products: bundles },
    { products: bestsellers },
    settings,
  ] = await Promise.all([
    getCategories(),
    api.getProducts({ is_bundle: "true" }),
    api.getBestsellers(4),
    getSettings(),
  ]);

  return {
    categories: categoriesData.categories,
    bundles,
    bestsellers,
    settings,
  };
}

async function loadHomeData() {
  try {
    const data = await api.getHome();
    primeCategoriesCache(data);
    primeSettingsCache(data.settings);
    return {
      categories: data.categories || [],
      bundles: data.bundles || [],
      bestsellers: data.bestsellers || [],
      settings: data.settings || {},
    };
  } catch (err) {
    // Fallback automático si el backend todavía no expone /api/home (despliegue progresivo o mocks de pruebas).
    if (String(err?.message || "").includes("404") || typeof api.getHome !== "function") {
      return loadHomeDataLegacy();
    }
    throw err;
  }
}

export async function renderHome(container) {
  const token = currentRenderToken();
  const { data: cached, promise } = getCachedOrFetch("home", loadHomeData);

  if (cached) {
    // Ya visitamos Home antes (en esta sesión o una anterior): se pinta al instante
    // sin pantalla de "Cargando..." y se revalida en silencio en segundo plano.
    paint(container, cached);
  } else {
    container.innerHTML = `<div class="max-w-7xl mx-auto px-4 py-20 text-center text-xl text-gray-400">Cargando...</div>`;
  }

  try {
    const fresh = await promise;
    if (token !== currentRenderToken()) return;
    paint(container, fresh);
  } catch (err) {
    // Si ya mostramos contenido cacheado, evitamos reemplazar la página con una pantalla de error.
    if (!cached) throw err;
    console.warn("No se pudo revalidar la portada en segundo plano", err);
  }
}
