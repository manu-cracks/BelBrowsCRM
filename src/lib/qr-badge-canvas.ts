/**
 * Genera el Fotocheck QR completo (plantilla Blush Watercolor & Golden Petals)
 * en alta resolución (900x1380 PNG) para vista previa, descarga e impresión.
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

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawGoldLeafSprig(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  angleRad: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angleRad);
  ctx.scale(scale, scale);
  ctx.strokeStyle = "#b58b4c";
  ctx.lineWidth = 2.2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Tallo curvo
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(40, -18, 95, -6);
  ctx.stroke();

  // Hojitas pareadas
  const leaves: Array<[number, number, number, number]> = [
    [22, -8, -0.65, 18],
    [30, -10, 0.72, 16],
    [48, -11, -0.58, 20],
    [56, -11, 0.65, 18],
    [74, -9, -0.48, 17],
    [82, -8, 0.52, 15],
  ];
  for (const [lx, ly, rot, len] of leaves) {
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(len * 0.5, -len * 0.42, len, 0);
    ctx.quadraticCurveTo(len * 0.5, len * 0.42, 0, 0);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawWatercolorBlush(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alpha: number
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  const grad = ctx.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
  grad.addColorStop(0, `rgba(232, 181, 171, ${alpha})`);
  grad.addColorStop(0.55, `rgba(241, 204, 196, ${alpha * 0.65})`);
  grad.addColorStop(1, "rgba(253, 246, 240, 0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export async function renderFullQrBadgeDataUrl(input: BadgeRenderInput): Promise<string> {
  const W = 900;
  const H = 1380;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  // 1. Base de tarjeta crema cálida con esquinas redondeadas
  ctx.fillStyle = "#fdf8f4";
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  drawRoundedRect(ctx, 0, 0, W, H, 42);
  ctx.clip();

  // Gradiente sutil de papel algodón
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, "#fffaf6");
  bgGrad.addColorStop(0.5, "#fdf7f2");
  bgGrad.addColorStop(1, "#faeee8");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // 2. Manchas de acuarela Blush en las 4 esquinas
  drawWatercolorBlush(ctx, 120, 180, 260, 230, 0.45);
  drawWatercolorBlush(ctx, 210, 95, 190, 140, 0.35);
  drawWatercolorBlush(ctx, 790, 210, 270, 280, 0.46);
  drawWatercolorBlush(ctx, 840, 480, 210, 240, 0.34);
  drawWatercolorBlush(ctx, 110, 1170, 270, 250, 0.46);
  drawWatercolorBlush(ctx, 790, 1210, 240, 220, 0.42);

  // Motitas doradas delicadas (gold dust)
  const dots: Array<[number, number, number]> = [
    [130, 140, 3], [168, 220, 2], [210, 185, 2.5], [95, 290, 2], [180, 310, 1.8],
    [740, 150, 2.5], [780, 260, 3], [820, 350, 2], [755, 420, 2.2], [790, 560, 2],
    [120, 1040, 2.5], [165, 1120, 2], [220, 1240, 3], [140, 1280, 2],
    [760, 1150, 2.5], [810, 1240, 2], [720, 1270, 2.2], [690, 1190, 1.8],
  ];
  ctx.fillStyle = "rgba(191, 149, 82, 0.65)";
  for (const [dx, dy, dr] of dots) {
    ctx.beginPath();
    ctx.arc(dx, dy, dr, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Doble marco dorado con corte superior para la ranura del fotocheck
  const m1 = 44;
  const m2 = 58;
  ctx.strokeStyle = "#b99153";
  ctx.lineWidth = 3;
  // Marco exterior interrumpido arriba por la ranura
  ctx.beginPath();
  ctx.moveTo(335, m1);
  ctx.lineTo(m1, m1);
  ctx.lineTo(m1, H - m1);
  ctx.lineTo(W - m1, H - m1);
  ctx.lineTo(W - m1, m1);
  ctx.lineTo(565, m1);
  ctx.stroke();

  // Marco interior
  ctx.strokeStyle = "rgba(185, 145, 83, 0.65)";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(335, m2);
  ctx.lineTo(m2, m2);
  ctx.lineTo(m2, H - m2);
  ctx.lineTo(W - m2, H - m2);
  ctx.lineTo(W - m2, m2);
  ctx.lineTo(565, m2);
  ctx.stroke();

  // Ranura superior ovalada (lanyard slot)
  drawRoundedRect(ctx, 358, 34, 184, 34, 17);
  ctx.fillStyle = "#e6d8d2";
  ctx.fill();
  ctx.strokeStyle = "#ccb8ae";
  ctx.lineWidth = 2;
  ctx.stroke();

  // 4. Ramas doradas botánicas en esquinas (superior derecha e inferior izquierda)
  drawGoldLeafSprig(ctx, 845, 75, 2.25, Math.PI * 0.78);
  drawGoldLeafSprig(ctx, 855, 175, 1.95, Math.PI * 0.56);
  drawGoldLeafSprig(ctx, 68, 1315, 2.15, -Math.PI * 0.42);
  drawGoldLeafSprig(ctx, 56, 1210, 1.55, -Math.PI * 0.25);

  // 5. Logo oficial Bel Brows (centrado arriba)
  const logoImg = await loadImage("/images/belbrows-logo-plum.png");
  if (logoImg) {
    const logoW = 360;
    const logoH = Math.round((logoImg.height / logoImg.width) * logoW);
    ctx.drawImage(logoImg, (W - logoW) / 2, 118, logoW, logoH);
  } else {
    ctx.fillStyle = "#5c3e26";
    ctx.font = "600 68px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText("Bel Brows", W / 2, 260);
    ctx.font = "500 22px system-ui, sans-serif";
    ctx.fillText("CENTRO ESTÉTICA", W / 2, 300);
  }

  // 6. Subtítulo "FOTOCHECK QR ASISTENCIA"
  ctx.fillStyle = "#5a3d24";
  ctx.textAlign = "center";
  ctx.font = "600 28px system-ui, -apple-system, sans-serif";
  ctx.fillText("F O T O C H E C K   Q R   A S I S T E N C I A", W / 2, 430);

  // Divisor superior con hojita dorada
  ctx.strokeStyle = "#c59f64";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(225, 484);
  ctx.lineTo(385, 484);
  ctx.moveTo(515, 484);
  ctx.lineTo(675, 484);
  ctx.stroke();
  drawGoldLeafSprig(ctx, 405, 488, 0.95, -0.06);

  // 7. Nombre completo de la especialista (serif elegante, auto-ajuste de 1 o 2 líneas)
  const cleanName = input.fullName.replace(/\s*\([^)]*\)\s*/g, "").trim().toUpperCase();
  const words = cleanName.split(/\s+/).filter(Boolean);
  let line1 = cleanName;
  let line2 = "";
  if (words.length >= 2) {
    const mid = Math.ceil(words.length / 2);
    line1 = words.slice(0, mid).join(" ");
    line2 = words.slice(mid).join(" ");
  }

  ctx.fillStyle = "#5b3b1e";
  const fitFontSize = (txt: string, maxW: number, startSize: number) => {
    let size = startSize;
    while (size > 34) {
      ctx.font = `700 ${size}px Georgia, "Times New Roman", serif`;
      if (ctx.measureText(txt).width <= maxW) break;
      size -= 2;
    }
    return size;
  };

  if (line2) {
    const f1 = fitFontSize(line1, 700, 56);
    const f2 = fitFontSize(line2, 700, 56);
    const finalSize = Math.min(f1, f2);
    ctx.font = `700 ${finalSize}px Georgia, "Times New Roman", serif`;
    ctx.fillText(line1, W / 2, 562);
    ctx.fillText(line2, W / 2, 562 + finalSize + 10);
  } else {
    const f1 = fitFontSize(line1, 700, 58);
    ctx.font = `700 ${f1}px Georgia, "Times New Roman", serif`;
    ctx.fillText(line1, W / 2, 590);
  }

  // Especialidad debajo del nombre
  ctx.fillStyle = "#8a684a";
  ctx.font = "500 22px system-ui, -apple-system, sans-serif";
  ctx.fillText(input.specialty.toUpperCase(), W / 2, 668);

  // Divisor inferior con hojita dorada
  ctx.strokeStyle = "#c59f64";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(225, 706);
  ctx.lineTo(385, 706);
  ctx.moveTo(515, 706);
  ctx.lineTo(675, 706);
  ctx.stroke();
  drawGoldLeafSprig(ctx, 405, 710, 0.95, -0.06);

  // 8. Recuadro QR blanco + 4 esquinas doradas tipo visor + QR real en alta resolución
  const qrBoxSize = 420;
  const qrBoxX = (W - qrBoxSize) / 2;
  const qrBoxY = 762;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);

  // Esquinas doradas L alrededor del QR
  const cornerLen = 46;
  const pad = 16;
  ctx.strokeStyle = "#b58b4c";
  ctx.lineWidth = 4;
  ctx.beginPath();
  // Top-left
  ctx.moveTo(qrBoxX - pad, qrBoxY - pad + cornerLen);
  ctx.lineTo(qrBoxX - pad, qrBoxY - pad);
  ctx.lineTo(qrBoxX - pad + cornerLen, qrBoxY - pad);
  // Top-right
  ctx.moveTo(qrBoxX + qrBoxSize + pad - cornerLen, qrBoxY - pad);
  ctx.lineTo(qrBoxX + qrBoxSize + pad, qrBoxY - pad);
  ctx.lineTo(qrBoxX + qrBoxSize + pad, qrBoxY - pad + cornerLen);
  // Bottom-left
  ctx.moveTo(qrBoxX - pad, qrBoxY + qrBoxSize + pad - cornerLen);
  ctx.lineTo(qrBoxX - pad, qrBoxY + qrBoxSize + pad);
  ctx.lineTo(qrBoxX - pad + cornerLen, qrBoxY + qrBoxSize + pad);
  // Bottom-right
  ctx.moveTo(qrBoxX + qrBoxSize + pad - cornerLen, qrBoxY + qrBoxSize + pad);
  ctx.lineTo(qrBoxX + qrBoxSize + pad, qrBoxY + qrBoxSize + pad);
  ctx.lineTo(qrBoxX + qrBoxSize + pad, qrBoxY + qrBoxSize + pad - cornerLen);
  ctx.stroke();

  // Generar el QR en alta resolución y dibujarlo dentro del cuadro blanco
  const { default: QRCode } = await import("qrcode");
  const qrDataUrl = await QRCode.toDataURL(input.qrCode, {
    width: 480,
    margin: 2,
    color: { dark: "#111111", light: "#ffffff" },
  });
  const qrImg = await loadImage(qrDataUrl);
  if (qrImg) {
    ctx.drawImage(qrImg, qrBoxX + 12, qrBoxY + 12, qrBoxSize - 24, qrBoxSize - 24);
  }

  // 9. Código QR texto debajo del cuadro
  ctx.fillStyle = "#2b211a";
  ctx.font = '600 30px ui-monospace, "Cascadia Code", "Courier New", monospace';
  ctx.fillText(input.qrCode, W / 2, 1244);

  // 10. Pie de marca exacto
  ctx.fillStyle = "#7a5b3e";
  ctx.font = "500 22px system-ui, -apple-system, sans-serif";
  ctx.fillText(
    (input.footerText || "SISTEMA DESARROLLADO POR AUTOMATRIX").toUpperCase(),
    W / 2,
    1314
  );

  ctx.restore();
  return canvas.toDataURL("image/png", 1.0);
}
