import {formatPersonalTagLabel} from './moodTags';
import {buildDirectionsUrl} from './places';
import type {FavouriteRecord, LiveCafe} from './types';

const PERSONAL_TAG_LABELS: Record<string, string> = {
  wifi: 'Good WiFi',
  sockets: 'Power sockets',
  aesthetic: 'Aesthetic',
  budget: 'Budget-friendly',
  great_coffee: 'Great coffee',
};

export function formatShareableCafeSummary(
  cafe: LiveCafe,
  favourite?: FavouriteRecord,
): string {
  const lines: string[] = [];

  lines.push(`*${cafe.displayName}*`);

  const ratingPart =
    cafe.rating !== null
      ? `★ ${cafe.rating.toFixed(1)} (${cafe.userRatingCount.toLocaleString()} reviews)`
      : 'No rating yet';
  lines.push(ratingPart);

  if (cafe.formattedAddress) {
    lines.push(`📍 ${cafe.formattedAddress}`);
  }

  if (favourite) {
    const vibes: string[] = [];
    if (favourite.noise) {
      vibes.push(`${favourite.noise} vibe`);
    }
    for (const tag of favourite.tags) {
      const formatted = PERSONAL_TAG_LABELS[tag] ?? formatPersonalTagLabel(tag);
      if (formatted) {
        vibes.push(formatted);
      }
    }
    if (vibes.length > 0) {
      lines.push(`✨ Vibe: ${vibes.join(', ')}`);
    }
    if (favourite.mustTryItems && favourite.mustTryItems.length > 0) {
      lines.push(`☕ Must-try: ${favourite.mustTryItems.join(', ')}`);
    }
    if (favourite.visitMemory?.trim()) {
      lines.push(`📝 Note: "${favourite.visitMemory.trim()}"`);
    } else if (favourite.note.trim()) {
      lines.push(`📝 Note: "${favourite.note.trim()}"`);
    }
  }

  lines.push(`🗺️ ${buildDirectionsUrl(cafe)}`);

  return lines.join('\n');
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
