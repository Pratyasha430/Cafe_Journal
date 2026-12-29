import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {
  Calendar,
  Camera,
  Check,
  Coffee,
  Download,
  Share2,
  Tag,
  X,
} from 'lucide-react';
import {AMBIENCE_GROUP_OPTIONS} from '../lib/ambience';
import {formatPersonalTagLabel} from '../lib/moodTags';
import {
  fetchServerPlacePhotos,
  getCachedServerPlacePhotos,
  getCachedWorkingPhotoUrl,
  isBlockedPhotoUrl,
  isPlacePhotoFailed,
} from '../lib/placePhotos';
import {formatDistance} from '../lib/ranking';
import {todayIsoDate} from '../lib/storage';
import type {FavouriteRecord, LiveCafe} from '../lib/types';

export interface PostcardSourceData {
  placeId: string;
  cafeName: string;
  address?: string;
  websiteUri?: string;
  lat?: number;
  lng?: number;
  primaryType?: string;
  rating?: number | null;
  distanceKm?: number | null;
  ownerCoverUrl?: string | null;
  placesPhotoUrl?: string | null;
  fallbackPhotoUrls?: string[];
  fav?: Partial<FavouriteRecord>;
}

interface MemoryPostcardModalProps {
  open: boolean;
  source: PostcardSourceData | null;
  onClose: () => void;
}

const CANVAS_W = 1080;
const CANVAS_H = 1350;

const MONTHS_SHORT = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
];

const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function formatDisplayDate(iso: string): string {
  const trimmed = iso.trim();
  if (!trimmed) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return trimmed;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) return trimmed;
  return `${MONTHS_LONG[monthIdx]} ${day}, ${year}`;
}

function formatStampDate(iso: string): string {
  const trimmed = iso.trim();
  if (!trimmed) return 'MEMORY LOG';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return trimmed.toUpperCase().slice(0, 12);
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const day = match[3];
  if (monthIdx < 0 || monthIdx > 11) return trimmed;
  return `${day} ${MONTHS_SHORT[monthIdx]} ${year}`;
}

function slugifyFileName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'journal-spot';
}

function getInitials(name: string): string {
  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0 && !/^(the|a|an|of|and|by|at|in)$/i.test(w));
  if (words.length === 0) return name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'CJ';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  const words = normalized.split(' ');
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length >= maxLines) {
          const last = lines[maxLines - 1];
          let clipped = last;
          while (clipped.length > 4 && ctx.measureText(`${clipped}…`).width > maxWidth) {
            clipped = clipped.slice(0, -1).trimEnd();
          }
          lines[maxLines - 1] = `${clipped}…`;
          return lines;
        }
        current = word;
      } else {
        // Single long word fallback
        let chunk = word;
        while (chunk.length > 1 && ctx.measureText(`${chunk}…`).width > maxWidth) {
          chunk = chunk.slice(0, -1);
        }
        lines.push(`${chunk}…`);
        if (lines.length >= maxLines) return lines;
        current = '';
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function loadCorsImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!url) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(null);
    }, 6500);

    img.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve(img);
      } else {
        resolve(null);
      }
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

async function resolveSafePostcardPhoto(source: PostcardSourceData): Promise<HTMLImageElement | null> {
  const candidates: string[] = [];

  const cachedWorking = getCachedWorkingPhotoUrl(source.placeId);
  if (cachedWorking) candidates.push(cachedWorking);

  if (source.ownerCoverUrl) candidates.push(source.ownerCoverUrl);
  if (source.placesPhotoUrl) candidates.push(source.placesPhotoUrl);
  if (Array.isArray(source.fallbackPhotoUrls)) {
    for (const url of source.fallbackPhotoUrls) {
      if (url) candidates.push(url);
    }
  }

  if (source.placeId && source.placeId !== 'sample-guest-cafe') {
    const cached = getCachedServerPlacePhotos(source.placeId);
    if (cached) {
      for (const item of cached) {
        if (item.streamUrl) candidates.push(item.streamUrl);
        if (item.url) candidates.push(item.url);
      }
    }
  }

  const uniqueCandidates = Array.from(new Set(candidates)).filter(
    (url) => !isBlockedPhotoUrl(url) && !isPlacePhotoFailed(url),
  );
  for (const url of uniqueCandidates) {
    const loaded = await loadCorsImage(url);
    if (loaded) return loaded;
  }

  // Last resort while online: ask same-origin proxy for photo bytes so canvas export stays taint-free
  if (
    source.placeId &&
    source.placeId !== 'sample-guest-cafe' &&
    typeof navigator !== 'undefined' &&
    navigator.onLine
  ) {
    const serverPhotos = await fetchServerPlacePhotos(source.placeId, 2, 900, {
      name: source.cafeName,
      address: source.address,
      websiteUri: source.websiteUri,
      lat: source.lat,
      lng: source.lng,
    });
    for (const item of serverPhotos) {
      if (item.streamUrl) {
        const loaded = await loadCorsImage(item.streamUrl);
        if (loaded) return loaded;
      }
      if (item.url) {
        const loaded = await loadCorsImage(item.url);
        if (loaded) return loaded;
      }
    }
  }

  return null;
}

function drawBotanicalSprig(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  scale: number,
  alpha = 0.72,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  ctx.globalAlpha = alpha;

  // Delicate stem
  ctx.strokeStyle = '#5D6E45';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(22, -16, 48, 10, 82, -8);
  ctx.stroke();

  // Leaves along stem
  const leaves: Array<[number, number, number, number, number, string]> = [
    [16, -6, 14, 6, -0.65, '#6F8254'],
    [28, 4, 15, 6.5, 0.75, '#56663F'],
    [42, -5, 16, 6.5, -0.55, '#7C8E5E'],
    [56, 3, 14, 5.5, 0.65, '#5D6E45'],
    [72, -6, 13, 5, -0.3, '#6F8254'],
  ];
  for (const [lx, ly, rx, ry, rot, fill] of leaves) {
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawCoffeeCupRingStain(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
) {
  ctx.save();
  ctx.translate(cx, cy);

  // Soft outer aura
  const grad = ctx.createRadialGradient(0, 0, radius * 0.76, 0, 0, radius * 1.12);
  grad.addColorStop(0, 'rgba(130, 82, 48, 0)');
  grad.addColorStop(0.68, 'rgba(130, 82, 48, 0.055)');
  grad.addColorStop(0.84, 'rgba(116, 69, 39, 0.11)');
  grad.addColorStop(1, 'rgba(130, 82, 48, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.12, 0, Math.PI * 2);
  ctx.fill();

  // Primary rim line
  ctx.strokeStyle = 'rgba(118, 72, 42, 0.14)';
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.94, 0.25, Math.PI * 1.92);
  ctx.stroke();

  // Secondary slight offset arc
  ctx.strokeStyle = 'rgba(132, 86, 54, 0.09)';
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.arc(3, -2, radius * 0.97, -0.6, Math.PI * 1.45);
  ctx.stroke();

  // Tiny coffee droplets
  ctx.fillStyle = 'rgba(118, 72, 42, 0.13)';
  ctx.beginPath();
  ctx.arc(radius * 0.86, radius * 0.54, 4.5, 0, Math.PI * 2);
  ctx.arc(radius * 0.98, radius * 0.42, 2.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawIllustratedCafeFallback(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cafeName: string,
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // Warm parchment & golden-hour window gradient
  const bg = ctx.createLinearGradient(x, y, x + w, y + h);
  bg.addColorStop(0, '#F5EBDC');
  bg.addColorStop(0.55, '#EAD8BF');
  bg.addColorStop(1, '#DEC4A2');
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);

  // Subtle radial glow
  const glow = ctx.createRadialGradient(
    x + w * 0.5,
    y + h * 0.42,
    20,
    x + w * 0.5,
    y + h * 0.46,
    w * 0.65,
  );
  glow.addColorStop(0, 'rgba(255, 246, 224, 0.78)');
  glow.addColorStop(1, 'rgba(255, 246, 224, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x, y, w, h);

  // Arched cafe window silhouette
  const archW = w * 0.42;
  const archH = h * 0.76;
  const archX = x + (w - archW) / 2;
  const archY = y + h * 0.11;
  ctx.strokeStyle = 'rgba(163, 74, 48, 0.36)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(archX, archY + archH);
  ctx.lineTo(archX, archY + archW / 2);
  ctx.arc(archX + archW / 2, archY + archW / 2, archW / 2, Math.PI, 0);
  ctx.lineTo(archX + archW, archY + archH);
  ctx.closePath();
  ctx.fillStyle = 'rgba(252, 247, 238, 0.78)';
  ctx.fill();
  ctx.stroke();

  // Inner arch hairline
  ctx.strokeStyle = 'rgba(163, 74, 48, 0.2)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(archX + archW * 0.5, archY + 12);
  ctx.lineTo(archX + archW * 0.5, archY + archH);
  ctx.stroke();

  // Illustrated ceramic saucer + espresso cup
  const cupX = x + w * 0.5;
  const cupY = y + h * 0.56;
  ctx.fillStyle = 'rgba(59, 42, 32, 0.1)';
  ctx.beginPath();
  ctx.ellipse(cupX, cupY + 46, 76, 18, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FCF8F2';
  ctx.strokeStyle = '#C9B196';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.ellipse(cupX, cupY + 40, 68, 15, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cup handle
  ctx.strokeStyle = '#FBF5EA';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.ellipse(cupX + 46, cupY + 8, 16, 13, 0, -Math.PI * 0.55, Math.PI * 0.55);
  ctx.stroke();
  ctx.strokeStyle = '#C9B196';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Cup body
  ctx.fillStyle = '#FFFCF7';
  ctx.beginPath();
  ctx.moveTo(cupX - 46, cupY - 12);
  ctx.bezierCurveTo(cupX - 44, cupY + 34, cupX - 24, cupY + 42, cupX, cupY + 42);
  ctx.bezierCurveTo(cupX + 24, cupY + 42, cupX + 44, cupY + 34, cupX + 46, cupY - 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Latte crema surface + heart
  ctx.fillStyle = '#A8693B';
  ctx.beginPath();
  ctx.ellipse(cupX, cupY - 12, 42, 13, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#F6E3C4';
  ctx.beginPath();
  ctx.arc(cupX - 6, cupY - 14, 5.5, 0, Math.PI * 2);
  ctx.arc(cupX + 6, cupY - 14, 5.5, 0, Math.PI * 2);
  ctx.moveTo(cupX - 11.5, cupY - 12);
  ctx.lineTo(cupX, cupY - 2);
  ctx.lineTo(cupX + 11.5, cupY - 12);
  ctx.fill();

  // Gentle steam curls
  ctx.strokeStyle = 'rgba(163, 74, 48, 0.36)';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  for (const offset of [-14, 2, 18]) {
    ctx.beginPath();
    ctx.moveTo(cupX + offset, cupY - 30);
    ctx.bezierCurveTo(
      cupX + offset - 7,
      cupY - 46,
      cupX + offset + 7,
      cupY - 58,
      cupX + offset,
      cupY - 72,
    );
    ctx.stroke();
  }

  // Cafe monogram badge
  const initials = getInitials(cafeName);
  ctx.fillStyle = '#3B2A20';
  ctx.font = '600 22px "Work Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${initials}  ·  ILLUSTRATED KEEPSAKE`, cupX, y + h - 28);

  ctx.restore();
}

function drawCupIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  filled: boolean,
) {
  ctx.save();
  ctx.translate(x, y);
  const s = size / 24;
  ctx.scale(s, s);

  // Saucer
  ctx.strokeStyle = filled ? '#A34A30' : '#C9B39A';
  ctx.lineWidth = 2.1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(3, 19.5);
  ctx.lineTo(19, 19.5);
  ctx.stroke();

  // Handle
  ctx.beginPath();
  ctx.arc(17.5, 11.5, 3, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();

  // Cup bowl
  ctx.beginPath();
  ctx.moveTo(4, 7.5);
  ctx.lineTo(17, 7.5);
  ctx.lineTo(17, 13);
  ctx.bezierCurveTo(17, 16.8, 14, 18.2, 10.5, 18.2);
  ctx.bezierCurveTo(7, 18.2, 4, 16.8, 4, 13);
  ctx.closePath();

  if (filled) {
    ctx.fillStyle = '#A34A30';
    ctx.fill();
    ctx.strokeStyle = '#8F3D24';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  } else {
    ctx.fillStyle = 'rgba(255, 252, 246, 0.55)';
    ctx.fill();
    ctx.strokeStyle = '#C9B39A';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }

  // Little steam wisp for filled cups
  if (filled) {
    ctx.strokeStyle = '#A34A30';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(8, 4.5);
    ctx.lineTo(8, 2);
    ctx.moveTo(12, 4.5);
    ctx.lineTo(12, 1.5);
    ctx.stroke();
  }

  ctx.restore();
}

function drawVintageMemoryStamp(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  dateLabel: string,
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(0.18);

  const r = 82;

  // Translucent ink disc
  ctx.fillStyle = 'rgba(250, 241, 228, 0.9)';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  // Outer stamp ring
  ctx.strokeStyle = 'rgba(163, 74, 48, 0.85)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  // Inner dashed ring
  ctx.save();
  ctx.setLineDash([5, 5]);
  ctx.strokeStyle = 'rgba(163, 74, 48, 0.65)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, r - 11, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = 'rgba(163, 74, 48, 0.92)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.font = '700 13px "Work Sans", sans-serif';
  ctx.fillText('CAFE JOURNAL', 0, -29);
  ctx.font = '600 11px "Work Sans", sans-serif';
  ctx.fillText('• MEMORY LOG •', 0, -12);

  // Hairline divider
  ctx.strokeStyle = 'rgba(163, 74, 48, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-42, 3);
  ctx.lineTo(42, 3);
  ctx.stroke();

  // Visit date
  ctx.font = '700 15px "Work Sans", sans-serif';
  ctx.fillText(dateLabel, 0, 24);

  ctx.restore();
}

interface RenderPostcardOptions {
  cafeName: string;
  photo: HTMLImageElement | null;
  visitDate: string;
  showDateStamp: boolean;
  cupRating: number | null;
  orderedDish: string;
  memoryCaption: string;
  selectedTags: string[];
}

function renderMemoryPostcardCanvas(
  canvas: HTMLCanvasElement,
  opts: RenderPostcardOptions,
) {
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

  // 1. Warm parchment background (#F3E9DA) with gentle atmospheric vignette
  const bg = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
  bg.addColorStop(0, '#F6EDE0');
  bg.addColorStop(0.5, '#F3E9DA');
  bg.addColorStop(1, '#EADCC8');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Subtle paper fiber speckling
  ctx.save();
  for (let i = 0; i < 420; i++) {
    const px = ((i * 197 + 43) % 1079) + 0.5;
    const py = ((i * 313 + 71) % 1349) + 0.5;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(59, 42, 32, 0.032)' : 'rgba(255, 251, 244, 0.25)';
    ctx.fillRect(px, py, 2, 2);
  }
  ctx.restore();

  // Delicate coffee-cup ring stain on upper-right background
  drawCoffeeCupRingStain(ctx, CANVAS_W - 155, 245, 96);
  drawCoffeeCupRingStain(ctx, 130, CANVAS_H - 185, 68);

  // Subtle vintage double border
  ctx.strokeStyle = '#C9B195';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(36, 36, CANVAS_W - 72, CANVAS_H - 72);

  ctx.strokeStyle = 'rgba(163, 74, 48, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(50, 50, CANVAS_W - 100, CANVAS_H - 100);

  // Botanical accents framing top and bottom corners
  drawBotanicalSprig(ctx, 76, 94, 0.28, 1.15, 0.65);
  drawBotanicalSprig(ctx, CANVAS_W - 76, 94, Math.PI - 0.28, 1.15, 0.65);
  drawBotanicalSprig(ctx, 84, CANVAS_H - 86, -0.35, 1.0, 0.55);
  drawBotanicalSprig(ctx, CANVAS_W - 84, CANVAS_H - 86, Math.PI + 0.35, 1.0, 0.55);

  // 2. Editorial Header
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#3B2A20';
  ctx.font = '600 36px Fraunces, Georgia, serif';
  ctx.fillText("PRATYASHA'S CAFE JOURNAL", CANVAS_W / 2, 126);

  ctx.fillStyle = '#A34A30';
  ctx.font = '600 20px "Work Sans", sans-serif';
  ctx.fillText('• A MEMORY FROM MY JOURNAL •', CANVAS_W / 2, 162);

  // Decorative hairline rule below header
  ctx.strokeStyle = '#D2BEAA';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(220, 184);
  ctx.lineTo(CANVAS_W - 220, 184);
  ctx.stroke();

  // 3. Slightly Tilted Polaroid Photo Frame
  const polaroidCx = CANVAS_W / 2;
  const polaroidCy = 448;
  const frameW = 736;
  const frameH = 496;
  const padSide = 26;
  const padTop = 26;
  const photoW = frameW - padSide * 2;
  const photoH = 380;

  ctx.save();
  ctx.translate(polaroidCx, polaroidCy);
  ctx.rotate(-0.028);

  // Drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(59, 42, 32, 0.22)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetX = 6;
  ctx.shadowOffsetY = 16;
  ctx.fillStyle = '#FFFCF6';
  ctx.beginPath();
  ctx.roundRect(-frameW / 2, -frameH / 2, frameW, frameH, 8);
  ctx.fill();
  ctx.restore();

  // Polaroid hairline
  ctx.strokeStyle = '#E4D5C3';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-frameW / 2, -frameH / 2, frameW, frameH, 8);
  ctx.stroke();

  // Washi masking tape strip at top center
  ctx.save();
  ctx.rotate(0.045);
  ctx.fillStyle = 'rgba(217, 184, 138, 0.72)';
  ctx.fillRect(-74, -frameH / 2 - 16, 148, 34);
  ctx.restore();

  // Photo aperture
  const px = -frameW / 2 + padSide;
  const py = -frameH / 2 + padTop;
  if (opts.photo) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, photoW, photoH);
    ctx.clip();

    const iw = opts.photo.naturalWidth;
    const ih = opts.photo.naturalHeight;
    const scale = Math.max(photoW / iw, photoH / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(opts.photo, px + (photoW - dw) / 2, py + (photoH - dh) / 2, dw, dh);

    // Gentle warm film glaze
    ctx.fillStyle = 'rgba(243, 233, 218, 0.08)';
    ctx.fillRect(px, py, photoW, photoH);
    ctx.restore();
  } else {
    drawIllustratedCafeFallback(ctx, px, py, photoW, photoH, opts.cafeName);
  }

  // Photo inner border
  ctx.strokeStyle = 'rgba(59, 42, 32, 0.14)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(px, py, photoW, photoH);

  // Handwritten Polaroid chin caption
  ctx.fillStyle = '#6E5B4F';
  ctx.font = '400 32px Caveat, cursive';
  ctx.textAlign = 'center';
  const chinText = opts.orderedDish.trim()
    ? `sipping on ${opts.orderedDish.trim().slice(0, 44)}`
    : 'slow mornings & warm light';
  ctx.fillText(chinText, 0, frameH / 2 - 28);

  ctx.restore();

  // 4. Vintage Stamp overlapping Polaroid corner
  const stampDateLabel = opts.showDateStamp
    ? formatStampDate(opts.visitDate)
    : 'VISITED SPOT';
  drawVintageMemoryStamp(ctx, polaroidCx + 324, polaroidCy + 194, stampDateLabel);

  // 5. Details Below the Polaroid
  let cursorY = 782;
  ctx.textAlign = 'center';

  // Cafe Name in Caveat
  ctx.fillStyle = '#3B2A20';
  ctx.font = '700 58px Caveat, cursive';
  const nameLines = wrapLines(ctx, opts.cafeName || 'Saved Cafe', 860, 2);
  for (const line of nameLines) {
    ctx.fillText(line, CANVAS_W / 2, cursorY);
    cursorY += 52;
  }

  // Date in Caveat
  const formattedDate = opts.showDateStamp ? formatDisplayDate(opts.visitDate) : '';
  if (formattedDate) {
    ctx.fillStyle = '#A34A30';
    ctx.font = '400 32px Caveat, cursive';
    ctx.fillText(formattedDate, CANVAS_W / 2, cursorY - 6);
    cursorY += 32;
  } else {
    cursorY += 4;
  }

  // 1-5 Cup Rating Icons
  const totalCups = 5;
  const cupSize = 34;
  const cupGap = 14;
  const totalRowW = totalCups * cupSize + (totalCups - 1) * cupGap;
  const startCupX = CANVAS_W / 2 - totalRowW / 2;
  const cupY = cursorY - 8;

  for (let i = 1; i <= totalCups; i++) {
    const filled = opts.cupRating !== null && i <= opts.cupRating;
    drawCupIcon(ctx, startCupX + (i - 1) * (cupSize + cupGap), cupY, cupSize, filled);
  }
  cursorY += 52;

  // "What I ordered:" + saved dish
  const cleanDish = opts.orderedDish.trim();
  if (cleanDish) {
    ctx.fillStyle = '#A34A30';
    ctx.font = '600 18px "Work Sans", sans-serif';
    ctx.fillText('WHAT I ORDERED', CANVAS_W / 2, cursorY);
    cursorY += 36;

    ctx.fillStyle = '#3B2A20';
    ctx.font = '400 38px Caveat, cursive';
    const dishLines = wrapLines(ctx, cleanDish, 820, 1);
    ctx.fillText(dishLines[0] ?? cleanDish, CANVAS_W / 2, cursorY);
    cursorY += 44;
  } else {
    cursorY += 10;
  }

  // Personal Memory Note wrapped cleanly in Caveat
  const cleanMemory =
    opts.memoryCaption.trim() ||
    'A quiet corner, a warm cup, and an afternoon worth keeping.';
  ctx.fillStyle = '#3B2A20';
  ctx.font = '400 38px Caveat, cursive';
  const noteLines = wrapLines(ctx, `“${cleanMemory}”`, 840, 3);

  // Subtle decorative divider above note
  ctx.strokeStyle = 'rgba(201, 177, 149, 0.7)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(310, cursorY - 20);
  ctx.lineTo(CANVAS_W - 310, cursorY - 20);
  ctx.stroke();

  cursorY += 12;
  for (const line of noteLines) {
    ctx.fillText(line, CANVAS_W / 2, cursorY);
    cursorY += 42;
  }

  // 6. Subtle Tag Strip & Editorial Footer
  if (opts.selectedTags.length > 0) {
    const tagStrip = opts.selectedTags.join('  ·  ');
    ctx.fillStyle = '#6E5B4F';
    ctx.font = '600 18px "Work Sans", sans-serif';
    const tagLines = wrapLines(ctx, tagStrip, 840, 1);
    ctx.fillText(tagLines[0] ?? tagStrip, CANVAS_W / 2, CANVAS_H - 114);
  }

  ctx.fillStyle = '#8A6D57';
  ctx.font = 'italic 600 22px Fraunces, Georgia, serif';
  ctx.fillText("Captured on Pratyasha's Cafe Journal", CANVAS_W / 2, CANVAS_H - 70);
}

export function buildPostcardSourceFromCafe(
  fav: FavouriteRecord,
  liveCafe: LiveCafe | null,
  ownerCoverUrl?: string | null,
  distanceKm?: number | null,
): PostcardSourceData {
  return {
    placeId: fav.placeId,
    cafeName: liveCafe?.displayName || 'Saved Cafe',
    address: liveCafe?.formattedAddress,
    websiteUri: liveCafe?.websiteURI,
    lat: liveCafe?.location?.lat,
    lng: liveCafe?.location?.lng,
    primaryType: liveCafe?.primaryType,
    rating: liveCafe?.rating ?? null,
    distanceKm: distanceKm ?? null,
    ownerCoverUrl: ownerCoverUrl ?? null,
    placesPhotoUrl: liveCafe?.photoUrl ?? null,
    fallbackPhotoUrls: (liveCafe?.photoCandidates ?? []).slice(1).map((p) => p.thumbUrl),
    fav,
  };
}

export function MemoryPostcardModal({
  open,
  source,
  onClose,
}: MemoryPostcardModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [cafeName, setCafeName] = useState('');
  const [visitDate, setVisitDate] = useState('');
  const [showDateStamp, setShowDateStamp] = useState(true);
  const [cupRating, setCupRating] = useState<number | null>(5);
  const [orderedDish, setOrderedDish] = useState('');
  const [memoryCaption, setMemoryCaption] = useState('');
  const [enabledTags, setEnabledTags] = useState<string[]>([]);
  const [loadedPhoto, setLoadedPhoto] = useState<HTMLImageElement | null>(null);
  const [loadingPhoto, setLoadingPhoto] = useState(false);
  const [fontsReadyTick, setFontsReadyTick] = useState(0);
  const [actionNotice, setActionNotice] = useState('');

  // Collect all candidate vibe / distance tags for the postcard strip
  const availableTags = useMemo(() => {
    if (!source) return [];
    const list: string[] = [];
    if (typeof source.distanceKm === 'number' && Number.isFinite(source.distanceKm)) {
      list.push(formatDistance(source.distanceKm));
    }
    for (const amb of source.fav?.ambienceTags ?? []) {
      const found = AMBIENCE_GROUP_OPTIONS.find((opt) => opt.id === amb);
      if (found) list.push(found.label);
    }
    for (const tag of source.fav?.tags ?? []) {
      const label = formatPersonalTagLabel(tag);
      if (label && !list.some((x) => x.toLowerCase() === label.toLowerCase())) {
        list.push(label);
      }
    }
    if (source.fav?.noise) {
      const noiseLabel =
        source.fav.noise === 'quiet'
          ? 'Quiet vibe'
          : source.fav.noise === 'moderate'
            ? 'Warm chatter'
            : 'Lively buzz';
      if (!list.some((x) => x.toLowerCase() === noiseLabel.toLowerCase())) {
        list.push(noiseLabel);
      }
    }
    if (list.length === 0) {
      list.push('Cozy corner', 'Slow morning', 'Good coffee');
    }
    return list.slice(0, 6);
  }, [source]);

  // Seed state whenever modal opens for a cafe
  useEffect(() => {
    if (!open || !source) return;
    const fav = source.fav;
    const defaultDate = fav?.visitDate || fav?.visitedDate || fav?.savedOn || todayIsoDate();
    const defaultDish = fav?.orderedDish?.trim() || fav?.mustTryItems?.[0] || '';
    const defaultNote = fav?.visitMemory?.trim() || fav?.note?.trim() || '';
    const defaultRating = fav?.cupRating ?? fav?.personalRating ?? 5;

    setCafeName(source.cafeName || 'Saved Cafe');
    setVisitDate(defaultDate);
    setShowDateStamp(true);
    setCupRating(defaultRating);
    setOrderedDish(defaultDish);
    setMemoryCaption(defaultNote);
    setEnabledTags(availableTags.slice(0, 4));
    setActionNotice('');
  }, [open, source, availableTags]);

  // Ensure Google Fonts (Fraunces, Caveat, Work Sans) are ready for canvas rendering
  useEffect(() => {
    if (!open) return;
    let active = true;
    const ensureFonts = async () => {
      if (typeof document !== 'undefined' && 'fonts' in document) {
        try {
          await Promise.all([
            document.fonts.load('600 36px Fraunces'),
            document.fonts.load('400 40px Caveat'),
            document.fonts.load('700 62px Caveat'),
            document.fonts.load('600 20px "Work Sans"'),
          ]);
          await document.fonts.ready;
        } catch {
          // Draw cleanly with available fonts if font loading fails offline
        }
      }
      if (active) {
        setFontsReadyTick((t) => t + 1);
      }
    };
    void ensureFonts();
    return () => {
      active = false;
    };
  }, [open]);

  // Load cafe photo safely with crossOrigin="anonymous" (never tainting canvas)
  useEffect(() => {
    if (!open || !source) return;
    let active = true;
    setLoadedPhoto(null);
    setLoadingPhoto(true);

    void resolveSafePostcardPhoto(source).then((img) => {
      if (!active) return;
      setLoadedPhoto(img);
      setLoadingPhoto(false);
    });

    return () => {
      active = false;
    };
  }, [open, source]);

  // Re-render live canvas preview whenever customized fields or photo/fonts change
  useEffect(() => {
    if (!open || !source || !canvasRef.current) return;
    renderMemoryPostcardCanvas(canvasRef.current, {
      cafeName,
      photo: loadedPhoto,
      visitDate,
      showDateStamp,
      cupRating,
      orderedDish,
      memoryCaption,
      selectedTags: enabledTags,
    });
  }, [
    open,
    source,
    cafeName,
    loadedPhoto,
    visitDate,
    showDateStamp,
    cupRating,
    orderedDish,
    memoryCaption,
    enabledTags,
    fontsReadyTick,
  ]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const toggleTag = (tag: string) => {
    setEnabledTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag],
    );
  };

  const getPngBlob = useCallback(async (): Promise<Blob | null> => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    return new Promise((resolve) => {
      try {
        canvas.toBlob((blob) => resolve(blob), 'image/png', 1);
      } catch {
        resolve(null);
      }
    });
  }, []);

  const triggerDownloadFromBlob = useCallback(
    (blob: Blob) => {
      const fileName = `cafe-memory-${slugifyFileName(cafeName)}.png`;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setActionNotice(`Saved ${fileName}`);
    },
    [cafeName],
  );

  const handleDownloadPostcard = async () => {
    const blob = await getPngBlob();
    if (!blob) {
      setActionNotice('Could not generate PNG right now.');
      return;
    }
    triggerDownloadFromBlob(blob);
  };

  const handleSharePostcard = async () => {
    const blob = await getPngBlob();
    if (!blob) {
      setActionNotice('Could not prepare postcard for sharing.');
      return;
    }

    const fileName = `cafe-memory-${slugifyFileName(cafeName)}.png`;
    const file = new File([blob], fileName, {type: 'image/png'});
    const shareTitle = `${cafeName || 'Cafe'} · Pratyasha's Cafe Journal`;
    const shareText = memoryCaption.trim()
      ? `${cafeName}: "${memoryCaption.trim()}"`
      : `A coffee memory from ${cafeName || "Pratyasha's Cafe Journal"}`;

    const nav = navigator as Navigator & {
      canShare?: (data: ShareData) => boolean;
    };

    if (typeof nav.share === 'function') {
      try {
        if (typeof nav.canShare === 'function' && nav.canShare({files: [file]})) {
          await nav.share({
            title: shareTitle,
            text: shareText,
            files: [file],
          });
          setActionNotice('Postcard shared!');
          return;
        }
        await nav.share({
          title: shareTitle,
          text: shareText,
        });
        // Also save PNG so the user still has the visual postcard when file sharing isn't supported
        triggerDownloadFromBlob(blob);
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
      }
    }

    triggerDownloadFromBlob(blob);
  };

  if (!open || !source || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="memory-postcard-title"
      onClick={onClose}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#1E1510]/65 dark:bg-black/80 backdrop-blur-[2px] p-3 sm:p-5 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="box-border w-full max-w-4xl max-h-[92vh] overflow-y-auto m-auto p-6 rounded-3xl border-[1.5px] border-[#D4B59E] dark:border-[#5C4537] bg-[#F3E9DA] dark:bg-[#2B1E17] shadow-[0_24px_60px_rgba(30,21,16,0.38)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 pb-4 mb-5 border-b border-[#DFCCB8] dark:border-[#4A372B]">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A34A30] dark:text-[#E08A68]">
              Memory Postcard Generator
            </p>
            <h2
              id="memory-postcard-title"
              className="font-display text-lg sm:text-xl font-semibold text-[#3B2A20] dark:text-[#F3E9DA]"
            >
              Create a keepsake postcard
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Memory Postcard Generator"
            className="w-9 h-9 rounded-full border border-[#DFCCB8] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#2B1E17] text-[#6E5B4F] dark:text-[#C8B6A4] hover:text-[#3B2A20] dark:hover:text-[#F3E9DA] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Two-Column Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
          {/* Live 4:5 Canvas Preview */}
          <div className="lg:col-span-6 flex flex-col items-center min-w-0">
            <div className="relative inline-flex max-w-full justify-center">
              <canvas
                ref={canvasRef}
                aria-label={`Memory postcard preview for ${cafeName}`}
                className="block max-w-full w-auto h-auto max-h-[60vh] object-contain rounded-2xl border border-[#D4B59E] dark:border-[#5C4537] bg-[#F3E9DA] shadow-[0_14px_34px_rgba(59,42,32,0.22)]"
              />
              {loadingPhoto && (
                <div className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-full bg-[#3B2A20]/80 text-[#FFFCF6] text-[10px] font-medium inline-flex items-center gap-1.5">
                  <Camera className="w-3 h-3 animate-pulse" aria-hidden="true" />
                  <span>Preparing Polaroid…</span>
                </div>
              )}
            </div>
            <p className="text-[11px] text-[#6E5B4F] dark:text-[#C8B6A4] mt-2 text-center">
              4:5 high-res keepsake (1080 × 1350 PNG) · ready for Stories &amp; WhatsApp
            </p>
          </div>

            {/* Customization & Export Controls */}
            <div className="lg:col-span-6 space-y-4 min-w-0">
              <div className="rounded-2xl border border-[#DFCCB8] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#221812] p-4 sm:p-5 space-y-4">
                <div>
                  <label
                    htmlFor="postcard-cafe-name"
                    className="block text-xs font-semibold text-[#3B2A20] dark:text-[#F3E9DA] mb-1.5"
                  >
                    Cafe name
                  </label>
                  <input
                    id="postcard-cafe-name"
                    type="text"
                    maxLength={80}
                    value={cafeName}
                    onChange={(e) => setCafeName(e.target.value)}
                    placeholder="Cafe name"
                    className="w-full min-h-[38px] rounded-xl border border-[#DFCCB8] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#2B1E17] px-3.5 py-1.5 text-xs sm:text-sm text-[#3B2A20] dark:text-[#F3E9DA] focus:outline-none focus:border-[#A34A30] focus:ring-2 focus:ring-[#A34A30]/20"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="postcard-visit-date"
                        className="text-xs font-semibold text-[#3B2A20] dark:text-[#F3E9DA]"
                      >
                        Visit date stamp
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowDateStamp((prev) => !prev)}
                        aria-pressed={showDateStamp}
                        className="text-[11px] font-medium text-[#A34A30] dark:text-[#E08A68] hover:underline cursor-pointer"
                      >
                        {showDateStamp ? 'Shown' : 'Hidden'}
                      </button>
                    </div>
                    <div className="relative flex items-center">
                      <Calendar
                        className="w-3.5 h-3.5 text-[#A34A30] dark:text-[#E08A68] absolute left-3 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="postcard-visit-date"
                        type="date"
                        value={visitDate}
                        max={todayIsoDate()}
                        disabled={!showDateStamp}
                        onChange={(e) => setVisitDate(e.target.value)}
                        className="w-full min-h-[38px] pl-8 pr-3 py-1 rounded-xl border border-[#DFCCB8] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#2B1E17] text-xs font-medium text-[#3B2A20] dark:text-[#F3E9DA] tabular-nums disabled:opacity-50 focus:outline-none focus:border-[#A34A30]"
                      />
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-[#3B2A20] dark:text-[#F3E9DA] mb-1.5">
                      Cup rating
                    </span>
                    <div className="flex items-center gap-1.5" role="group" aria-label="Postcard cup rating">
                      {[1, 2, 3, 4, 5].map((cup) => {
                        const active = cupRating !== null && cup <= cupRating;
                        return (
                          <button
                            key={cup}
                            type="button"
                            onClick={() => setCupRating(cupRating === cup ? null : cup)}
                            aria-label={`Set ${cup} out of 5 coffee cups`}
                            aria-pressed={cupRating === cup}
                            className={`w-8 h-8 rounded-full border flex items-center justify-center transition-all cursor-pointer ${
                              active
                                ? 'bg-[#A34A30] border-[#A34A30] text-white dark:bg-[#C86D4D] dark:border-[#C86D4D] dark:text-[#1E1510]'
                                : 'bg-[#FAF5ED] border-[#DFCCB8] text-[#8C6A52] hover:border-[#A34A30] dark:bg-[#2B1E17] dark:border-[#4A372B] dark:text-[#C8B6A4]'
                            }`}
                          >
                            <Coffee className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="postcard-ordered-dish"
                    className="block text-xs font-semibold text-[#3B2A20] dark:text-[#F3E9DA] mb-1.5"
                  >
                    What I ordered
                  </label>
                  <input
                    id="postcard-ordered-dish"
                    type="text"
                    maxLength={100}
                    value={orderedDish}
                    onChange={(e) => setOrderedDish(e.target.value)}
                    placeholder="e.g., Iced Pour Over & Almond Croissant"
                    className="w-full min-h-[38px] rounded-xl border border-[#DFCCB8] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#2B1E17] px-3.5 py-1.5 text-xs sm:text-sm text-[#3B2A20] dark:text-[#F3E9DA] focus:outline-none focus:border-[#A34A30] focus:ring-2 focus:ring-[#A34A30]/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="postcard-memory-caption"
                    className="block text-xs font-semibold text-[#3B2A20] dark:text-[#F3E9DA] mb-1.5"
                  >
                    Memory caption
                  </label>
                  <textarea
                    id="postcard-memory-caption"
                    rows={3}
                    maxLength={220}
                    value={memoryCaption}
                    onChange={(e) => setMemoryCaption(e.target.value)}
                    placeholder="Sunbeams through the window, rain outside, best iced latte in town..."
                    className="w-full rounded-xl border border-[#DFCCB8] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#2B1E17] px-3.5 py-2 text-xs sm:text-sm text-[#3B2A20] dark:text-[#F3E9DA] focus:outline-none focus:border-[#A34A30] focus:ring-2 focus:ring-[#A34A30]/20"
                  />
                </div>

                <div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3B2A20] dark:text-[#F3E9DA] mb-2">
                    <Tag className="w-3.5 h-3.5 text-[#A34A30] dark:text-[#E08A68]" aria-hidden="true" />
                    Vibe tags on postcard
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {availableTags.map((tag) => {
                      const active = enabledTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleTag(tag)}
                          className={`inline-flex items-center gap-1 px-3 py-1.5 min-h-[34px] rounded-full border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-[#3B2A20] text-[#FFFCF8] border-[#3B2A20] dark:bg-[#C86D4D] dark:text-[#1E1510] dark:border-[#C86D4D]'
                              : 'bg-[#FAF5ED] text-[#5C493C] border-[#DFCCB8] hover:border-[#A34A30] dark:bg-[#2B1E17] dark:text-[#C8B6A4] dark:border-[#4A372B]'
                          }`}
                        >
                          {active && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Export Actions */}
              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleDownloadPostcard()}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] rounded-full bg-[#A34A30] dark:bg-[#C86D4D] text-white dark:text-[#1E1510] text-sm font-semibold hover:bg-[#8B3D26] dark:hover:bg-[#D57C5D] transition-colors cursor-pointer shadow-[0_6px_18px_rgba(163,74,48,0.26)] whitespace-nowrap"
                >
                  <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Download Postcard
                </button>

                <button
                  type="button"
                  onClick={() => void handleSharePostcard()}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] rounded-full border border-[#3B2A20] dark:border-[#DFCCB8] bg-[#3B2A20] dark:bg-[#F3E9DA] text-[#FFFCF8] dark:text-[#2B1E17] text-sm font-semibold hover:bg-[#271B14] dark:hover:bg-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Share
                </button>
              </div>

              {actionNotice && (
                <p
                  role="status"
                  aria-live="polite"
                  className="text-xs font-medium text-[#4F6F52] dark:text-[#8FC093] text-center sm:text-left"
                >
                  {actionNotice}
                </p>
              )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
