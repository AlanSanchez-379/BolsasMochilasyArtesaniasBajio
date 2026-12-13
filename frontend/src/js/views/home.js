import { api } from "../api.js";
import { productCardHtml } from "../components/productCard.js";
import { bindNavLinks } from "../dom.js";
import { currentRenderToken } from "../router.js";
import { getSettings, primeSettingsCache } from "../settingsCache.js";
import { getCategories, getCachedOrFetch, primeCategoriesCache } from "../catalogCache.js";
import { escapeHtml, optimizeSupabaseImageUrl } from "../html.js";
import { ADVISORS, SOCIAL_LINKS } from "../socialLinks.js";

const currencyFmt = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
  maximumFractionDigits: 0,
});

function categoryIconClass(name) {
  const key = name.toLowerCase();
  if (key.includes("mochila")) return "fa-bag-shopping";
  if (key.includes("cartera")) return "fa-wallet";
  if (key.includes("cosmetiquera")) return "fa-spray-can";
  if (key.includes("monedero")) return "fa-coins";
  if (key.includes("porta") && key.includes("celular")) return "fa-mobile-screen-button";
  return "fa-bag-shopping";
}

function heroSparklesHtml() {
  const dots = Array.from({ length: 14 }, (_, i) => {
    const left = 6 + ((i * 7 + (i % 3) * 5) % 88);
    const size = i % 3 === 0 ? 7 : 5;
    const duration = (6.5 + (i % 5) * 1.4).toFixed(1);
    const delay = -((i * 0.9) % 6.5).toFixed(1);
    const color = i % 3 === 0 ? "rgba(254, 129, 212, 0.85)" : "rgba(245, 215, 110, 0.88)";
    const glow = i % 3 === 0 ? "rgba(228, 0, 124, 0.55)" : "rgba(245, 215, 110, 0.65)";
    return `<span class="launch-sparkle" style="left:${left}%;width:${size}px;height:${size}px;background:${color};box-shadow:0 0 12px ${glow};animation-duration:${duration}s;animation-delay:${delay}s;"></span>`;
  }).join("");
  return `<div class="absolute inset-0 overflow-hidden pointer-events-none z-10" aria-hidden="true">${dots}</div>`;
}

function deriveSimulatorScenarios(bestsellers) {
  const sample = (bestsellers || []).find((p) => !p.is_bundle && Number(p.price_normal) > 0);
  const baseNormal = sample ? Number(sample.price_normal) : 150;
  const baseHalf = sample && Number(sample.price_half_wholesale) > 0 ? Number(sample.price_half_wholesale) : Math.round(baseNormal * 0.92);
  const baseWholesale = sample && Number(sample.price_wholesale) > 0 ? Number(sample.price_wholesale) : Math.round(baseNormal * 0.84);
  const baseSuper = sample && Number(sample.price_super_wholesale) > 0 ? Number(sample.price_super_wholesale) : Math.round(baseNormal * 0.78);

  // Precio sugerido de reventa típico (margen saludable del ~55%-65% sobre fábrica)
  const retailUnit = Math.max(Math.round((baseNormal * 1.65) / 5) * 5, baseNormal + 75);

  return [
    {
      id: "6",
      qty: 6,
      badge: "Inicio rápido",
      tier: "Medio Mayoreo",
      unitCost: baseHalf,
      retailUnit,
      tip: "Ideal para probar los modelos más pedidos con poca inversión.",
    },
    {
      id: "12",
      qty: 12,
      badge: "Más elegido",
      tier: "Mayoreo",
      unitCost: baseWholesale,
      retailUnit,
      tip: "El equilibrio perfecto para surtir redes sociales, catálogo o bazar.",
    },
    {
      id: "24",
      qty: 24,
      badge: "Máximo margen",
      tier: "Súper Mayoreo",
      unitCost: baseSuper,
      retailUnit,
      tip: "Mejor costo por pieza para tienda establecida o revendedores frecuentes.",
    },
  ];
}

function howToStartSectionHtml(isLaunch2027, scenarios) {
  const advisorUrl = ADVISORS[0]?.url || SOCIAL_LINKS.instagram;
  const defaultScenario = scenarios[1];
  const initInvest = defaultScenario.qty * defaultScenario.unitCost;
  const initRevenue = defaultScenario.qty * defaultScenario.retailUnit;
  const initProfit = Math.max(0, initRevenue - initInvest);

  const steps = [
    {
      num: "01",
      icon: "fa-layer-group",
      title: "Elige y combina modelos",
      desc: "Mezcla diseños y colores dentro de la misma línea para activar automáticamente precios de Medio Mayoreo, Mayoreo o Súper Mayoreo.",
    },
    {
      num: "02",
      icon: "fa-truck-fast",
      title: "Cotiza tu envío al instante",
      desc: "Agrega tus piezas al carrito, escribe tu Código Postal y conoce tu envío a todo México en segundos (o recoge en tienda en León, Gto.).",
    },
    {
      num: "03",
      icon: "fa-shield-halved",
      title: "Paga seguro y rastrea",
      desc: "Confirma tu pedido por SPEI, PayPal o Mercado Pago y consulta cada avance de tu envío desde la sección Mis Pedidos.",
    },
    {
      num: "04",
      icon: "fa-arrow-trend-up",
      title: "Recibe, exhibe y gana",
      desc: "Surtido listo para vender por WhatsApp, Facebook, Instagram, bazar o tienda física con alta rotación y excelente margen.",
    },
  ];

  return `
    <section id="como-emprender" class="scroll-mt-28 mb-20">
      <div class="rounded-3xl ${
        isLaunch2027
          ? "bg-gradient-to-br from-slate-950 via-[#1a1033] to-slate-950 text-white border border-amber-300/30 shadow-2xl"
          : "bg-white text-gray-900 border border-gray-100 shadow-lg"
      } p-6 sm:p-10 md:p-14 relative overflow-hidden">
        ${
          isLaunch2027
            ? `<div class="absolute -top-24 -right-24 w-80 h-80 rounded-full bg-brand-mexican/25 blur-3xl pointer-events-none"></div>
               <div class="absolute -bottom-24 -left-24 w-80 h-80 rounded-full bg-amber-400/15 blur-3xl pointer-events-none"></div>`
            : ""
        }

        <div class="relative z-10">
          <div class="text-center max-w-3xl mx-auto mb-12 reveal-2027">
            <span class="inline-flex items-center gap-2 ${
              isLaunch2027
                ? "launch-2027-pill"
                : "bg-brand-pink-light/40 text-brand-mexican border border-brand-pink/30"
            } px-4 py-1.5 rounded-full text-[11px] font-extrabold uppercase tracking-[0.18em] mb-4">
              <i class="fa-solid fa-rocket"></i> Guía Paso a Paso · Cómo Emprender
            </span>
            <h2 class="text-3xl sm:text-4xl md:text-5xl font-display font-bold tracking-tight ${
              isLaunch2027 ? "text-white" : "text-gray-900"
            }">
              ¿Cómo emprender tu negocio ${
                isLaunch2027 ? `<span class="launch-2027-gold">en 2027</span>` : "con nosotros"
              }?
            </h2>
            <p class="${
              isLaunch2027 ? "text-slate-300" : "text-gray-600"
            } mt-4 text-base sm:text-lg leading-relaxed font-sans">
              Empieza hoy sin complicaciones: surte directo de fábrica, combina modelos de tendencia y obtén asesoría real desde tu primer pedido.
            </p>
          </div>

          <!-- 4 pasos con línea conectora en escritorio -->
          <div class="relative mb-12">
            <div class="hidden lg:block absolute top-11 left-[12%] right-[12%] h-0.5 ${
              isLaunch2027
                ? "bg-gradient-to-r from-amber-300/20 via-brand-pink/60 to-amber-300/20"
                : "bg-gradient-to-r from-pink-100 via-brand-mexican/40 to-pink-100"
            }" aria-hidden="true"></div>

            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              ${steps
                .map(
                  (step, idx) => `
                <article class="launch-step-card reveal-2027 reveal-delay-${idx + 1} rounded-2xl p-6 relative ${
                    isLaunch2027
                      ? "bg-white/[0.06] border border-white/10 backdrop-blur-md"
                      : "bg-gray-50 border border-gray-100"
                  }">
                  <div class="flex items-center justify-between mb-5">
                    <span class="w-12 h-12 rounded-2xl ${
                      isLaunch2027
                        ? "bg-gradient-to-br from-brand-mexican to-pink-500 text-white shadow-lg shadow-pink-900/40"
                        : "bg-brand-pink-light/40 text-brand-mexican"
                    } flex items-center justify-center text-lg relative z-10">
                      <i class="fa-solid ${step.icon}"></i>
                    </span>
                    <span class="font-display font-black text-2xl ${
                      isLaunch2027 ? "text-amber-300/40" : "text-gray-200"
                    }">${step.num}</span>
                  </div>
                  <h3 class="font-display font-bold text-lg mb-2 ${
                    isLaunch2027 ? "text-white" : "text-gray-900"
                  }">${step.title}</h3>
                  <p class="text-sm leading-relaxed ${
                    isLaunch2027 ? "text-slate-300" : "text-gray-600"
                  }">${step.desc}</p>
                </article>`
                )
                .join("")}
            </div>
          </div>

          <!-- Simulador rápido de inversión y ganancia -->
          <div class="reveal-2027 rounded-2xl ${
            isLaunch2027
              ? "bg-white/[0.08] border border-amber-300/30"
              : "bg-pink-50/70 border border-pink-100"
          } p-5 sm:p-8">
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center">
              <div class="lg:col-span-5">
                <span class="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-widest ${
                  isLaunch2027 ? "text-amber-300" : "text-brand-mexican"
                } mb-2">
                  <i class="fa-solid fa-calculator"></i> Calcula tu potencial
                </span>
                <h3 class="font-display font-bold text-2xl ${
                  isLaunch2027 ? "text-white" : "text-gray-900"
                }">Simulador rápido de emprendimiento</h3>
                <p class="text-sm mt-2 ${
                  isLaunch2027 ? "text-slate-300" : "text-gray-600"
                }">Elige con cuántas piezas quieres iniciar y descubre el margen estimado de tu primera inversión:</p>

                <div class="flex flex-wrap gap-2 mt-4" role="tablist" aria-label="Niveles de inversión inicial">
                  ${scenarios
                    .map(
                      (s) => `
                    <button type="button" data-sim-qty="${s.id}" role="tab" aria-selected="${s.id === "12" ? "true" : "false"}"
                      class="sim-tier-btn px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all border ${
                        s.id === "12"
                          ? "bg-brand-mexican text-white border-brand-mexican shadow-md"
                          : isLaunch2027
                            ? "bg-white/10 text-slate-200 border-white/15 hover:bg-white/20"
                            : "bg-white text-gray-700 border-gray-200 hover:border-brand-mexican"
                      }">
                      ${s.qty} piezas · ${s.tier}
                    </button>`
                    )
                    .join("")}
                </div>
                <p data-sim-tip class="text-xs mt-3 ${
                  isLaunch2027 ? "text-amber-200/90" : "text-gray-600"
                }">${escapeHtml(defaultScenario.tip)}</p>
              </div>

              <div class="lg:col-span-7">
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
                  <div class="rounded-2xl p-4 ${
                    isLaunch2027 ? "bg-slate-900/75 border border-white/10" : "bg-white border border-gray-200"
                  }">
                    <p class="text-[11px] uppercase tracking-wider font-bold ${
                      isLaunch2027 ? "text-slate-400" : "text-gray-500"
                    }">Inversión estimada</p>
                    <p data-sim-invest class="text-2xl font-display font-extrabold mt-1 ${
                      isLaunch2027 ? "text-white" : "text-gray-900"
                    }">${currencyFmt.format(initInvest)}</p>
                    <p data-sim-unit class="text-xs mt-0.5 ${
                      isLaunch2027 ? "text-slate-400" : "text-gray-500"
                    }">~${currencyFmt.format(defaultScenario.unitCost)} c/u (${defaultScenario.qty} pzas)</p>
                  </div>
                  <div class="rounded-2xl p-4 ${
                    isLaunch2027 ? "bg-slate-900/75 border border-white/10" : "bg-white border border-gray-200"
                  }">
                    <p class="text-[11px] uppercase tracking-wider font-bold ${
                      isLaunch2027 ? "text-slate-400" : "text-gray-500"
                    }">Venta estimada</p>
                    <p data-sim-revenue class="text-2xl font-display font-extrabold mt-1 ${
                      isLaunch2027 ? "text-amber-300" : "text-brand-mexican"
                    }">${currencyFmt.format(initRevenue)}</p>
                    <p class="text-xs mt-0.5 ${
                      isLaunch2027 ? "text-slate-400" : "text-gray-500"
                    }">Sugerido ~${currencyFmt.format(defaultScenario.retailUnit)} c/u</p>
                  </div>
                  <div class="rounded-2xl p-4 ${
                    isLaunch2027
                      ? "bg-emerald-500/15 border border-emerald-400/35"
                      : "bg-emerald-50 border border-emerald-200"
                  }">
                    <p class="text-[11px] uppercase tracking-wider font-bold ${
                      isLaunch2027 ? "text-emerald-300" : "text-emerald-700"
                    }">Ganancia aprox.</p>
                    <p data-sim-profit class="text-2xl font-display font-extrabold mt-1 ${
                      isLaunch2027 ? "text-emerald-300" : "text-emerald-700"
                    }">+${currencyFmt.format(initProfit)}</p>
                    <p class="text-xs mt-0.5 ${
                      isLaunch2027 ? "text-emerald-200/80" : "text-emerald-700/80"
                    }">En tu primer surtido</p>
                  </div>
                </div>

                <div class="flex flex-wrap items-center gap-3">
                  <button data-nav="/categoria/Todos" class="launch-cta-shimmer bg-brand-mexican hover:bg-pink-600 text-white font-extrabold py-3.5 px-7 rounded-full uppercase text-xs sm:text-sm tracking-widest shadow-lg hover:shadow-xl hover:-translate-y-0.5 transition-all inline-flex items-center gap-2">
                    Armar mi primer pedido <i class="fa-solid fa-arrow-right"></i>
                  </button>
                  <a href="${escapeHtml(advisorUrl)}" target="_blank" rel="noopener noreferrer"
                    class="${
                      isLaunch2027
                        ? "bg-emerald-500 hover:bg-emerald-400 text-slate-950"
                        : "bg-emerald-600 hover:bg-emerald-700 text-white"
                    } font-extrabold py-3.5 px-6 rounded-full uppercase text-xs sm:text-sm tracking-wider shadow-md hover:-translate-y-0.5 transition-all inline-flex items-center gap-2">
                    <i class="fa-brands fa-whatsapp text-base"></i> Asesoría Gratis
                  </a>
                </div>
                <p class="text-[11px] mt-3 ${
                  isLaunch2027 ? "text-slate-400" : "text-gray-500"
                }">*Cálculo ilustrativo basado en precios promedio del catálogo; el total exacto depende de los modelos seleccionados.</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;
}

function initRevealAnimations(container) {
  const targets = Array.from(container.querySelectorAll(".reveal-2027"));
  if (!targets.length) return;

  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced || typeof IntersectionObserver === "undefined") {
    targets.forEach((el) => el.classList.add("is-visible"));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.08, rootMargin: "0px 0px -30px 0px" }
  );

  targets.forEach((el) => observer.observe(el));

  // Garantía: si el usuario ya está en viewport o en pantallas muy altas, asegurar visibilidad.
  setTimeout(() => {
    targets.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight + 60) {
        el.classList.add("is-visible");
      }
    });
  }, 150);
}

function bindSimulator(container, scenarios, isLaunch2027) {
  const map = Object.fromEntries(scenarios.map((s) => [s.id, s]));
  const buttons = container.querySelectorAll("[data-sim-qty]");
  const investEl = container.querySelector("[data-sim-invest]");
  const unitEl = container.querySelector("[data-sim-unit]");
  const revenueEl = container.querySelector("[data-sim-revenue]");
  const profitEl = container.querySelector("[data-sim-profit]");
  const tipEl = container.querySelector("[data-sim-tip]");

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const s = map[btn.dataset.simQty];
      if (!s) return;

      buttons.forEach((b) => {
        const active = b === btn;
        b.setAttribute("aria-selected", String(active));
        b.className = `sim-tier-btn px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all border ${
          active
            ? "bg-brand-mexican text-white border-brand-mexican shadow-md"
            : isLaunch2027
              ? "bg-white/10 text-slate-200 border-white/15 hover:bg-white/20"
              : "bg-white text-gray-700 border-gray-200 hover:border-brand-mexican"
        }`;
      });

      const invest = s.qty * s.unitCost;
      const revenue = s.qty * s.retailUnit;
      const profit = Math.max(0, revenue - invest);

      if (investEl) investEl.textContent = currencyFmt.format(invest);
      if (unitEl) unitEl.textContent = `~${currencyFmt.format(s.unitCost)} c/u (${s.qty} pzas)`;
      if (revenueEl) revenueEl.textContent = currencyFmt.format(revenue);
      if (profitEl) profitEl.textContent = `+${currencyFmt.format(profit)}`;
      if (tipEl) tipEl.textContent = s.tip;
    });
  });
}

function consumePendingSectionScroll() {
  let targetId = null;
  try {
    targetId = sessionStorage.getItem("bmab_scroll_section");
    if (targetId) sessionStorage.removeItem("bmab_scroll_section");
  } catch (_) {}
  if (!targetId) return;
  requestAnimationFrame(() => {
    const el = document.getElementById(targetId);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

function paint(container, { categories, bundles, bestsellers, settings }) {
  const bannerSrcOrig = settings.banner_url || "https://placehold.co/1200x500/ffffff/FE81D4?text=Emprende+Con+Nosotros";
  const bannerSrc = optimizeSupabaseImageUrl(bannerSrcOrig, 1600, 700);
  const isLaunch2027 = settings.theme_2027_enabled !== false;
  const scenarios = deriveSimulatorScenarios(bestsellers);

  container.innerHTML = `
    <div class="animate-fade-in max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-20 bg-gray-50">

      <!-- Hero Gran Estreno 2027 -->
      <section class="relative w-full min-h-[430px] md:min-h-[540px] mt-6 ${isLaunch2027 ? "mb-8 md:mb-10" : "mb-12 md:mb-20"} rounded-3xl overflow-hidden shadow-2xl group">
        <div class="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-900/55 to-slate-950/35 z-10"></div>
        <img src="${escapeHtml(bannerSrc)}" width="1600" height="700" alt="Colección de bolsas artesanales del Bajío" fetchpriority="high" decoding="async" class="absolute inset-0 w-full h-full object-cover z-0 opacity-100 group-hover:scale-105 transition-transform duration-1000 ease-in-out" />
        ${isLaunch2027 ? heroSparklesHtml() : ""}

        <div class="relative z-20 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-8 h-full px-4 py-8 sm:px-8 md:px-14 md:py-12 animate-fade-in-up">
          <div class="${isLaunch2027 ? "launch-2027-hero-card" : "glass-dark border-l-4 border-l-brand-salmon"} p-6 sm:p-8 md:p-11 rounded-2xl max-w-2xl">
            ${
              isLaunch2027
                ? `<div class="inline-flex items-center gap-2 launch-2027-pill px-4 py-1.5 rounded-full text-[11px] font-extrabold uppercase tracking-[0.18em] mb-5">
                    <i class="fa-solid fa-wand-magic-sparkles"></i>
                    <span>Gran Estreno 2027 · Edición Enero</span>
                  </div>`
                : ""
            }
            <h1 class="text-3xl sm:text-4xl md:text-5xl font-display font-bold text-white mb-5 leading-[1.12]">
              ${
                isLaunch2027
                  ? `Estrena nuestra nueva web <span class="launch-2027-gold">2027</span> y emprende a <span class="text-brand-pink">precios de fábrica</span>`
                  : `Inicia tu negocio hoy con <span class="text-brand-salmon">precios de fábrica</span>`
              }
            </h1>
            <p class="text-slate-200 mb-7 font-sans text-base md:text-lg leading-relaxed">
              ${
                isLaunch2027
                  ? "Nueva tienda en línea renovada: combina modelos de la misma línea para activar mayoreo, cotiza tu envío al momento y surte tu negocio desde cualquier lugar de México."
                  : "Impulsa tu emprendimiento con los diseños más innovadores del Bajío."
              }
            </p>
            <div class="flex flex-wrap items-center gap-3">
              <button data-nav="/categoria/Todos" class="launch-cta-shimmer bg-brand-mexican hover:bg-white hover:text-brand-mexican text-white font-extrabold py-3.5 px-7 transition-all duration-300 uppercase text-xs sm:text-sm tracking-widest rounded-full shadow-lg hover:shadow-xl hover:-translate-y-0.5 inline-flex items-center gap-2">
                Explorar Catálogo <i class="fa-solid fa-arrow-right"></i>
              </button>
              <button type="button" data-hero-scroll="como-emprender" class="bg-amber-300/95 hover:bg-amber-200 text-slate-950 font-extrabold py-3.5 px-6 transition-all duration-300 uppercase text-xs sm:text-sm tracking-wider rounded-full shadow-md hover:-translate-y-0.5 inline-flex items-center gap-2">
                <i class="fa-solid fa-rocket"></i> Cómo Emprender
              </button>
              ${
                isLaunch2027
                  ? `<button data-nav="/categoria/Ofertas" class="bg-white/10 hover:bg-white/20 text-white border border-amber-200/40 font-bold py-3.5 px-5 transition-all duration-300 uppercase text-xs tracking-widest rounded-full">
                      Ver Ofertas
                    </button>`
                  : ""
              }
            </div>
          </div>

          ${
            isLaunch2027
              ? `
          <div class="hidden xl:flex flex-col gap-4 launch-2027-side-card launch-float-slow rounded-2xl p-6 w-80 flex-shrink-0 text-white">
            <div class="flex items-center justify-between border-b border-white/10 pb-3">
              <span class="text-xs font-extrabold uppercase tracking-[0.16em] text-amber-300">✦ Novedad 2027</span>
              <span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-400/20 text-emerald-300 border border-emerald-400/30">En línea</span>
            </div>
            <ul class="space-y-3 text-sm text-slate-200">
              <li class="flex items-start gap-2.5">
                <i class="fa-solid fa-bolt text-amber-300 mt-1"></i>
                <span><strong class="text-white">Mayoreo automático:</strong> combina diseños de tu línea directo en carrito.</span>
              </li>
              <li class="flex items-start gap-2.5">
                <i class="fa-solid fa-truck-fast text-brand-pink mt-1"></i>
                <span><strong class="text-white">Envío inmediato:</strong> cotiza a todo México con tu Código Postal.</span>
              </li>
              <li class="flex items-start gap-2.5">
                <i class="fa-solid fa-mobile-screen-button text-emerald-300 mt-1"></i>
                <span><strong class="text-white">Nueva App 2027:</strong> instálala en tu celular para surtir más rápido.</span>
              </li>
            </ul>
            <button data-nav="/categoria/Nuevos" class="mt-1 w-full bg-white/15 hover:bg-white hover:text-slate-950 text-white border border-amber-200/40 font-bold py-2.5 px-4 rounded-xl text-xs uppercase tracking-widest transition-all inline-flex items-center justify-center gap-2">
              Ver Novedades 2027 <i class="fa-solid fa-arrow-right"></i>
            </button>
          </div>`
              : ""
          }
        </div>
      </section>

      <!-- Barra de beneficios animados -->
      ${
        isLaunch2027
          ? `
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-16">
        <div class="launch-card-hover reveal-2027 reveal-delay-1 bg-white border border-gray-100 rounded-2xl p-4 sm:p-5 flex items-center gap-3.5 shadow-sm">
          <span class="w-11 h-11 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center flex-shrink-0"><i class="fa-solid fa-tags text-lg"></i></span>
          <div>
            <p class="font-display font-bold text-gray-900 text-sm">Precios de fábrica</p>
            <p class="text-xs text-gray-500">Medio, mayoreo y súper</p>
          </div>
        </div>
        <div class="launch-card-hover reveal-2027 reveal-delay-2 bg-white border border-gray-100 rounded-2xl p-4 sm:p-5 flex items-center gap-3.5 shadow-sm">
          <span class="w-11 h-11 rounded-xl bg-brand-pink-light/30 text-brand-mexican flex items-center justify-center flex-shrink-0"><i class="fa-solid fa-layer-group text-lg"></i></span>
          <div>
            <p class="font-display font-bold text-gray-900 text-sm">Mayoreo combinable</p>
            <p class="text-xs text-gray-500">Mezcla diseños de tu línea</p>
          </div>
        </div>
        <div class="launch-card-hover reveal-2027 reveal-delay-3 bg-white border border-gray-100 rounded-2xl p-4 sm:p-5 flex items-center gap-3.5 shadow-sm">
          <span class="w-11 h-11 rounded-xl bg-blue-50 text-brand-blue-dark flex items-center justify-center flex-shrink-0"><i class="fa-solid fa-truck-fast text-lg"></i></span>
          <div>
            <p class="font-display font-bold text-gray-900 text-sm">Envíos a todo México</p>
            <p class="text-xs text-gray-500">Cotiza directo en carrito</p>
          </div>
        </div>
        <div class="launch-card-hover reveal-2027 reveal-delay-4 bg-white border border-gray-100 rounded-2xl p-4 sm:p-5 flex items-center gap-3.5 shadow-sm">
          <span class="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center flex-shrink-0"><i class="fa-solid fa-mobile-screen-button text-lg"></i></span>
          <div>
            <p class="font-display font-bold text-gray-900 text-sm">Nueva App 2027</p>
            <p class="text-xs text-gray-500">Instálala en tu celular</p>
          </div>
        </div>
      </div>`
          : ""
      }

      <!-- Lo Más Vendido (prioridad comercial arriba) -->
      ${
        bestsellers.length
          ? `
      <section class="mb-20 reveal-2027">
        <div class="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-10">
          <div>
            ${
              isLaunch2027
                ? `<span class="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.16em] text-amber-600 mb-2">
                    <i class="fa-solid fa-star"></i> Los favoritos para vender hoy
                  </span>`
                : ""
            }
            <h2 class="text-3xl md:text-4xl font-display font-bold text-gray-900 tracking-tight">Lo Más Vendido</h2>
          </div>
          <button data-nav="/categoria/Todos" class="self-start sm:self-auto text-sm font-bold text-brand-mexican hover:text-gray-900 transition-colors inline-flex items-center gap-2 uppercase tracking-wider">
            Ver todo el catálogo <i class="fa-solid fa-arrow-right"></i>
          </button>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 gap-4 md:gap-8">
          ${bestsellers.map((p) => productCardHtml(p)).join("")}
        </div>
      </section>`
          : ""
      }

      <!-- Categorías -->
      <section class="mb-20 reveal-2027">
        <div class="text-center mb-10">
          <span class="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.16em] text-brand-mexican mb-2">
            <i class="fa-solid fa-bag-shopping"></i> Compra por línea
          </span>
          <h2 class="text-3xl md:text-4xl font-display font-bold text-gray-900 tracking-tight">¿Qué buscas hoy?</h2>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-5 sm:gap-6">
          ${categories
            .map(
              (cat, idx) => `
            <div data-nav="/categoria/${encodeURIComponent(cat.name)}"
              class="launch-card-hover reveal-2027 reveal-delay-${(idx % 4) + 1} aspect-square bg-white border border-gray-100 rounded-2xl flex flex-col items-center justify-center p-4 cursor-pointer group relative overflow-hidden">
              <div class="absolute inset-0 bg-gradient-to-br from-brand-peach-light/25 to-transparent opacity-0 group-hover:opacity-100 transition-opacity"></div>
              <div class="w-16 h-16 rounded-full bg-brand-pink-light/30 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform duration-300">
                <i class="fa-solid ${categoryIconClass(cat.name)} text-2xl text-brand-mexican"></i>
              </div>
              <span class="font-display font-bold text-xs text-center uppercase tracking-widest text-gray-800 group-hover:text-brand-mexican z-10">${escapeHtml(cat.name)}</span>
            </div>`
            )
            .join("")}
        </div>
      </section>

      <!-- Sección dedicada: Cómo Emprender -->
      ${howToStartSectionHtml(isLaunch2027, scenarios)}

      <!-- Paquetes Emprendedores -->
      ${
        bundles.length
          ? `
      <section class="reveal-2027 bg-gradient-to-br from-slate-950 via-gray-900 to-slate-950 border border-amber-300/25 rounded-3xl py-16 px-6 md:px-12 mb-20 shadow-2xl relative overflow-hidden">
        <div class="absolute top-0 right-0 w-72 h-72 bg-brand-salmon rounded-full mix-blend-screen filter blur-3xl opacity-15 pointer-events-none"></div>
        <div class="absolute bottom-0 left-0 w-72 h-72 bg-amber-400 rounded-full mix-blend-screen filter blur-3xl opacity-15 pointer-events-none"></div>
        <div class="max-w-6xl mx-auto relative z-10">
          <div class="text-center mb-12">
            <span class="launch-2027-pill px-4 py-1.5 rounded-full text-[11px] font-extrabold uppercase tracking-widest shadow-md inline-flex items-center gap-1.5">
              <i class="fa-solid fa-star"></i> Oferta Especial para Emprender
            </span>
            <h2 class="text-3xl md:text-5xl font-display font-bold mt-6 text-white tracking-tight">Paquetes Emprendedores</h2>
            <p class="text-lg text-gray-300 mt-4 max-w-2xl mx-auto">La forma más fácil y económica de surtir tu primer inventario con precios por paquete.</p>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-8">
            ${bundles.map((b) => productCardHtml(b)).join("")}
          </div>
        </div>
      </section>`
          : ""
      }

      <!-- Sobre Nuestra Tienda -->
      <section class="reveal-2027 glass p-6 md:p-14 text-center max-w-4xl mx-auto rounded-3xl shadow-sm border-white/60 relative overflow-hidden">
        <div class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-amber-300 via-brand-mexican to-amber-300"></div>
        <h2 class="text-3xl md:text-4xl font-display font-bold text-gray-900 mb-5 tracking-tight">Sobre Nuestra Tienda</h2>
        <p class="text-gray-600 leading-relaxed text-base md:text-lg max-w-2xl mx-auto font-sans">
          Somos los principales distribuidores del Bajío en León, Guanajuato. Nuestro objetivo es impulsar tu emprendimiento con productos de alta calidad,
          precios competitivos y paquetes diseñados especialmente para ayudarte a surtir tu negocio con bolsas, mochilas, carteras, monederos y cosmetiqueras.
        </p>
        <div class="mt-7 flex flex-wrap items-center justify-center gap-4">
          <a href="${SOCIAL_LINKS.location}" target="_blank" rel="noopener noreferrer"
            class="inline-flex items-center gap-2 text-sm font-bold text-brand-mexican hover:text-gray-900 transition-colors">
            <i class="fa-solid fa-location-dot"></i> Visitar tienda física en León, Gto.
          </a>
        </div>
      </section>
    </div>
  `;

  bindNavLinks(container);
  container.querySelectorAll("[data-hero-scroll]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = document.getElementById(btn.dataset.heroScroll);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
  bindSimulator(container, scenarios, isLaunch2027);
  initRevealAnimations(container);
  consumePendingSectionScroll();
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
