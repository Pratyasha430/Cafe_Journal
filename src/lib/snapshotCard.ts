interface SnapshotCardInput {
  cafeName: string;
  address?: string;
  rating: number | null;
  visitDate?: string;
  ambienceLabels: string[];
  personalNote?: string;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines) break;
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  if (lines.length === maxLines && words.length > 0) {
    const last = lines[maxLines - 1];
    if (ctx.measureText(last).width > maxWidth - 20) {
      let trimmed = last;
      while (trimmed.length > 4 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
        trimmed = trimmed.slice(0, -1);
      }
      lines[maxLines - 1] = `${trimmed}…`;
    }
  }

  return lines;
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

function drawCoffeeCupIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  filled: boolean,
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Cup body
  ctx.beginPath();
  ctx.moveTo(-10, -5);
  ctx.lineTo(10, -5);
  ctx.quadraticCurveTo(10, 8, 0, 9);
  ctx.quadraticCurveTo(-10, 8, -10, -5);
  ctx.closePath();
  if (filled) {
    ctx.fillStyle = '#A85538';
    ctx.fill();
  } else {
    ctx.fillStyle = '#EFE4D4';
    ctx.fill();
  }
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = filled ? '#8F442B' : '#C9B7A2';
  ctx.stroke();

  // Handle
  ctx.beginPath();
  ctx.arc(10, 0, 4.2, -Math.PI / 2, Math.PI / 2);
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = filled ? '#8F442B' : '#C9B7A2';
  ctx.stroke();

  // Saucer
  ctx.beginPath();
  ctx.moveTo(-12, 11.5);
  ctx.lineTo(12, 11.5);
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.strokeStyle = filled ? '#332118' : '#C9B7A2';
  ctx.stroke();

  ctx.restore();
}

function formatDateReadable(isoDate?: string): string {
  if (!isoDate) return 'Logged in My Cafe Journal';
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function slugifyFileName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
  return slug || 'cafe-snapshot';
}

export async function downloadJournalSnapshotPng(
  input: SnapshotCardInput,
): Promise<boolean> {
  const width = 840;
  const height = 1040;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  // Outer warm parchment frame
  ctx.fillStyle = '#E8DAC6';
  ctx.fillRect(0, 0, width, height);

  // Polaroid card drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(51, 33, 24, 0.16)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 14;
  drawRoundedRect(ctx, 46, 46, width - 92, height - 92, 28);
  ctx.fillStyle = '#FCF8F2';
  ctx.fill();
  ctx.restore();

  // Inner subtle parchment border
  drawRoundedRect(ctx, 46, 46, width - 92, height - 92, 28);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#DFCCB8';
  ctx.stroke();

  // Top "photo window" (warm espresso-parchment illustrated coffee stamp)
  const photoX = 86;
  const photoY = 86;
  const photoW = width - 172;
  const photoH = 380;

  const grad = ctx.createLinearGradient(photoX, photoY, photoX + photoW, photoY + photoH);
  grad.addColorStop(0, '#F2E9DB');
  grad.addColorStop(1, '#E6D4BC');
  drawRoundedRect(ctx, photoX, photoY, photoW, photoH, 20);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#D7C2A8';
  ctx.stroke();

  // Decorative botanical arcs inside the photo window
  ctx.save();
  ctx.strokeStyle = 'rgba(168, 85, 56, 0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(photoX + photoW / 2, photoY + photoH / 2 + 12, 118, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(photoX + photoW / 2, photoY + photoH / 2 + 12, 146, 0.25, Math.PI - 0.25);
  ctx.stroke();
  ctx.restore();

  // Steaming Hero Coffee Cup in center of photo window
  const cupCx = photoX + photoW / 2;
  const cupCy = photoY + photoH / 2 + 22;

  // Steam wisps
  ctx.save();
  ctx.strokeStyle = '#A85538';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.65;
  for (const offsetX of [-24, 0, 24]) {
    ctx.beginPath();
    ctx.moveTo(cupCx + offsetX, cupCy - 56);
    ctx.bezierCurveTo(
      cupCx + offsetX - 10,
      cupCy - 74,
      cupCx + offsetX + 10,
      cupCy - 90,
      cupCx + offsetX - 2,
      cupCy - 108,
    );
    ctx.stroke();
  }
  ctx.restore();

  // Saucer
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cupCx, cupCy + 48, 82, 17, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#EBD9C4';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#332118';
  ctx.stroke();

  // Handle
  ctx.beginPath();
  ctx.arc(cupCx + 52, cupCy + 4, 22, -Math.PI / 2.2, Math.PI / 2.2);
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#332118';
  ctx.stroke();

  // Cup Body
  ctx.beginPath();
  ctx.moveTo(cupCx - 54, cupCy - 30);
  ctx.lineTo(cupCx + 54, cupCy - 30);
  ctx.bezierCurveTo(cupCx + 54, cupCy + 26, cupCx + 32, cupCy + 44, cupCx, cupCy + 44);
  ctx.bezierCurveTo(cupCx - 32, cupCy + 44, cupCx - 54, cupCy + 26, cupCx - 54, cupCy - 30);
  ctx.closePath();
  ctx.fillStyle = '#FFFCF8';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#332118';
  ctx.stroke();

  // Coffee surface
  ctx.beginPath();
  ctx.ellipse(cupCx, cupCy - 30, 54, 14, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#A85538';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#332118';
  ctx.stroke();
  ctx.restore();

  // Polaroid date stamp at top-right of photo window
  const dateLabel = formatDateReadable(input.visitDate);
  ctx.font = '600 18px system-ui, -apple-system, sans-serif';
  const dateW = ctx.measureText(dateLabel).width + 32;
  drawRoundedRect(ctx, photoX + photoW - dateW - 20, photoY + 20, dateW, 38, 19);
  ctx.fillStyle = 'rgba(252, 248, 242, 0.92)';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#D7C2A8';
  ctx.stroke();
  ctx.fillStyle = '#6E5B4F';
  ctx.textAlign = 'center';
  ctx.fillText(dateLabel, photoX + photoW - dateW / 2 - 20, photoY + 45);
  ctx.textAlign = 'left';

  // Polaroid Caption Area
  let cursorY = photoY + photoH + 64;

  // Cafe Name
  ctx.fillStyle = '#332118';
  ctx.font = '700 40px Georgia, "Times New Roman", serif';
  const titleLines = wrapLines(ctx, input.cafeName, photoW, 2);
  for (const line of titleLines) {
    ctx.fillText(line, photoX, cursorY);
    cursorY += 48;
  }

  // Optional short address line
  if (input.address) {
    ctx.fillStyle = '#6E5B4F';
    ctx.font = '500 20px system-ui, -apple-system, sans-serif';
    const addrLine = wrapLines(ctx, input.address, photoW, 1)[0];
    if (addrLine) {
      ctx.fillText(addrLine, photoX, cursorY);
      cursorY += 36;
    }
  } else {
    cursorY += 12;
  }

  // Coffee-cup Rating + Ambience Tags row
  cursorY += 10;
  const rating = input.rating;
  for (let i = 1; i <= 5; i += 1) {
    const filled = rating !== null && i <= rating;
    drawCoffeeCupIcon(ctx, photoX + 14 + (i - 1) * 38, cursorY, 1.15, filled);
  }

  ctx.fillStyle = '#332118';
  ctx.font = '600 21px system-ui, -apple-system, sans-serif';
  const ratingLabel = rating !== null ? `${rating} / 5 cups` : 'Visited';
  ctx.fillText(ratingLabel, photoX + 206, cursorY + 6);

  // Ambience pill badges on the right of the rating row (if space permits) or next line
  if (input.ambienceLabels.length > 0) {
    cursorY += 46;
    let pillX = photoX;
    ctx.font = '600 18px system-ui, -apple-system, sans-serif';
    for (const label of input.ambienceLabels.slice(0, 3)) {
      const pillW = ctx.measureText(label).width + 32;
      if (pillX + pillW > photoX + photoW) break;
      drawRoundedRect(ctx, pillX, cursorY - 22, pillW, 34, 17);
      ctx.fillStyle = '#F2E9DB';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#D4B59E';
      ctx.stroke();
      ctx.fillStyle = '#A85538';
      ctx.fillText(label, pillX + 16, cursorY);
      pillX += pillW + 10;
    }
  }

  // Personal Note Card
  cursorY += 42;
  const noteBoxBottom = height - 118;
  const noteBoxH = Math.max(116, noteBoxBottom - cursorY);
  drawRoundedRect(ctx, photoX, cursorY, photoW, noteBoxH, 16);
  ctx.fillStyle = '#F5EDE0';
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = '#DFCCB8';
  ctx.stroke();

  const noteText =
    input.personalNote && input.personalNote.trim()
      ? `“${input.personalNote.trim()}”`
      : '“A warm corner worth remembering.”';

  ctx.fillStyle = '#332118';
  ctx.font = 'italic 24px Georgia, "Times New Roman", serif';
  const noteLines = wrapLines(ctx, noteText, photoW - 48, 3);
  let noteY = cursorY + 46;
  for (const line of noteLines) {
    ctx.fillText(line, photoX + 24, noteY);
    noteY += 34;
  }

  // Polaroid Footer Brand Stamp
  ctx.fillStyle = '#8C6A52';
  ctx.font = '700 16px system-ui, -apple-system, sans-serif';
  ctx.fillText('MY CAFE JOURNAL', photoX, height - 74);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#A85538';
  ctx.font = '600 16px system-ui, -apple-system, sans-serif';
  ctx.fillText('COFFEE NOTES & MEMORIES', photoX + photoW, height - 74);

  // Trigger download
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((result) => resolve(result), 'image/png'),
  );
  if (!blob) return false;

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${slugifyFileName(input.cafeName)}-journal-card.png`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
  return true;
}
