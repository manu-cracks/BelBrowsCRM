/**
 * Comprime cualquier imagen del usuario (PC o cámara móvil) en el navegador
 * a un cuadrado limpio 400x400 px en formato WebP (~15-30 KB) antes de subir a R2.
 */
export async function compressProductImageToWebp(file: File, size = 400): Promise<{
  blob: Blob;
  previewUrl: string;
  kb: number;
}> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("No se pudo leer la imagen seleccionada."));
      el.src = objectUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas no disponible.");

    // Fondo blanco suave por si la imagen trae transparencia
    ctx.fillStyle = "#fffdfb";
    ctx.fillRect(0, 0, size, size);

    // Recorte centrado tipo object-cover
    const minSide = Math.min(img.width, img.height);
    const sx = Math.round((img.width - minSide) / 2);
    const sy = Math.round((img.height - minSide) / 2);
    ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("No se pudo comprimir la imagen."))),
        "image/webp",
        0.8
      );
    });

    const previewUrl = canvas.toDataURL("image/webp", 0.8);
    return {
      blob,
      previewUrl,
      kb: Math.max(1, Math.round(blob.size / 1024)),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
