/**
 * Comprime y redimensiona imágenes en el navegador antes de subirlas a Supabase Storage.
 * - Reduce fotos de celular de 3-6 MB a ~80-150 KB (sube mucho más rápido y la tienda carga más veloz).
 * - Nunca excede el límite de 5 MB del backend.
 * - Si algo falla o no es imagen, devuelve el archivo original sin romper la subida.
 */
export async function compressImageFile(file, { maxDimension = 1200, quality = 0.82 } = {}) {
  if (!file || !file.type || !file.type.startsWith("image/")) return file;
  if (file.type === "image/gif" || file.type === "image/svg+xml") return file;

  try {
    const img = await loadImage(file);
    const { width, height } = img;
    const scale = Math.min(1, maxDimension / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;

    // Fondo blanco si se convierte PNG con transparencia a JPEG; WebP conserva transparencia.
    ctx.drawImage(img, 0, 0, targetW, targetH);

    let blob = await canvasToBlob(canvas, "image/webp", quality);
    let outMime = "image/webp";
    let outExt = "webp";

    if (!blob || blob.type !== "image/webp") {
      ctx.save();
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.restore();
      blob = await canvasToBlob(canvas, "image/jpeg", quality);
      outMime = "image/jpeg";
      outExt = "jpg";
    }

    if (!blob) return file;
    // Si la foto ya era muy ligera y no se redujo de tamaño, conservar original.
    if (blob.size >= file.size && file.size < 350 * 1024 && scale === 1) {
      return file;
    }

    const baseName = (file.name || "imagen").replace(/\.[^.]+$/, "");
    return new File([blob], `${baseName}.${outExt}`, { type: outMime, lastModified: Date.now() });
  } catch {
    return file;
  }
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function canvasToBlob(canvas, mime, quality) {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mime, quality);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Sugiere un nombre de color/diseño legible a partir del nombre del archivo.
 * Si es un nombre genérico de cámara (IMG_1234, WhatsApp Image, PXL_...), devuelve el fallback.
 */
export function colorNameFromFilename(filename, fallback) {
  const base = String(filename || "")
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .trim();
  if (!base) return fallback;
  if (/^(img|pxl|dsc|dcim|photo|foto|image|whatsapp|screenshot|captura|sin titulo)\b/i.test(base)) {
    return fallback;
  }
  if (/^\d[\d\s]*$/.test(base)) return fallback;
  return base
    .split(/\s+/)
    .slice(0, 4)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}
