import { posAccessApi } from "../../api.js";

export function isPushSupported() {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function isStandalonePwa() {
  return (
    window.matchMedia?.("(display-mode: standalone)")?.matches ||
    window.navigator.standalone === true
  );
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function getSwRegistration() {
  if (!("serviceWorker" in navigator)) return null;
  const existing = await navigator.serviceWorker.getRegistration("/venta-local/");
  if (existing) return existing;
  const rootReg = await navigator.serviceWorker.getRegistration("/");
  if (rootReg) return rootReg;
  try {
    const swPath = window.location.pathname.startsWith("/venta-local") ? "/venta-local/sw.js" : "/sw.js";
    return await navigator.serviceWorker.register(swPath);
  } catch {
    return await navigator.serviceWorker.ready;
  }
}

export async function getCurrentPushState() {
  if (!isPushSupported()) {
    return { supported: false, subscribed: false, permission: "unsupported" };
  }
  try {
    const reg = await getSwRegistration();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    return {
      supported: true,
      subscribed: Boolean(sub),
      permission: Notification.permission,
      endpoint: sub?.endpoint || null,
    };
  } catch {
    return { supported: true, subscribed: false, permission: Notification.permission };
  }
}

export async function enablePosPushNotifications() {
  if (!isPushSupported()) {
    throw new Error("Tu navegador no soporta notificaciones Push. En iPhone, instala primero esta app en Pantalla de inicio.");
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Permiso de notificaciones denegado. Actívalo en los ajustes de tu navegador.");
  }

  const reg = await getSwRegistration();
  if (!reg) {
    throw new Error("No se pudo activar el Service Worker.");
  }
  await navigator.serviceWorker.ready;

  const { public_key } = await posAccessApi.getPushPublicKey();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(public_key),
    });
  }

  const ua = navigator.userAgent || "";
  const deviceLabel = /iPhone|iPad/i.test(ua)
    ? "iPhone / iPad"
    : /Android/i.test(ua)
      ? "Celular Android"
      : "Computadora";

  const res = await posAccessApi.subscribePush(sub.toJSON(), deviceLabel);
  return { subscription: sub, subscribedCount: res.subscribed_count };
}

export async function disablePosPushNotifications() {
  const reg = await getSwRegistration();
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (sub) {
    const endpoint = sub.endpoint;
    await sub.unsubscribe().catch(() => {});
    await posAccessApi.unsubscribePush(endpoint).catch(() => {});
  }
}
