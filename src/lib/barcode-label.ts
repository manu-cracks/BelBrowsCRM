/**
 * Generador estándar Code 128B (100% escaneable por lectores láser/CCD USB)
 * + renderizador de Etiqueta Térmica de Producto (Bel Brows) en PNG alta nitidez.
 */

// Patrones oficiales Code 128 (0..106), cada dígito indica ancho en módulos (barra/espacio alternados)
const CODE128_PATTERNS: string[] = [
  "212222","222122","222221","121223","121322","131222","122213","122312","132212","221213",
  "221312","231212","112232","122132","122231","113222","123122","123221","223211","221132",
  "221231","213212","223112","312131","311222","321122","321221","312212","322112","322211",
  "212123","212321","232121","111323","131123","131321","112313","132113","132311","211313",
  "231113","231311","112133","112331","132131","113123","113321","133121","313121","211331",
  "231131","213113","213311","213131","311123","311321","331121","312113","312311","332111",
  "314111","221411","431111","111224","111422","121124","121421","141122","141221","112214",
  "112412","122114","122411","142112","142211","241211","221114","413111","241112","134111",
  "111242","121142","121241","114212","124112","124211","411212","421112","421211","212141",
  "214121","412121","111143","111341","131141","114113","114311","411113","411311","113141",
  "114131","311141","411131","211412","211214","211232","2331112",
];

function encodeCode128B(rawText: string): number[] {
  // Limpiar a ASCII imprimible 32..126
  const clean = rawText
    .replace(/[^\x20-\x7E]/g, "")
    .trim()
    .slice(0, 32);
  const text = clean || "BELBROWS";

  const codes: number[] = [104]; // Start Code B
  let checksum = 104;
  for (let i = 0; i < text.length; i++) {
    const val = text.charCodeAt(i) - 32;
    codes.push(val);
    checksum += val * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(106); // Stop

  const modules: number[] = [];
  for (const code of codes) {
    const pat = CODE128_PATTERNS[code];
    if (!pat) continue;
    for (let i = 0; i < pat.length; i++) {
      const width = Number(pat[i]);
      const isBar = i % 2 === 0 ? 1 : 0;
      for (let w = 0; w < width; w++) {
        modules.push(isBar);
      }
    }
  }
  return modules;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function renderProductBarcodeLabelDataUrl(input: {
  name: string;
  barcode: string;
  priceLabel: string;
  category?: string;
}): Promise<string> {
  // Proporción estándar etiqueta térmica 50mm x 30mm en alta nitidez (600x360 px)
  const W = 600;
  const H = 360;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  // Fondo blanco puro para impresión térmica nítida
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // Marco fino sutil
  ctx.strokeStyle = "#d4d4d4";
  ctx.lineWidth = 2;
  ctx.strokeRect(8, 8, W - 16, H - 16);

  // Cabecera compacta: logo pequeñito + "BEL BROWS"
  const logoImg = await loadImage("/images/belbrows-logo-plum.png");
  const headerY = 22;
  if (logoImg) {
    const logoH = 34;
    const logoW = Math.round((logoImg.width / logoImg.height) * logoH);
    ctx.drawImage(logoImg, 24, headerY, logoW, logoH);
    ctx.fillStyle = "#1c1917";
    ctx.font = "700 18px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("BEL BROWS", 24 + logoW + 10, headerY + 24);
  } else {
    ctx.fillStyle = "#1c1917";
    ctx.font = "700 18px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("BEL BROWS", 24, headerY + 24);
  }

  // Precio grande en la esquina superior derecha
  ctx.fillStyle = "#000000";
  ctx.font = "800 34px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(input.priceLabel, W - 24, headerY + 28);

  // Línea divisora fina
  ctx.strokeStyle = "#e5e5e5";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(22, 68);
  ctx.lineTo(W - 22, 68);
  ctx.stroke();

  // Nombre del producto (centrado, auto-ajuste de tamaño)
  const cleanName = input.name.trim().slice(0, 52);
  ctx.fillStyle = "#111111";
  ctx.textAlign = "center";
  let fontSize = 24;
  while (fontSize > 16) {
    ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
    if (ctx.measureText(cleanName).width <= W - 52) break;
    fontSize -= 1;
  }
  ctx.fillText(cleanName, W / 2, 108);

  // Código de barras Code 128B real (centrado con quiet zones obligatorias)
  const codeText = (input.barcode || "").trim() || "BELBROWS";
  const modules = encodeCode128B(codeText);
  const quietModules = 10;
  const totalModules = modules.length + quietModules * 2;
  const maxBarW = W - 64;
  const modW = Math.max(1.6, Math.floor((maxBarW / totalModules) * 10) / 10);
  const barTotalW = modules.length * modW;
  const startX = Math.round((W - barTotalW) / 2);
  const barY = 132;
  const barH = 152;

  ctx.fillStyle = "#000000";
  for (let i = 0; i < modules.length; i++) {
    if (modules[i] === 1) {
      ctx.fillRect(startX + i * modW, barY, Math.ceil(modW), barH);
    }
  }

  // Texto legible del código de barras debajo
  ctx.fillStyle = "#111111";
  ctx.font = '600 22px ui-monospace, "Cascadia Code", "Courier New", monospace';
  ctx.textAlign = "center";
  ctx.fillText(codeText, W / 2, barY + barH + 34);

  return canvas.toDataURL("image/png", 1.0);
}
