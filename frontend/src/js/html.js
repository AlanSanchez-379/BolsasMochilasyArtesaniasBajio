export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[char]));
}

export function optimizeSupabaseImageUrl(url) {
  if (!url || typeof url !== "string") return url;
  // Supabase Image Transformations (/render/image/public/) requiere plan Pro y devuelve
  // HTTP 403 en plan gratuito. Usamos siempre la URL pública directa (/object/public/).
  if (url.includes("/render/image/public/")) {
    return url.replace("/render/image/public/", "/object/public/").split("?")[0];
  }
  return url;
}
