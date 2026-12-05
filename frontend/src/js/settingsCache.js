import { api } from "./api.js";

const STORAGE_KEY = "bmab_settings_v1";
const MAX_STALE_MS = 24 * 60 * 60 * 1000;

let cache = null;
let inFlight = null;

function readStoredSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !parsed.data) return null;
    if (Date.now() - (parsed.ts || 0) > MAX_STALE_MS) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

function writeStoredSettings(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    // Modo privado o cuota llena: seguimos solo en memoria.
  }
}

export function getCachedSettingsSync() {
  return cache || readStoredSettings();
}

export function primeSettingsCache(data) {
  if (!data || typeof data !== "object") return;
  cache = data;
  writeStoredSettings(data);
}

export function getSettings() {
  if (cache) return Promise.resolve(cache);
  if (!inFlight) {
    inFlight = api
      .getSettings()
      .then((data) => {
        primeSettingsCache(data);
        return data;
      })
      .finally(() => {
        inFlight = null;
      });
  }
  return inFlight;
}

export function invalidateSettingsCache() {
  cache = null;
  inFlight = null;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignorar
  }
}
