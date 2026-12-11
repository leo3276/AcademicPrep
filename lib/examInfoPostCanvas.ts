import { GlobalExamSettings, formatGlobalExamStartUtc } from './globalExamsConfig';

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

function drawRoundedTopRect(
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
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Draws the official AcademicPrep graduation-cap mark matching public/icon.svg
 * onto a Canvas 2D context in crisp solid #2563EB + white vector geometry.
 */
export function drawAcademicPrepLogo(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number
) {
  const s = size / 64;
  ctx.save();
  ctx.translate(x, y);

  drawRoundedRect(ctx, 0, 0, size, size, 14 * s);
  ctx.fillStyle = '#2563EB';
  ctx.fill();

  // Graduation cap mortarboard top
  ctx.beginPath();
  ctx.moveTo(32 * s, 14 * s);
  ctx.lineTo(54 * s, 25 * s);
  ctx.lineTo(32 * s, 36 * s);
  ctx.lineTo(10 * s, 25 * s);
  ctx.closePath();
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  // Cap skull base
  ctx.beginPath();
  ctx.moveTo(19 * s, 32.5 * s);
  ctx.lineTo(19 * s, 42 * s);
  ctx.bezierCurveTo(19 * s, 46.5 * s, 24.8 * s, 49 * s, 32 * s, 49 * s);
  ctx.bezierCurveTo(39.2 * s, 49 * s, 45 * s, 46.5 * s, 45 * s, 42 * s);
  ctx.lineTo(45 * s, 32.5 * s);
  ctx.lineTo(32 * s, 39 * s);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.fill();

  // Tassel
  ctx.beginPath();
  ctx.moveTo(47 * s, 28.5 * s);
  ctx.lineTo(47 * s, 42 * s);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.5 * s;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(47 * s, 43.5 * s, 2.2 * s, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  ctx.restore();
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 2
): number {
  const words = String(text || '').split(/\s+/);
  let line = '';
  let currentY = y;
  let lineCount = 0;

  for (let i = 0; i < words.length; i++) {
    const testLine = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(testLine).width > maxWidth && line) {
      lineCount += 1;
      if (lineCount >= maxLines) {
        const clipped = line.length > 3 ? `${line.slice(0, -1)}…` : line;
        ctx.fillText(clipped, x, currentY);
        return currentY + lineHeight;
      }
      ctx.fillText(line, x, currentY);
      line = words[i];
      currentY += lineHeight;
    } else {
      line = testLine;
    }
  }

  if (line) {
    ctx.fillText(line, x, currentY);
    currentY += lineHeight;
  }
  return currentY;
}

function loadCanvasImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src || typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;

  const scale = Math.max(w / iw, h / ih);
  const sw = iw * scale;
  const sh = ih * scale;
  const dx = x + (w - sw) / 2;
  const dy = y + (h - sh) / 2;

  ctx.drawImage(img, dx, dy, sw, sh);
}

export async function generateExamInfoPostBlob(settings: GlobalExamSettings): Promise<Blob> {
  const width = 1080;
  const height = 1350; // Crisp 4:5 shareable poster
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is not available.');
  }

  const prizes = (settings.prizes || []).slice(0, 4);
  const loadedImages = await Promise.all(prizes.map((p) => loadCanvasImage(p.image)));

  // Clean off-white canvas frame
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, width, height);

  // Subtle top slate rule
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, width, 8);

  // Inner white sheet
  const cardX = 48;
  const cardY = 48;
  const cardW = width - 96; // 984
  const cardH = height - 96; // 1254

  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.05)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 28);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();

  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 28);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  const innerX = cardX + 48; // 96
  const innerW = cardW - 96; // 888

  // 1. Header Row: AcademicPrep Logo + Start Date Pill
  drawAcademicPrepLogo(ctx, innerX, 88, 48);

  ctx.textBaseline = 'top';
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 26px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('AcademicPrep', innerX + 64, 92);

  ctx.fillStyle = '#64748B';
  ctx.font = '500 17px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('National JHS Global Exams', innerX + 64, 121);

  const examDateStr = formatGlobalExamStartUtc(settings.examStartIso);
  ctx.font = '600 18px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  const dateTextW = ctx.measureText(examDateStr).width;
  const pillW = dateTextW + 32;
  const pillX = innerX + innerW - pillW;
  drawRoundedRect(ctx, pillX, 94, pillW, 38, 19);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.fillText(examDateStr, pillX + 16, 104);

  // Hairline divider
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(innerX, 154, innerW, 2);

  // 2. Headline Block
  ctx.fillStyle = '#0F172A';
  ctx.font = '800 42px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Register for Global Exams to Win', innerX, 174);

  ctx.fillStyle = '#64748B';
  ctx.font = '500 21px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(
    `9 JHS Subjects • ${settings.seatCapacity.toLocaleString()} Seats/Subject • ${settings.passMarkPercent}% Pass Mark`,
    innerX,
    228
  );

  // 3. 2x2 Winning Prize Photos Grid
  const gridY = 274;
  const gap = 24;
  const boxW = Math.floor((innerW - gap) / 2); // 432
  const boxH = 376;
  const photoH = 248;

  for (let i = 0; i < prizes.length; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const bx = innerX + col * (boxW + gap);
    const by = gridY + row * (boxH + gap);
    const tier = prizes[i];
    const img = loadedImages[i];

    // Card background & border
    drawRoundedRect(ctx, bx, by, boxW, boxH, 20);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Photo header inside card
    ctx.save();
    drawRoundedTopRect(ctx, bx, by, boxW, photoH, 20);
    ctx.clip();
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(bx, by, boxW, photoH);
    if (img) {
      drawCoverImage(ctx, img, bx, by, boxW, photoH);
    }
    ctx.restore();

    // Crisp hairline separating photo from caption
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(bx, by + photoH, boxW, 2);

    // Caption area
    ctx.fillStyle = '#2563EB';
    ctx.font = '700 16px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(tier.rank.toUpperCase(), bx + 20, by + photoH + 18);

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 22px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    drawWrappedText(ctx, tier.title, bx + 20, by + photoH + 46, boxW - 40, 28, 2);
  }

  // 4. Compact Entry Prices Strip (3 Equal Columns)
  const pricesY = 1072;
  const pricesH = 84;
  drawRoundedRect(ctx, innerX, pricesY, innerW, pricesH, 16);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.stroke();

  const prices = settings.pricesGhs;
  const bundlePriceStr =
    prices.core === prices.electives
      ? `GH₵ ${prices.core}`
      : `GH₵ ${prices.core}/${prices.electives}`;

  const pkgCols = [
    { label: 'SINGLE SUBJECT', price: `GH₵ ${prices.single}` },
    { label: 'ALL CORE OR ELECTIVES', price: bundlePriceStr },
    { label: 'ALL 9 SUBJECTS', price: `GH₵ ${prices.all}` },
  ];
  const colW = innerW / 3;

  for (let i = 0; i < pkgCols.length; i++) {
    const cx = innerX + i * colW;
    if (i > 0) {
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(cx, pricesY + 14, 2, pricesH - 28);
    }
    ctx.fillStyle = '#64748B';
    ctx.font = '700 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(pkgCols[i].label, cx + 22, pricesY + 17);

    ctx.fillStyle = '#0F172A';
    ctx.font = '800 28px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    ctx.fillText(pkgCols[i].price, cx + 22, pricesY + 40);
  }

  // 5. Minimal Solid Bottom CTA Strip
  const ctaY = 1178;
  const ctaH = 76;
  drawRoundedRect(ctx, innerX, ctaY, innerW, ctaH, 16);
  ctx.fillStyle = '#0F172A';
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 22px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Register for Global Exams to win', innerX + 26, ctaY + 26);

  const urlText = 'www.acadmicprep.com/global-exams';
  ctx.font = '700 20px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  const urlW = ctx.measureText(urlText).width;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(urlText, innerX + innerW - urlW - 26, ctaY + 27);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Could not generate exam poster image.'));
        return;
      }
      resolve(blob);
    }, 'image/png');
  });
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadExamInfoPostPng(
  settings: GlobalExamSettings,
  filename = 'academicprep-global-exams-info.png'
): Promise<void> {
  const blob = await generateExamInfoPostBlob(settings);
  triggerBlobDownload(blob, filename);
}

export async function shareExamInfoPostPng(
  settings: GlobalExamSettings,
  filename = 'academicprep-global-exams-info.png'
): Promise<'shared' | 'downloaded'> {
  const blob = await generateExamInfoPostBlob(settings);
  const file = new File([blob], filename, { type: 'image/png' });

  try {
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] })
    ) {
      await navigator.share({
        title: 'AcademicPrep Global Exams — Register to Win',
        text: `Register for AcademicPrep Global Exams to win a Laptop, GH₵ 200, or GH₵ 50! Packages from GH₵ ${settings.pricesGhs.single}. Join at www.acadmicprep.com/global-exams`,
        files: [file],
      });
      return 'shared';
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return 'shared';
    }
  }

  triggerBlobDownload(blob, filename);
  return 'downloaded';
}
