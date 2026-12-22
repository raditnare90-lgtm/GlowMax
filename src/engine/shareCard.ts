import type { ScanResult } from '../types';

function scoreColor(score: number): string {
  if (score >= 75) return '#22c55e';
  if (score >= 60) return '#a3e635';
  if (score >= 45) return '#f59e0b';
  return '#ef4444';
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

export async function generateShareCardBlob(scan: ScanResult): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  // Deep obsidian backdrop
  const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
  bg.addColorStop(0, '#090b10');
  bg.addColorStop(1, '#111623');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1350);

  // Subtle ambient radial glow
  const glow = ctx.createRadialGradient(540, 220, 40, 540, 220, 520);
  glow.addColorStop(0, 'rgba(249, 115, 22, 0.16)');
  glow.addColorStop(0.5, 'rgba(34, 197, 94, 0.08)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1080, 1350);

  // Header
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 44px "Plus Jakarta Sans", Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('your ratings', 540, 102);

  // Circular selfie avatar
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Failed to load scan photo'));
    img.src = scan.imageDataUrl;
  });

  const avatarSize = 220;
  const ax = 540 - avatarSize / 2;
  const ay = 148;
  ctx.save();
  drawRoundedRect(ctx, ax, ay, avatarSize, avatarSize, 42);
  ctx.clip();
  const minDim = Math.min(img.width, img.height);
  const sx = (img.width - minDim) / 2;
  const sy = (img.height - minDim) / 2;
  ctx.drawImage(img, sx, sy, minDim, minDim, ax, ay, avatarSize, avatarSize);
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, ax, ay, avatarSize, avatarSize, 42);
  ctx.stroke();

  // 2x3 Score Grid
  const sixthLabel = scan.gender === 'male' ? 'Masculinity' : 'Harmony';
  const cards = [
    { label: 'Overall', value: scan.scores.overall },
    { label: 'Potential', value: scan.scores.potential },
    { label: 'Jawline', value: scan.scores.jawline },
    { label: 'Cheekbones', value: scan.scores.cheekbones },
    { label: 'Skin quality', value: scan.scores.skinQuality },
    { label: sixthLabel, value: scan.scores.sixthScore },
  ];

  const cardW = 440;
  const cardH = 205;
  const gapX = 36;
  const gapY = 32;
  const startX = (1080 - (cardW * 2 + gapX)) / 2;
  const startY = 420;

  cards.forEach((card, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = startX + col * (cardW + gapX);
    const y = startY + row * (cardH + gapY);

    ctx.fillStyle = '#151924';
    drawRoundedRect(ctx, x, y, cardW, cardH, 32);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#9ca3af';
    ctx.font = '600 28px Inter, sans-serif';
    ctx.fillText(card.label, x + 36, y + 58);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 72px "Plus Jakarta Sans", Inter, sans-serif';
    ctx.fillText(String(card.value), x + 36, y + 136);

    // Progress bar track
    const barX = x + 36;
    const barY = y + 162;
    const barW = cardW - 72;
    const barH = 14;
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    drawRoundedRect(ctx, barX, barY, barW, barH, 7);
    ctx.fill();

    ctx.fillStyle = scoreColor(card.value);
    drawRoundedRect(ctx, barX, barY, Math.max(24, (barW * card.value) / 100), barH, 7);
    ctx.fill();
  });

  // Attribute summary pill
  const pillY = 1140;
  ctx.fillStyle = '#151924';
  drawRoundedRect(ctx, startX, pillY, cardW * 2 + gapX, 82, 24);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#d1d5db';
  ctx.font = '600 26px Inter, sans-serif';
  ctx.fillText(
    `${scan.analysis.faceShape} Face  •  ${scan.analysis.canthalTilt} Tilt  •  ${scan.analysis.eyeType}`,
    540,
    pillY + 50,
  );

  // Footer brand
  ctx.fillStyle = '#f97316';
  ctx.font = '800 32px "Plus Jakarta Sans", Inter, sans-serif';
  ctx.fillText('GlowMax', 540, 1292);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) reject(new Error('Failed to encode share card'));
      else resolve(blob);
    }, 'image/png');
  });
}
