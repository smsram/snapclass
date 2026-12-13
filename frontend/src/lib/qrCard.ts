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
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function generateQrShareCardBlob(params: {
  qrCanvas: HTMLCanvasElement;
  roomCode: string;
  quizTitle: string;
  joinUrl: string;
}): Promise<Blob> {
  const { qrCanvas, roomCode, quizTitle, joinUrl } = params;
  const width = 1080;
  const height = 1360;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas context');
  }

  // Background canvas (#F8FAFC)
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, width, height);

  // Outer card (#FFFFFF with #E2E8F0 border)
  drawRoundedRect(ctx, 56, 56, width - 112, height - 112, 32);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  // Top brand row: /logo.png + SnapClass
  const logoImg = await loadImage('/logo.png');
  const brandCenterY = 148;
  ctx.font = '700 42px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  const wordWidth = ctx.measureText('SnapClass').width;
  const logoSize = 68;
  const gap = 18;
  const totalBrandWidth = (logoImg ? logoSize + gap : 0) + wordWidth;
  let cursorX = (width - totalBrandWidth) / 2;

  if (logoImg) {
    ctx.drawImage(logoImg, cursorX, brandCenterY - logoSize / 2, logoSize, logoSize);
    cursorX += logoSize + gap;
  }

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0F172A';
  const snapW = ctx.measureText('Snap').width;
  ctx.fillText('Snap', cursorX, brandCenterY);
  ctx.fillStyle = '#1D63ED';
  ctx.fillText('Class', cursorX + snapW, brandCenterY);

  // Quiz Title
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 38px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  const titleLines = wrapLines(ctx, quizTitle, width - 200, 2);
  let titleY = 248;
  for (const line of titleLines) {
    ctx.fillText(line, width / 2, titleY);
    titleY += 50;
  }

  // Subtitle
  ctx.fillStyle = '#475569';
  ctx.font = '600 24px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  ctx.fillText('SCAN QR CODE TO JOIN LIVE QUIZ', width / 2, titleY + 14);

  // QR Container
  const qrBoxSize = 580;
  const qrBoxX = (width - qrBoxSize) / 2;
  const qrBoxY = titleY + 46;
  drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 24);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  const qrPadding = 38;
  ctx.drawImage(
    qrCanvas,
    qrBoxX + qrPadding,
    qrBoxY + qrPadding,
    qrBoxSize - qrPadding * 2,
    qrBoxSize - qrPadding * 2
  );

  // Room Code Box
  const codeBoxY = qrBoxY + qrBoxSize + 44;
  drawRoundedRect(ctx, 160, codeBoxY, width - 320, 174, 20);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  ctx.fillStyle = '#64748B';
  ctx.font = '700 22px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  ctx.fillText('OR ENTER ROOM CODE', width / 2, codeBoxY + 46);

  ctx.fillStyle = '#0F172A';
  ctx.font = '800 84px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(roomCode.split('').join(' '), width / 2, codeBoxY + 138);

  // Join URL Footer
  ctx.fillStyle = '#1D63ED';
  ctx.font = '600 24px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(joinUrl, width / 2, height - 102, width - 160);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode QR image'));
    }, 'image/png');
  });
}
