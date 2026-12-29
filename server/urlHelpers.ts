import dns from 'node:dns/promises';
import net from 'node:net';

export function isPrivateOrReservedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    const norm = ip.toLowerCase();
    if (norm === '::' || norm === '::1') return true;
    if (norm.startsWith('fe80:') || norm.startsWith('fc') || norm.startsWith('fd')) return true;
    if (norm.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(norm.slice(7));
    }
    return false;
  }
  return true;
}

export async function validatePublicHttpUrl(rawUrl: string): Promise<URL | null> {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return null;
    }
    if (net.isIP(host)) {
      return isPrivateOrReservedIp(host) ? null : parsed;
    }
    const records = await dns.lookup(host, {all: true});
    if (!records || records.length === 0) return null;
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function stripHtmlToReadableText(html: string): string {
  const jsonLdBlocks: string[] = [];
  const jsonLdRegex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = jsonLdRegex.exec(html)) !== null && jsonLdBlocks.length < 4) {
    const raw = match[1]?.trim() ?? '';
    if (/menu|hasMenu|MenuItem|price|offers/i.test(raw)) {
      jsonLdBlocks.push(raw.slice(0, 4000));
    }
  }

  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<\/(p|div|li|tr|h1|h2|h3|h4|h5|h6|section|article|br)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#8377;|&rsquo;/gi, (m) => (m === '&#8377;' ? '₹' : "'"))
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const combined =
    jsonLdBlocks.length > 0
      ? `Structured Menu Data:\n${jsonLdBlocks.join('\n')}\n\nPage Text:\n${text}`
      : text;
  return combined.slice(0, 14000);
}

export function findSameOriginMenuLink(html: string, baseUrl: URL): string | null {
  const hrefRegex = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  let fallbackCandidate: string | null = null;
  while ((match = hrefRegex.exec(html)) !== null) {
    const rawHref = (match[1] ?? '').trim();
    const anchorText = (match[2] ?? '').replace(/<[^>]+>/g, ' ').trim();
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:')) {
      continue;
    }
    if (!/menu|beverages|coffee|food|order/i.test(`${rawHref} ${anchorText}`)) {
      continue;
    }
    try {
      const resolved = new URL(rawHref, baseUrl);
      if (resolved.origin !== baseUrl.origin) continue;
      if (resolved.href === baseUrl.href) continue;
      if (/menu/i.test(resolved.pathname) || /^menu$/i.test(anchorText)) {
        return resolved.href;
      }
      if (!fallbackCandidate) fallbackCandidate = resolved.href;
    } catch {
      // Ignore malformed links
    }
  }
  return fallbackCandidate;
}
