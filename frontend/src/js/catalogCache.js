import { api } from "./api.js";

const STORAGE_PREFIX = "bmab_swr_v1:";
const MAX_STALE_MS = 24 * 60 * 60 * 1000;

function readStorage(key) {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || parsed.data === undefined) return null;
    if (Date.now() - (parsed.ts || 0) > MAX_STALE_MS) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

function writeStorage(key, data) {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    // Modo privado o cuota excedida: degradar silenciosamente a memoria.
  }
}

// Categorías y subcategorías casi no cambian: se piden una sola vez por sesión y se
// comparten entre Navbar, Home, Categoría y el admin, en vez de que cada vista repita
// el mismo fetch.
let categoriesPromise = null;

export function getCategories() {
  if (!categoriesPromise) {
    categoriesPromise = api
      .getCategories()
      .then((res) => {
        writeStorage("categories", res);
        return res;
      })
      .catch((error) => {
        categoriesPromise = null;
        throw error;
      });
  }
  return categoriesPromise;
}

export function primeCategoriesCache(data) {
  if (!data || !Array.isArray(data.categories)) return;
  categoriesPromise = Promise.resolve(data);
  writeStorage("categories", data);
}

export function invalidateCategoriesCache() {
  categoriesPromise = null;
  try {
    localStorage.removeItem(`${STORAGE_PREFIX}categories`);
  } catch {
    // ignorar
  }
}

// Stale-while-revalidate con persistencia en localStorage: si ya hay una respuesta
// previa para `key` (en memoria o de una visita anterior), la devuelve al instante
// para pintar sin pantalla de "Cargando..." mientras revalida en segundo plano.
const lastKnown = new Map();

export function getCachedOrFetch(key, fetcher) {
  let data = lastKnown.has(key) ? lastKnown.get(key) : null;
  if (data === null) {
    const stored = readStorage(key);
    if (stored !== null) {
      data = stored;
      lastKnown.set(key, stored);
    }
  }
  const promise = fetcher().then((result) => {
    lastKnown.set(key, result);
    writeStorage(key, result);
    return result;
  });
  return { data, promise };
}
