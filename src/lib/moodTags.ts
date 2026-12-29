const LEGACY_TAG_LABELS: Record<string, string> = {
  wifi: 'Good WiFi',
  sockets: 'Power sockets',
  aesthetic: 'Aesthetic',
  budget: 'Budget-friendly',
  great_coffee: 'Great coffee',
};

const TAG_ALIAS_GROUPS: Record<string, string[]> = {
  wifi: ['wifi', 'good wifi', 'fast wifi'],
  sockets: ['sockets', 'power sockets', 'plug points', 'outlets'],
  aesthetic: ['aesthetic', 'cozy', 'cozy corner'],
  budget: ['budget', 'budget friendly', 'budget-friendly', 'affordable'],
  great_coffee: ['great_coffee', 'good coffee', 'great coffee', 'specialty coffee'],
};

export const MOOD_TAG_SUGGESTIONS: string[] = [
  'quiet corner',
  'good coffee',
  'window seat',
  'good wifi',
  'power sockets',
  'aesthetic',
  'budget friendly',
];

export function formatPersonalTagLabel(tag: string): string {
  const key = tag.trim().toLowerCase();
  return LEGACY_TAG_LABELS[key] ?? tag.trim();
}

export function sanitizePersonalTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, 40);
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(trimmed);
    if (out.length >= 15) break;
  }
  return out;
}

export function hasPersonalTag(tags: string[] | undefined, target: string): boolean {
  if (!tags || tags.length === 0) return false;
  const aliases = TAG_ALIAS_GROUPS[target.toLowerCase()] ?? [target.toLowerCase()];
  const normalized = tags.map((t) => t.trim().toLowerCase());
  return normalized.some((t) => aliases.includes(t));
}
