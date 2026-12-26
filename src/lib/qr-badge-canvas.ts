/**
 * Genera el Fotocheck QR completo (831x1248 PNG) componiendo las capas oficiales
 * provistas por el cliente (Blush Watercolor & Golden Petals) + datos dinámicos
 * y código QR único por cada especialista.
 */

export interface BadgeRenderInput {
  fullName: string;
  specialty: string;
  qrCode: string;
  footerText?: string;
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

function drawGoldDividerSprig(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  y: number,
  flipX = false
) {
  ctx.save();
  // Líneas laterales doradas con desvanecimiento hacia los bordes
  const leftGrad = ctx.createLinearGradient(centerX - 245, y, centerX - 78, y);
  leftGrad.addColorStop(0, "rgba(185, 145, 83, 0)");
  leftGrad.addColorStop(0.25, "rgba(185, 145, 83, 0.85)");
  leftGrad.addColorStop(1, "rgba(185, 145, 83, 0.95)");
  ctx.strokeStyle = leftGrad;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(centerX - 245, y);
  ctx.lineTo(centerX - 78, y);
  ctx.stroke();

  const rightGrad = ctx.createLinearGradient(centerX + 78, y, centerX + 245, y);
  rightGrad.addColorStop(0, "rgba(185, 145, 83, 0.95)");
  rightGrad.addColorStop(0.75, "rgba(185, 145, 83, 0.85)");
  rightGrad.addColorStop(1, "rgba(185, 145, 83, 0)");
  ctx.strokeStyle = rightGrad;
  ctx.beginPath();
  ctx.moveTo(centerX + 78, y);
  ctx.lineTo(centerX + 245, y);
  ctx.stroke();

  // Ramita botánica dorada central
  ctx.translate(centerX, y);
  if (flipX) ctx.scale(-1, 1);
  ctx.strokeStyle = "#b99153";
  ctx.lineWidth = 1.8;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.beginPath();
  ctx.moveTo(-58, 4);
  ctx.quadraticCurveTo(-5, -6, 56, 2);
  ctx.stroke();

  const leaves: Array<[number, number, number, number]> = [
    [-34, 0, -0.78, 22],
    [-10, -2, -0.62, 24],
    [14, -2, -0.52, 22],
    [-20, 2, 0.72, 19],
    [6, 1, 0.66, 20],
    [32, 0, 0.45, 18],
  ];
  for (const [lx, ly, rot, len] of leaves) {
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(len * 0.5, -len * 0.38, len, 0);
    ctx.quadraticCurveTo(len * 0.5, len * 0.38, 0, 0);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

export async function renderFullQrBadgeDataUrl(input: BadgeRenderInput): Promise<string> {
  const W = 831;
  const H = 1248;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  // Cargar las 3 capas oficiales exactas (831x1248) en paralelo
  const [bgImg, frameImg, headerImg] = await Promise.all([
    loadImage("/images/badge-bg-blush.jpg"),
    loadImage("/images/badge-frame-gold.png"),
    loadImage("/images/badge-header-logo.png"),
  ]);

  // 1. Fondo Blush Watercolor con ranura superior
  if (bgImg) {
    ctx.drawImage(bgImg, 0, 0, W, H);
  } else {
    ctx.fillStyle = "#fdf8f4";
    ctx.fillRect(0, 0, W, H);
  }

  // 2. Marco doble dorado + ramas doradas + motitas
  if (frameImg) {
    ctx.drawImage(frameImg, 0, 0, W, H);
  }

  // 3. Logo Bel Brows dorado + título FOTOCHECK QR ASISTENCIA
  if (headerImg) {
    ctx.drawImage(headerImg, 0, 0, W, H);
  }

  // 4. Bloque central: Divisores dorados + Nombre dinámico de la especialista
  drawGoldDividerSprig(ctx, W / 2, 504, false);

  const cleanName = input.fullName.replace(/\s*\([^)]*\)\s*/g, "").trim().toUpperCase();
  const words = cleanName.split(/\s+/).filter(Boolean);
  let line1 = cleanName;
  let line2 = "";
  if (words.length >= 2) {
    const mid = Math.ceil(words.length / 2);
    line1 = words.slice(0, mid).join(" ");
    line2 = words.slice(mid).join(" ");
  }

  ctx.fillStyle = "#4d321c";
  ctx.textAlign = "center";

  const fitFontSize = (txt: string, maxW: number, startSize: number) => {
    let size = startSize;
    while (size > 30) {
      ctx.font = `700 ${size}px Georgia, "Times New Roman", serif`;
      if (ctx.measureText(txt).width <= maxW) break;
      size -= 2;
    }
    return size;
  };

  if (line2) {
    const f1 = fitFontSize(line1, 590, 50);
    const f2 = fitFontSize(line2, 590, 50);
    const finalSize = Math.min(f1, f2);
    ctx.font = `700 ${finalSize}px Georgia, "Times New Roman", serif`;
    ctx.fillText(line1, W / 2, 574);
    ctx.fillText(line2, W / 2, 574 + finalSize + 8);
  } else {
    const f1 = fitFontSize(line1, 590, 54);
    ctx.font = `700 ${f1}px Georgia, "Times New Roman", serif`;
    ctx.fillText(line1, W / 2, 596);
  }

  drawGoldDividerSprig(ctx, W / 2, 660, true);

  // 5. Código QR único de cada especialista + marco blanco + 4 esquinas doradas L
  const qrBoxSize = 336;
  const qrBoxX = Math.round((W - qrBoxSize) / 2);
  const qrBoxY = 706;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);

  const cornerLen = 40;
  const pad = 16;
  ctx.strokeStyle = "#b58b4c";
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  // Esquina superior izquierda
  ctx.moveTo(qrBoxX - pad, qrBoxY - pad + cornerLen);
  ctx.lineTo(qrBoxX - pad, qrBoxY - pad);
  ctx.lineTo(qrBoxX - pad + cornerLen, qrBoxY - pad);
  // Esquina superior derecha
  ctx.moveTo(qrBoxX + qrBoxSize + pad - cornerLen, qrBoxY - pad);
  ctx.lineTo(qrBoxX + qrBoxSize + pad, qrBoxY - pad);
  ctx.lineTo(qrBoxX + qrBoxSize + pad, qrBoxY - pad + cornerLen);
  // Esquina inferior izquierda
  ctx.moveTo(qrBoxX - pad, qrBoxY + qrBoxSize + pad - cornerLen);
  ctx.lineTo(qrBoxX - pad, qrBoxY + qrBoxSize + pad);
  ctx.lineTo(qrBoxX - pad + cornerLen, qrBoxY + qrBoxSize + pad);
  // Esquina inferior derecha
  ctx.moveTo(qrBoxX + qrBoxSize + pad - cornerLen, qrBoxY + qrBoxSize + pad);
  ctx.lineTo(qrBoxX + qrBoxSize + pad, qrBoxY + qrBoxSize + pad);
  ctx.lineTo(qrBoxX + qrBoxSize + pad, qrBoxY + qrBoxSize + pad - cornerLen);
  ctx.stroke();

  const { default: QRCode } = await import("qrcode");
  const qrDataUrl = await QRCode.toDataURL(input.qrCode, {
    width: 440,
    margin: 2,
    errorCorrectionLevel: "M",
    color: { dark: "#0f0f0f", light: "#ffffff" },
  });
  const qrImg = await loadImage(qrDataUrl);
  if (qrImg) {
    ctx.drawImage(qrImg, qrBoxX + 10, qrBoxY + 10, qrBoxSize - 20, qrBoxSize - 20);
  }

  // 6. Código único de la especialista + pie de marca exacto
  ctx.fillStyle = "#1f1916";
  ctx.font = '600 26px ui-monospace, "Cascadia Code", "Courier New", monospace';
  ctx.fillText(input.qrCode, W / 2, 1094);

  ctx.fillStyle = "#967145";
  ctx.font = "500 19px system-ui, -apple-system, sans-serif";
  ctx.fillText(
    (input.footerText || "SISTEMA DESARROLLADO POR AUTOMATRIX").toUpperCase(),
    W / 2,
    1152
  );

  return canvas.toDataURL("image/png", 1.0);
}
