import { formatGlobalExamStartUtc } from './globalExamsConfig';
import { drawAcademicPrepLogo } from './examInfoPostCanvas';

export interface SeatPassEntry {
  subjectName: string;
  subjectCode: string;
  seatNumber: number;
  reference: string;
}

export interface SeatPassParams {
  studentName: string;
  maskedPhone: string;
  examStartIso: string;
  durationMinutes?: number;
  capacity: number;
  seats: SeatPassEntry[];
}

export function maskPhoneForPass(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 7) return phone || 'Verified Candidate';
  return `${digits.slice(0, 3)}****${digits.slice(-3)}`;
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

export async function generateSeatPassBlob(params: SeatPassParams): Promise<Blob> {
  const width = 1080;
  const height = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is not available.');
  }

  // Outer canvas background (#F8FAFC)
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, width, height);

  // Subtle top bar accent inside off-white canvas
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, width, 14);

  // Main white ticket card
  const cardX = 72;
  const cardY = 110;
  const cardW = width - 144; // 936
  const cardH = height - 220; // 1700

  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.06)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 12;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 36);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();

  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 36);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 3;
  ctx.stroke();

  const innerX = cardX + 64;
  const innerW = cardW - 128; // 808
  let cursorY = cardY + 76;

  // Brand Row with AcademicPrep Logo
  drawAcademicPrepLogo(ctx, innerX, cursorY - 6, 48);

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 30px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText('ACADEMICPREP', innerX + 64, cursorY);

  // Official Pill on the right of header
  const pillText = 'OFFICIAL GLOBAL EXAM SEAT PASS';
  ctx.font = '700 20px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const pillTextW = ctx.measureText(pillText).width;
  const pillW = pillTextW + 44;
  const pillX = innerX + innerW - pillW;
  drawRoundedRect(ctx, pillX, cursorY - 6, pillW, 44, 22);
  ctx.fillStyle = '#EFF6FF';
  ctx.fill();
  ctx.strokeStyle = '#BFDBFE';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#2563EB';
  ctx.fillText(pillText, pillX + 22, cursorY + 5);

  cursorY += 74;

  // Subtitle
  ctx.fillStyle = '#64748B';
  ctx.font = '500 24px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('National JHS Examination Championship • Ghana', innerX, cursorY);

  cursorY += 58;

  // Divider
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(innerX, cursorY, innerW, 2);
  cursorY += 46;

  // Candidate Label
  ctx.fillStyle = '#64748B';
  ctx.font = '700 21px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('CANDIDATE', innerX, cursorY);
  cursorY += 36;

  // Candidate Name
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 50px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const safeName = (params.studentName || 'Registered Student').slice(0, 28);
  ctx.fillText(safeName, innerX, cursorY);
  cursorY += 66;

  // Masked Phone
  ctx.fillStyle = '#475569';
  ctx.font = '500 28px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.fillText(`Account: ${params.maskedPhone}`, innerX, cursorY);
  cursorY += 64;

  // Seat Section Box
  const examBoxHeight = 200;
  const footerHeight = 140;
  const availableSeatsHeight = cardY + cardH - footerHeight - examBoxHeight - 90 - cursorY;

  if (params.seats.length <= 1) {
    const single = params.seats[0];
    const boxH = Math.min(540, Math.max(420, availableSeatsHeight));
    drawRoundedRect(ctx, innerX, cursorY, innerW, boxH, 28);
    ctx.fillStyle = '#F8FAFC';
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Subject code pill
    const codeText = (single?.subjectCode || 'EXAM').toUpperCase();
    ctx.font = '700 22px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    const codeW = ctx.measureText(codeText).width + 36;
    drawRoundedRect(ctx, innerX + (innerW - codeW) / 2, cursorY + 46, codeW, 44, 12);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#2563EB';
    ctx.textAlign = 'center';
    ctx.fillText(codeText, innerX + innerW / 2, cursorY + 57);

    // Subject Name
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 40px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(single?.subjectName || 'Global Exam Subject', innerX + innerW / 2, cursorY + 122);

    // Giant Seat Number
    const seatLabel = `SEAT #${String(single?.seatNumber || 0).padStart(4, '0')}`;
    ctx.fillStyle = '#0F172A';
    ctx.font = '800 96px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    ctx.fillText(seatLabel, innerX + innerW / 2, cursorY + 204);

    // Capacity Subline
    ctx.fillStyle = '#475569';
    ctx.font = '600 26px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(
      `of ${params.capacity.toLocaleString()} seats`,
      innerX + innerW / 2,
      cursorY + 324
    );

    // Reference
    ctx.fillStyle = '#64748B';
    ctx.font = '500 20px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    ctx.fillText(
      `Ref: ${single?.reference || 'Verified'}`,
      innerX + innerW / 2,
      cursorY + boxH - 58
    );
    ctx.textAlign = 'left';

    cursorY += boxH + 40;
  } else {
    // Multi-subject structured table (supports up to all 9 subjects cleanly)
    const seatsToRender = params.seats.slice(0, 9);
    ctx.fillStyle = '#64748B';
    ctx.font = '700 21px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(
      `${seatsToRender.length} CONFIRMED EXAM SEATS • OF ${params.capacity.toLocaleString()} PER SUBJECT`,
      innerX,
      cursorY
    );
    cursorY += 38;

    const rowHeight = seatsToRender.length <= 5 ? 92 : 76;
    const rowGap = seatsToRender.length <= 5 ? 16 : 12;

    for (const seat of seatsToRender) {
      drawRoundedRect(ctx, innerX, cursorY, innerW, rowHeight, 18);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Subject name
      ctx.fillStyle = '#0F172A';
      ctx.font = '600 26px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(seat.subjectName, innerX + 26, cursorY + Math.round((rowHeight - 30) / 2));

      // Seat badge on right
      const seatBadgeText = `#${String(seat.seatNumber).padStart(4, '0')}`;
      ctx.font = '700 26px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
      const badgeW = ctx.measureText(seatBadgeText).width + 40;
      const badgeH = rowHeight - 24;
      const badgeX = innerX + innerW - badgeW - 14;
      const badgeY = cursorY + 12;

      drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 12);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#0F172A';
      ctx.fillText(seatBadgeText, badgeX + 20, badgeY + Math.round((badgeH - 28) / 2));

      cursorY += rowHeight + rowGap;
    }

    cursorY += 22;
  }

  // Exam Date & Format Box anchored near bottom above footer
  const examCardY = cardY + cardH - footerHeight - examBoxHeight - 36;
  const finalExamY = Math.max(cursorY, examCardY);

  drawRoundedRect(ctx, innerX, finalExamY, innerW, 184, 24);
  ctx.fillStyle = '#0F172A';
  ctx.fill();

  ctx.fillStyle = '#94A3B8';
  ctx.font = '700 20px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('OFFICIAL EXAM DATE & TIME', innerX + 32, finalExamY + 28);

  const formattedDate = formatGlobalExamStartUtc(params.examStartIso).toUpperCase();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 32px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.fillText(formattedDate, innerX + 32, finalExamY + 66);

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '500 22px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(
    `${params.durationMinutes || 90}-Minute BECE-Standard Exam • Win a Laptop & Cash Prizes`,
    innerX + 32,
    finalExamY + 122
  );

  // Footer
  const footerY = cardY + cardH - 110;
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(innerX, footerY - 24, innerW, 2);

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 26px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.fillText('www.acadmicprep.com/global-exams', innerX, footerY + 10);

  ctx.fillStyle = '#64748B';
  ctx.font = '500 22px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Verified Seat Admission Card', innerX, footerY + 50);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Could not generate seat pass image.'));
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

export async function downloadSeatPassPng(params: SeatPassParams, filename: string): Promise<void> {
  const blob = await generateSeatPassBlob(params);
  triggerBlobDownload(blob, filename);
}

export async function shareSeatPassPng(
  params: SeatPassParams,
  filename: string
): Promise<'shared' | 'downloaded'> {
  const blob = await generateSeatPassBlob(params);
  const file = new File([blob], filename, { type: 'image/png' });

  try {
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] })
    ) {
      await navigator.share({
        title: 'AcademicPrep Global Exam Seat Pass',
        text: `I just booked my seat for the AcademicPrep Global Exams! Join at www.acadmicprep.com/global-exams`,
        files: [file],
      });
      return 'shared';
    }
  } catch (err: any) {
    // If user explicitly dismissed the native share sheet, don't force a duplicate download
    if (err?.name === 'AbortError') {
      return 'shared';
    }
  }

  triggerBlobDownload(blob, filename);
  return 'downloaded';
}
