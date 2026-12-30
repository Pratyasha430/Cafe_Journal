import express, {type Request, type Response} from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import {fileURLToPath} from 'url';
import {mapOsmElementToCafe, type OverpassElement} from './server/osmHelpers.js';
import {
  findSameOriginMenuLink,
  stripHtmlToReadableText,
  validatePublicHttpUrl,
} from './server/urlHelpers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const OSM_USER_AGENT = 'CafeJournalApp/1.0 (https://github.com/cafe-finder)';

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

interface CachedServerPhoto {
  photoName: string;
  url: string;
  streamUrl?: string;
  attribution: {displayName: string; uri: string | null} | null;
}

interface PlaceExtraMeta {
  isOpenNow?: boolean | null;
  weekdayDescriptions?: string[];
  rating?: number | null;
  userRatingCount?: number;
  reviews?: Array<{
    authorName: string;
    authorUri?: string | null;
    rating: number | null;
    relativeTime: string;
    text: string;
  }>;
}

interface PlacePhotoBundleResponse {
  photos: CachedServerPhoto[];
  meta?: PlaceExtraMeta;
}

const PLACE_PHOTO_CACHE_TTL_MS = 30 * 60 * 1000;
const PLACE_PHOTO_EMPTY_TTL_MS = 30 * 1000;
const placePhotoServerCache = new Map<
  string,
  {expiresAt: number; photos: CachedServerPhoto[]; meta?: PlaceExtraMeta}
>();
const placePhotoInflight = new Map<string, Promise<PlacePhotoBundleResponse>>();

interface CachedPlaceMetadata {
  name: string;
  address: string;
  websiteUri: string;
  lat?: number;
  lng?: number;
  expiresAt: number;
}
const placeMetadataCache = new Map<string, CachedPlaceMetadata>();
let placesMediaQuotaBlockedUntil = 0;

async function fetchWebsiteMenuContent(
  rawWebsiteUri: string,
): Promise<{text: string; sourceUrls: string[]} | null> {
  const startUrl = await validatePublicHttpUrl(rawWebsiteUri);
  if (!startUrl) return null;

  const fetchText = async (target: URL): Promise<{html: string; finalUrl: string} | null> => {
    try {
      const resp = await fetch(target.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(4500),
        headers: {
          'User-Agent': 'CafeJournalMenuReader/1.0',
          Accept: 'text/html,application/xhtml+xml',
        },
      });
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc) return null;
        const nextUrl = await validatePublicHttpUrl(new URL(loc, target).toString());
        if (!nextUrl) return null;
        const redirected = await fetch(nextUrl.toString(), {
          method: 'GET',
          redirect: 'error',
          signal: AbortSignal.timeout(4000),
          headers: {
            'User-Agent': 'CafeJournalMenuReader/1.0',
            Accept: 'text/html,application/xhtml+xml',
          },
        });
        if (!redirected.ok) return null;
        const ct = redirected.headers.get('content-type') || '';
        if (!ct.includes('text/html') && !ct.includes('application/xhtml')) return null;
        return {html: (await redirected.text()).slice(0, 220000), finalUrl: nextUrl.toString()};
      }
      if (!resp.ok) return null;
      const ct = resp.headers.get('content-type') || '';
      if (!ct.includes('text/html') && !ct.includes('application/xhtml')) return null;
      return {html: (await resp.text()).slice(0, 220000), finalUrl: target.toString()};
    } catch {
      return null;
    }
  };

  const home = await fetchText(startUrl);
  if (!home) return null;

  const sourceUrls = [home.finalUrl];
  let combinedText = stripHtmlToReadableText(home.html);

  const menuLink = findSameOriginMenuLink(home.html, new URL(home.finalUrl));
  if (menuLink) {
    const validMenuUrl = await validatePublicHttpUrl(menuLink);
    if (validMenuUrl) {
      const menuPage = await fetchText(validMenuUrl);
      if (menuPage) {
        sourceUrls.push(menuPage.finalUrl);
        const menuText = stripHtmlToReadableText(menuPage.html);
        if (menuText.length > 80) {
          combinedText = `${menuText}\n\n${combinedText}`.slice(0, 16000);
        }
      }
    }
  }

  const looksMenuLike =
    /(?:₹|\$|€|£|rs\.?\s*\d|inr\s*\d|\d{2,4}\s*\/-|espresso|latte|cappuccino|americano|croissant|cheesecake|menu)/i.test(
      combinedText,
    );
  if (!looksMenuLike || combinedText.length < 120) {
    return null;
  }

  return {text: combinedText, sourceUrls};
}

interface GalleryMediaItem {
  url: string;
  thumbUrl?: string;
  proxyUrl?: string;
  caption?: string;
  label?: string;
  price?: string;
}

interface ZomatoMediaBundle {
  restaurantUrl: string;
  orderUrl: string;
  menuUrl: string;
  venuePhotos: CachedServerPhoto[];
  menuBoardPhotos: GalleryMediaItem[];
  foodPhotos: GalleryMediaItem[];
  menuItems: Array<{
    category: string;
    name: string;
    price: string;
    description: string;
    photoUrl?: string;
  }>;
  meta?: PlaceExtraMeta;
}

const NAME_STOP_WORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'of',
  'cafe',
  'coffee',
  'roasters',
  'roastery',
  'bakery',
  'kitchen',
  'restaurant',
  'bistro',
  'house',
  'bar',
  'lounge',
]);

function tokenizeMeaningful(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2);
}

function restaurantNamesMatch(candidateName: string, targetName: string): boolean {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/\bmia\s+amore\b/g, 'mio amore')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const a = norm(candidateName);
  const b = norm(targetName);
  if (!a || !b) return false;
  if (a.includes(b) || b.includes(a)) return true;

  // Support slash-separated aliases such as "Mia Amore/Mongini's"
  if (targetName.includes('/')) {
    const parts = targetName
      .split('/')
      .map((p) => p.trim())
      .filter((p) => p.length >= 3);
    if (parts.some((p) => restaurantNamesMatch(candidateName, p))) return true;
  }

  const aTokens = tokenizeMeaningful(a).filter((t) => !NAME_STOP_WORDS.has(t));
  const bTokens = tokenizeMeaningful(b).filter((t) => !NAME_STOP_WORDS.has(t));
  const refA = aTokens.length > 0 ? aTokens : tokenizeMeaningful(a);
  const refB = bTokens.length > 0 ? bTokens : tokenizeMeaningful(b);
  if (refA.length === 0 || refB.length === 0) return false;

  const matches = refB.filter((t) => refA.some((c) => c === t || (t.length >= 4 && c.includes(t)))).length;
  return matches >= Math.max(1, Math.ceil(refB.length * 0.6));
}

function scoreDishMatch(itemName: string, itemDesc: string, dishQuery: string): number {
  const tokens = tokenizeMeaningful(dishQuery);
  if (tokens.length === 0) return 1;
  const lowerName = itemName.toLowerCase();
  const lowerDesc = itemDesc.toLowerCase();
  let score = 0;
  if (lowerName.includes(dishQuery.toLowerCase().trim())) {
    score += 50;
  }
  for (const t of tokens) {
    if (lowerName.includes(t)) score += 15;
    else if (lowerDesc.includes(t)) score += 4;
  }
  return score;
}

function formatInr(amount: number): string {
  const rounded = Math.round(amount * 100) / 100;
  if (Number.isInteger(rounded)) {
    return `₹${rounded.toLocaleString('en-IN')}`;
  }
  return `₹${rounded.toFixed(2)}`;
}

function extractAreaCandidates(address: string): string[] {
  if (!address) return [];
  const parts = address
    .split(',')
    .map((p) => p.replace(/\b\d{5,6}\b/g, '').trim())
    .filter(
      (p) =>
        p.length >= 3 &&
        !/^(india|west bengal|karnataka|maharashtra|delhi|tamil nadu|telangana|usa|uk)$/i.test(p),
    );
  const reversed = [...parts].reverse();
  return Array.from(new Set(reversed)).slice(0, 4);
}

function isLikelyDecorativeImageUrl(urlStr: string): boolean {
  const lower = urlStr.toLowerCase();
  return (
    !lower.startsWith('https://') ||
    /\.(svg|ico)(\?|$)/i.test(lower) ||
    /(favicon|sprite|logo|placeholder|avatar|icon|pixel|spacer|1x1|badge|loading)/i.test(lower)
  );
}

async function fetchWebsiteMedia(rawWebsiteUri: string): Promise<{
  venuePhotos: CachedServerPhoto[];
  foodPhotos: GalleryMediaItem[];
  menuBoardPhotos: GalleryMediaItem[];
}> {
  const empty = {venuePhotos: [], foodPhotos: [], menuBoardPhotos: []};
  if (!rawWebsiteUri) return empty;
  const startUrl = await validatePublicHttpUrl(rawWebsiteUri);
  if (!startUrl) return empty;

  const fetchHtml = async (target: URL): Promise<{html: string; baseUrl: URL} | null> => {
    try {
      const resp = await fetch(target.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(4000),
        headers: {
          'User-Agent': 'CafeJournalMediaReader/1.0',
          Accept: 'text/html,application/xhtml+xml',
        },
      });
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc) return null;
        const nextUrl = await validatePublicHttpUrl(new URL(loc, target).toString());
        if (!nextUrl) return null;
        const red = await fetch(nextUrl.toString(), {
          method: 'GET',
          redirect: 'error',
          signal: AbortSignal.timeout(3500),
          headers: {
            'User-Agent': 'CafeJournalMediaReader/1.0',
            Accept: 'text/html,application/xhtml+xml',
          },
        });
        if (!red.ok) return null;
        const ct = red.headers.get('content-type') || '';
        if (!ct.includes('text/html') && !ct.includes('application/xhtml')) return null;
        return {html: (await red.text()).slice(0, 220000), baseUrl: nextUrl};
      }
      if (!resp.ok) return null;
      const ct = resp.headers.get('content-type') || '';
      if (!ct.includes('text/html') && !ct.includes('application/xhtml')) return null;
      return {html: (await resp.text()).slice(0, 220000), baseUrl: target};
    } catch {
      return null;
    }
  };

  const page = await fetchHtml(startUrl);
  if (!page) return empty;

  const seenUrls = new Set<string>();
  const venuePhotos: CachedServerPhoto[] = [];
  const foodPhotos: GalleryMediaItem[] = [];
  const menuBoardPhotos: GalleryMediaItem[] = [];

  const pushUrl = (
    raw: string,
    hint: string,
    bucket: 'venue' | 'food' | 'menu',
  ) => {
    if (!raw || raw.startsWith('data:')) return;
    try {
      const resolved = new URL(raw.trim(), page.baseUrl).toString();
      if (isLikelyDecorativeImageUrl(resolved) || seenUrls.has(resolved)) return;
      seenUrls.add(resolved);
      if (bucket === 'menu' || /\bmenu\b/i.test(`${resolved} ${hint}`)) {
        menuBoardPhotos.push({
          url: resolved,
          thumbUrl: resolved,
          caption: hint || 'Official website menu',
          label: 'Website menu',
        });
      } else if (
        bucket === 'food' ||
        /(coffee|espresso|latte|food|dish|cake|pastry|croissant|brunch|drink|dessert|bakery)/i.test(
          `${resolved} ${hint}`,
        )
      ) {
        foodPhotos.push({
          url: resolved,
          thumbUrl: resolved,
          caption: hint || 'Official website dish',
          label: 'Official site',
        });
      }
      if (venuePhotos.length < 6 && bucket !== 'menu') {
        venuePhotos.push({
          photoName: `web_${venuePhotos.length + 1}`,
          url: resolved,
          attribution: {displayName: 'Official website', uri: page.baseUrl.origin},
        });
      }
    } catch {
      // Ignore invalid URLs
    }
  };

  // og:image & twitter:image
  const metaRegex = /<meta[^>]+(?:property|name)=["'](?:og:image|og:image:secure_url|twitter:image)["'][^>]+content=["']([^"']+)["'][^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = metaRegex.exec(page.html)) !== null) {
    if (m[1]) pushUrl(m[1], 'Official website preview', 'venue');
  }
  const metaRevRegex = /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|og:image:secure_url|twitter:image)["'][^>]*>/gi;
  while ((m = metaRevRegex.exec(page.html)) !== null) {
    if (m[1]) pushUrl(m[1], 'Official website preview', 'venue');
  }

  // <img> tags
  const imgRegex = /<img[^>]+>/gi;
  while ((m = imgRegex.exec(page.html)) !== null && seenUrls.size < 16) {
    const tag = m[0];
    const srcMatch = /(?:src|data-src|data-lazy-src)=["']([^"']+)["']/i.exec(tag);
    const altMatch = /alt=["']([^"']*)["']/i.exec(tag);
    if (srcMatch?.[1]) {
      pushUrl(srcMatch[1], altMatch?.[1] || '', 'venue');
    }
  }

  return {
    venuePhotos: venuePhotos.slice(0, 6),
    foodPhotos: foodPhotos.slice(0, 8),
    menuBoardPhotos: menuBoardPhotos.slice(0, 6),
  };
}

const zomatoBundleCache = new Map<string, {expiresAt: number; bundle: ZomatoMediaBundle | null}>();
const zomatoBundleInflight = new Map<string, Promise<ZomatoMediaBundle | null>>();
const ZOMATO_BUNDLE_TTL_MS = 15 * 60 * 1000;

async function fetchZomatoRestaurantBundle(params: {
  name: string;
  address: string;
}): Promise<ZomatoMediaBundle | null> {
  const {name, address} = params;
  if (!name) return null;

  const key = `${name.toLowerCase().trim()}|${address.toLowerCase().trim().slice(0, 80)}`;
  const cached = zomatoBundleCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.bundle;
  }
  const existing = zomatoBundleInflight.get(key);
  if (existing) {
    return existing;
  }

  const run = async (): Promise<ZomatoMediaBundle | null> => {
    const headers = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36',
      Accept: 'application/json',
    };

    try {
      const areaCandidates = extractAreaCandidates(address);
      if (areaCandidates.length === 0) return null;

      let entityId: number | string | null = null;
      let entityType = 'city';

      for (const hint of areaCandidates) {
        const locRes = await fetch(
          `https://www.zomato.com/webroutes/location/search?q=${encodeURIComponent(hint)}`,
          {headers, signal: AbortSignal.timeout(3500)},
        ).catch(() => null);
        if (!locRes || !locRes.ok) continue;
        const locJson = (await locRes.json()) as {
          locationSuggestions?: Array<{
            entity_id?: number | string;
            entity_type?: string;
          }>;
        };
        const suggestions = locJson?.locationSuggestions ?? [];
        const picked =
          suggestions.find((s) => s.entity_type === 'city') ??
          suggestions.find((s) => s.entity_type === 'subzone' || s.entity_type === 'zone') ??
          suggestions[0];
        if (picked?.entity_id && picked?.entity_type) {
          entityId = picked.entity_id;
          entityType = picked.entity_type;
          break;
        }
      }

      const areaWords = tokenizeMeaningful(address).slice(0, 4);
      let cleanPath: string | null = null;

      if (entityId) {
        const autoRes = await fetch(
          `https://www.zomato.com/webroutes/search/autoSuggest?q=${encodeURIComponent(
            name,
          )}&entityId=${encodeURIComponent(String(entityId))}&entityType=${encodeURIComponent(entityType)}`,
          {headers, signal: AbortSignal.timeout(4000)},
        ).catch(() => null);
        if (autoRes && autoRes.ok) {
          const autoJson = (await autoRes.json()) as {
            results?: Array<{
              entityType?: string;
              info?: {name?: string};
              actionInfo?: {clickUrl?: string};
              items?: Array<{
                entityType?: string;
                info?: {name?: string};
                actionInfo?: {clickUrl?: string};
              }>;
            }>;
          };

          const flatEntries: Array<{name: string; clickUrl: string}> = [];
          for (const resItem of autoJson?.results ?? []) {
            if (resItem.entityType === 'restaurant' && resItem.info?.name && resItem.actionInfo?.clickUrl) {
              flatEntries.push({name: resItem.info.name, clickUrl: resItem.actionInfo.clickUrl});
            }
            if (Array.isArray(resItem.items)) {
              for (const sub of resItem.items) {
                if (sub.info?.name && sub.actionInfo?.clickUrl) {
                  flatEntries.push({name: sub.info.name, clickUrl: sub.actionInfo.clickUrl});
                }
              }
            }
          }

          const matchedRestaurants = flatEntries.filter((entry) => restaurantNamesMatch(entry.name, name));
          if (matchedRestaurants.length > 0) {
            matchedRestaurants.sort((a, b) => {
              const aHits = areaWords.filter((w) => a.clickUrl.toLowerCase().includes(w)).length;
              const bHits = areaWords.filter((w) => b.clickUrl.toLowerCase().includes(w)).length;
              return bHits - aHits;
            });
            cleanPath = matchedRestaurants[0].clickUrl
              .replace(/^\/[a-z]{2}-[a-z]{2}\//i, '/')
              .replace(/\/+$/, '');
          }
        }
      }

      // Direct slug fallback for towns where Zomato location/search returns entity_id: 0 (e.g. Kalyani -> /kolkata/mio-amore-kalyani)
      const slugify = (s: string) =>
        s
          .toLowerCase()
          .replace(/['’]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '');

      if (!cleanPath) {
        const nameParts = name
          .split('/')
          .flatMap((part) => [part.trim(), (part.split(' - ')[0] || '').trim()])
          .filter((s) => s.length >= 2);
        const nameSlugs = Array.from(
          new Set(
            nameParts
              .flatMap((p) => {
                const base = slugify(p);
                const fixedBrand = base.replace(/^mia-amore$/, 'mio-amore');
                return [base, fixedBrand];
              })
              .filter((s) => s.length >= 2),
          ),
        );
        const areaSlugs = Array.from(
          new Set(
            areaCandidates
              .map(slugify)
              .flatMap((s) => (s.endsWith('-city') ? [s.replace(/-city$/, ''), s] : [s]))
              .filter((s) => s.length >= 3),
          ),
        );
        const citySlugs = Array.from(
          new Set([
            ...areaSlugs.slice(-1),
            ...( /west bengal|kalyani|howrah|salt lake|new town|barasat|serampore|halisahar|naihati|bandel|chinsurah/i.test(address)
              ? ['kolkata']
              : []),
            ...( /navi mumbai|thane|kalyan|panvel/i.test(address) ? ['mumbai'] : []),
            ...( /noida|gurgaon|gurugram|ghaziabad|faridabad/i.test(address) ? ['ncr'] : []),
          ]),
        ).slice(0, 2);

        const candidatePaths: string[] = [];
        for (const cSlug of citySlugs) {
          for (const aSlug of areaSlugs.slice(0, 3)) {
            if (!aSlug || aSlug === cSlug) continue;
            for (const nSlug of nameSlugs) {
              const p = `/${cSlug}/${nSlug}-${aSlug}`;
              if (!candidatePaths.includes(p)) candidatePaths.push(p);
            }
          }
        }

        for (const candidate of candidatePaths.slice(0, 4)) {
          const probeRes = await fetch(
            `https://www.zomato.com/webroutes/getPage?page_url=${encodeURIComponent(`${candidate}/reviews`)}`,
            {headers, signal: AbortSignal.timeout(4000)},
          ).catch(() => null);
          if (!probeRes || !probeRes.ok) continue;
          const probeJson = (await probeRes.json().catch(() => null)) as {
            page_data?: {sections?: {SECTION_BASIC_INFO?: {name?: string}}};
          } | null;
          const foundName = probeJson?.page_data?.sections?.SECTION_BASIC_INFO?.name;
          if (
            foundName &&
            (restaurantNamesMatch(foundName, name) ||
              name.split('/').some((part) => restaurantNamesMatch(foundName, part.replace(/mia amore/i, 'Mio Amore').trim())))
          ) {
            cleanPath = candidate;
            break;
          }
        }
      }

      if (!cleanPath) return null;

      const restaurantUrl = `https://www.zomato.com${cleanPath}`;
      const orderPath = `${cleanPath}/order`;
      const menuPath = `${cleanPath}/menu`;
      const reviewsPath = `${cleanPath}/reviews`;
      const orderUrl = `https://www.zomato.com${orderPath}`;
      const menuUrl = `https://www.zomato.com${menuPath}`;

      const [orderRes, menuRes, reviewsRes] = await Promise.all([
        fetch(`https://www.zomato.com/webroutes/getPage?page_url=${encodeURIComponent(orderPath)}`, {
          headers,
          signal: AbortSignal.timeout(4500),
        }).catch(() => null),
        fetch(`https://www.zomato.com/webroutes/getPage?page_url=${encodeURIComponent(menuPath)}`, {
          headers,
          signal: AbortSignal.timeout(4500),
        }).catch(() => null),
        fetch(`https://www.zomato.com/webroutes/getPage?page_url=${encodeURIComponent(reviewsPath)}`, {
          headers,
          signal: AbortSignal.timeout(4500),
        }).catch(() => null),
      ]);

      type ZomatoPageJson = {
        entities?: {
          IMAGES?: Record<
            string,
            {photoId?: string; url?: string; thumbUrl?: string; uploaderName?: string}
          >;
        };
        page_data?: {
          sections?: {
            SECTION_BASIC_INFO?: {
              res_thumb?: string;
              name?: string;
              timing?: {
                timing_desc?: string;
                show_open_now?: boolean;
                customised_timings?: {
                  opening_hours?: Array<{timing?: string; days?: string}>;
                };
              };
              rating?: {
                rating_text?: string | number;
                aggregate_rating?: string | number;
                votes?: string | number;
              };
            };
            SECTION_IMAGE_MENU?: {
              menuItems?: Array<{
                label?: string;
                subtitle?: string;
                pages?: Array<{url?: string; thumbUrl?: string}>;
              }>;
            };
          };
          order?: {
            menuList?: {
              menus?: Array<{
                menu?: {
                  name?: string;
                  categories?: Array<{
                    category?: {
                      name?: string;
                      items?: Array<{
                        item?: {
                          name?: string;
                          desc?: string;
                          price?: number;
                          display_price?: number;
                          min_price?: number;
                          item_image_url?: string;
                        };
                      }>;
                    };
                  }>;
                };
              }>;
            };
          };
        };
      };

      type ZomatoReviewEntity = {
        userName?: string;
        userProfileUrl?: string;
        timestamp?: string;
        ratingV2?: string | number;
        reviewText?: string;
      };

      const orderJson = orderRes && orderRes.ok ? ((await orderRes.json()) as ZomatoPageJson) : null;
      const menuJson = menuRes && menuRes.ok ? ((await menuRes.json()) as ZomatoPageJson) : null;
      const reviewsJson =
        reviewsRes && reviewsRes.ok
          ? ((await reviewsRes.json().catch(() => null)) as (ZomatoPageJson & {
              entities?: {REVIEWS?: Record<string, ZomatoReviewEntity>};
            }) | null)
          : null;

      const parsedReviews: NonNullable<PlaceExtraMeta['reviews']> = [];
      for (const rev of Object.values(reviewsJson?.entities?.REVIEWS ?? {})) {
        const cleanText = String(rev?.reviewText ?? '')
          .replace(/<br\s*\/?>/gi, ' ')
          .replace(/<[^>]+>/g, '')
          .replace(/&amp;/gi, '&')
          .replace(/&quot;/gi, '"')
          .replace(/&#39;|&rsquo;/gi, "'")
          .replace(/\s+/g, ' ')
          .trim();
        const rNum = Number(rev?.ratingV2);
        if (!cleanText && !Number.isFinite(rNum)) continue;
        parsedReviews.push({
          authorName: rev?.userName?.trim() || 'Zomato diner',
          authorUri: rev?.userProfileUrl || restaurantUrl,
          rating: Number.isFinite(rNum) && rNum > 0 && rNum <= 5 ? rNum : null,
          relativeTime: rev?.timestamp?.trim() || '',
          text: cleanText,
        });
        if (parsedReviews.length >= 6) break;
      }

      const venuePhotos: CachedServerPhoto[] = [];
      const seenVenue = new Set<string>();
      const pushVenue = (photoId: string, url?: string, uploader?: string) => {
        if (!url || !url.startsWith('https://') || isLikelyDecorativeImageUrl(url)) return;
        const cleanUrl = url.split('?')[0];
        if (seenVenue.has(cleanUrl) || seenVenue.has(url)) return;
        seenVenue.add(cleanUrl);
        seenVenue.add(url);
        venuePhotos.push({
          photoName: photoId,
          url,
          attribution: {
            displayName: uploader && uploader !== 'Zomato' ? `${uploader} · Zomato` : 'Zomato',
            uri: restaurantUrl,
          },
        });
      };

      const resThumb =
        orderJson?.page_data?.sections?.SECTION_BASIC_INFO?.res_thumb ||
        menuJson?.page_data?.sections?.SECTION_BASIC_INFO?.res_thumb;
      if (resThumb) {
        pushVenue('zomato_cover', resThumb, 'Zomato');
      }

      const imageEntities = {
        ...(reviewsJson?.entities?.IMAGES ?? {}),
        ...(menuJson?.entities?.IMAGES ?? {}),
        ...(orderJson?.entities?.IMAGES ?? {}),
      };
      for (const [keyId, imgObj] of Object.entries(imageEntities)) {
        if (venuePhotos.length >= 10) break;
        const fullUrl = imgObj?.url || imgObj?.thumbUrl;
        pushVenue(`zomato_${keyId}`, fullUrl, imgObj?.uploaderName);
      }

      // Menu board / printed menu pages from /menu SECTION_IMAGE_MENU
      const menuBoardPhotos: GalleryMediaItem[] = [];
      const seenMenu = new Set<string>();
      for (const sec of menuJson?.page_data?.sections?.SECTION_IMAGE_MENU?.menuItems ?? []) {
        const groupLabel = (sec.label || 'Menu').trim();
        for (const [idx, page] of (sec.pages ?? []).entries()) {
          const url = page.url || page.thumbUrl;
          if (!url || !url.startsWith('https://') || seenMenu.has(url)) continue;
          seenMenu.add(url);
          menuBoardPhotos.push({
            url,
            thumbUrl: page.thumbUrl || url,
            caption: `${groupLabel} · Page ${idx + 1}`,
            label: `${groupLabel} page ${idx + 1}`,
          });
          if (menuBoardPhotos.length >= 12) break;
        }
        if (menuBoardPhotos.length >= 12) break;
      }

      // Food items & dish photos from /order menuList
      const menuItems: ZomatoMediaBundle['menuItems'] = [];
      const foodPhotos: GalleryMediaItem[] = [];
      const seenFood = new Set<string>();

      for (const m of orderJson?.page_data?.order?.menuList?.menus ?? []) {
        const topMenuName = m?.menu?.name?.trim() || '';
        for (const cat of m?.menu?.categories ?? []) {
          const catName = (cat?.category?.name || topMenuName || 'Menu').trim();
          for (const it of cat?.category?.items ?? []) {
            const item = it?.item;
            if (!item?.name) continue;
            const rawPrice = item.display_price ?? item.price ?? item.min_price;
            const priceStr =
              typeof rawPrice === 'number' && Number.isFinite(rawPrice) && rawPrice > 0
                ? formatInr(rawPrice)
                : 'Price not listed';
            const dishPhotoUrl =
              typeof item.item_image_url === 'string' &&
              item.item_image_url.startsWith('https://') &&
              !isLikelyDecorativeImageUrl(item.item_image_url)
                ? item.item_image_url
                : undefined;

            if (menuItems.length < 36) {
              menuItems.push({
                category: catName,
                name: item.name.trim(),
                price: priceStr,
                description: typeof item.desc === 'string' ? item.desc.trim() : '',
                ...(dishPhotoUrl ? {photoUrl: dishPhotoUrl} : {}),
              });
            }

            if (dishPhotoUrl && !seenFood.has(dishPhotoUrl) && foodPhotos.length < 12) {
              seenFood.add(dishPhotoUrl);
              foodPhotos.push({
                url: dishPhotoUrl,
                thumbUrl: dishPhotoUrl,
                caption: item.name.trim(),
                label: `${item.name.trim()}${priceStr !== 'Price not listed' ? ` · ${priceStr}` : ''}`,
                price: priceStr !== 'Price not listed' ? priceStr : undefined,
              });
            }
          }
        }
      }

      // If /order had few labeled dish photos, try /photos?category=food once
      if (foodPhotos.length < 4) {
        const photosRes = await fetch(
          `https://www.zomato.com/webroutes/getPage?page_url=${encodeURIComponent(`${cleanPath}/photos?category=food`)}`,
          {headers, signal: AbortSignal.timeout(3500)},
        ).catch(() => null);
        if (photosRes && photosRes.ok) {
          const pj = (await photosRes.json()) as ZomatoPageJson;
          for (const imgObj of Object.values(pj.entities?.IMAGES ?? {})) {
            const url = imgObj?.url || imgObj?.thumbUrl;
            if (!url || !url.startsWith('https://') || seenFood.has(url) || isLikelyDecorativeImageUrl(url)) {
              continue;
            }
            seenFood.add(url);
            foodPhotos.push({
              url,
              thumbUrl: imgObj.thumbUrl || url,
              caption: 'Food & drinks photo',
              label: 'Food & drinks',
            });
            if (foodPhotos.length >= 12) break;
          }
        }
      }

      const basicInfo =
        orderJson?.page_data?.sections?.SECTION_BASIC_INFO ??
        menuJson?.page_data?.sections?.SECTION_BASIC_INFO ??
        reviewsJson?.page_data?.sections?.SECTION_BASIC_INFO;
      const zTiming = basicInfo?.timing;
      const zRatingObj = basicInfo?.rating;
      const zRatingVal = Number(zRatingObj?.rating_text ?? zRatingObj?.aggregate_rating);
      const zVotesVal = Number(String(zRatingObj?.votes ?? '').replace(/,/g, ''));

      const zDayOrder = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
      const zDayShortIdx: Record<string, number> = {
        mon: 0, monday: 0, tue: 1, tuesday: 1, wed: 2, wednesday: 2,
        thu: 3, thursday: 3, fri: 4, friday: 4, sat: 5, saturday: 5, sun: 6, sunday: 6,
      };
      const zWeekdayDescriptions: string[] = [];
      const zDayMap = new Map<number, string>();
      const rawZHours = zTiming?.customised_timings?.opening_hours ?? [];
      for (const entry of rawZHours) {
        const timingStr = (entry.timing || '').trim();
        const daysStr = (entry.days || '').trim().toLowerCase();
        if (!timingStr) continue;
        const prettyTiming = timingStr
          .replace(/(\d{1,2})(:\d{2})?\s*(am|pm)/gi, (_m, h, min, ap) => `${Number(h)}${min || ':00'} ${String(ap).toLowerCase()}`)
          .replace(/\s*[–—-]\s*/g, ' – ');
        for (const part of (daysStr || 'mon-sun').split(',')) {
          const p = part.trim();
          if (p.includes('-')) {
            const [sStr, eStr] = p.split('-').map((x) => x.trim());
            const s = zDayShortIdx[sStr];
            const e = zDayShortIdx[eStr];
            if (s !== undefined && e !== undefined) {
              let cur = s;
              for (let i = 0; i < 7; i += 1) {
                zDayMap.set(cur, prettyTiming);
                if (cur === e) break;
                cur = (cur + 1) % 7;
              }
            }
          } else {
            const d = zDayShortIdx[p];
            if (d !== undefined) zDayMap.set(d, prettyTiming);
          }
        }
      }
      if (zDayMap.size > 0) {
        for (let i = 0; i < 7; i += 1) {
          zWeekdayDescriptions.push(`${zDayOrder[i]}: ${zDayMap.get(i) ?? 'Closed'}`);
        }
      } else if (zTiming?.timing_desc) {
        const cleanDesc = zTiming.timing_desc.replace(/\(Today\)/i, '').trim();
        if (cleanDesc) zWeekdayDescriptions.push(`Today: ${cleanDesc}`);
      }

      // Compute real-time open/closed from Zomato IST timing if possible
      let zIsOpenNow: boolean | null =
        typeof zTiming?.show_open_now === 'boolean' ? zTiming.show_open_now : null;
      if (zDayMap.size > 0) {
        const istNow = new Date(Date.now() + 330 * 60_000);
        const jsDay = istNow.getUTCDay(); // 0=Sun..6=Sat
        const monIdx = (jsDay + 6) % 7; // 0=Mon..6=Sun
        const prevIdx = (monIdx + 6) % 7;
        const nowMin = istNow.getUTCHours() * 60 + istNow.getUTCMinutes();
        const parse12h = (s: string): number | null => {
          const m = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(s);
          if (!m) return null;
          let h = Number(m[1]);
          const min = Number(m[2] || 0);
          const ap = m[3].toLowerCase();
          if (ap === 'am' && h === 12) h = 0;
          if (ap === 'pm' && h !== 12) h += 12;
          return h * 60 + min;
        };
        const checkSlot = (slot: string | undefined, isYesterday: boolean): boolean => {
          if (!slot || /closed/i.test(slot)) return false;
          if (/24\s*hours/i.test(slot)) return !isYesterday;
          for (const seg of slot.split(',')) {
            const parts = seg.split(/[–—-]/).map((x) => x.trim());
            if (parts.length < 2) continue;
            const s = parse12h(parts[0]);
            const e = parse12h(parts[1]);
            if (s === null || e === null) continue;
            if (e > s) {
              if (!isYesterday && nowMin >= s && nowMin < e) return true;
            } else {
              if ((!isYesterday && nowMin >= s) || (isYesterday && nowMin < e)) return true;
            }
          }
          return false;
        };
        zIsOpenNow = checkSlot(zDayMap.get(monIdx), false) || checkSlot(zDayMap.get(prevIdx), true);
      }

      const meta: PlaceExtraMeta = {
        ...(zIsOpenNow !== null ? {isOpenNow: zIsOpenNow} : {}),
        ...(zWeekdayDescriptions.length > 0 ? {weekdayDescriptions: zWeekdayDescriptions} : {}),
        ...(Number.isFinite(zRatingVal) && zRatingVal > 0 && zRatingVal <= 5
          ? {rating: zRatingVal}
          : {}),
        ...(Number.isFinite(zVotesVal) && zVotesVal > 0 ? {userRatingCount: zVotesVal} : {}),
        ...(parsedReviews.length > 0 ? {reviews: parsedReviews} : {}),
      };

      const bundle: ZomatoMediaBundle = {
        restaurantUrl,
        orderUrl,
        menuUrl,
        venuePhotos,
        menuBoardPhotos,
        foodPhotos,
        menuItems,
        meta,
      };
      return bundle;
    } catch {
      return null;
    }
  };

  const promise = run().then((bundle) => {
    if (zomatoBundleCache.size >= 200) {
      const oldest = zomatoBundleCache.keys().next().value;
      if (oldest) zomatoBundleCache.delete(oldest);
    }
    zomatoBundleCache.set(key, {
      expiresAt: Date.now() + ZOMATO_BUNDLE_TTL_MS,
      bundle,
    });
    zomatoBundleInflight.delete(key);
    return bundle;
  });

  zomatoBundleInflight.set(key, promise);
  return promise;
}

async function fetchSwiggyRestaurantMedia(params: {
  name: string;
  lat?: number;
  lng?: number;
}): Promise<{
  restaurantUrl: string;
  venuePhotos: CachedServerPhoto[];
  foodPhotos: GalleryMediaItem[];
  menuItems: Array<{category: string; name: string; price: string; description: string; photoUrl?: string}>;
  meta?: PlaceExtraMeta;
}> {
  const empty = {restaurantUrl: '', venuePhotos: [], foodPhotos: [], menuItems: []};
  const {name, lat, lng} = params;
  if (!name || typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return empty;
  }

  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36',
    Accept: 'application/json',
  };

  try {
    const searchName = name
      .split('/')[0]
      .trim()
      .replace(/\bmia\s+amore\b/gi, 'Mio Amore') || name;
    const restSearchUrl = `https://www.swiggy.com/dapi/restaurants/search/v3?lat=${encodeURIComponent(
      String(lat),
    )}&lng=${encodeURIComponent(String(lng))}&str=${encodeURIComponent(
      searchName,
    )}&trackingId=undefined&submitAction=ENTER&selectedPLTab=RESTAURANT`;
    const dishSearchUrl = `https://www.swiggy.com/dapi/restaurants/search/v3?lat=${encodeURIComponent(
      String(lat),
    )}&lng=${encodeURIComponent(String(lng))}&str=${encodeURIComponent(
      searchName,
    )}&trackingId=undefined&submitAction=ENTER&selectedPLTab=DISH`;

    const [restRes, dishRes] = await Promise.all([
      fetch(restSearchUrl, {headers, signal: AbortSignal.timeout(4000)}).catch(() => null),
      fetch(dishSearchUrl, {headers, signal: AbortSignal.timeout(4000)}).catch(() => null),
    ]);

    let restaurantUrl = '';
    const venuePhotos: CachedServerPhoto[] = [];
    const seenVenue = new Set<string>();
    const foodPhotos: GalleryMediaItem[] = [];
    const menuItems: Array<{category: string; name: string; price: string; description: string; photoUrl?: string}> = [];
    let meta: PlaceExtraMeta | undefined;

    if (restRes && restRes.ok) {
      const restJson = (await restRes.json().catch(() => null)) as {
        data?: {cards?: Array<Record<string, unknown>>};
      } | null;
      for (const cw of restJson?.data?.cards ?? []) {
        const grouped = (
          cw as {groupedCard?: {cardGroupMap?: {RESTAURANT?: {cards?: Array<Record<string, unknown>>}}}}
        )?.groupedCard?.cardGroupMap?.RESTAURANT?.cards;
        for (const item of grouped ?? []) {
          const info = (
            item as {
              card?: {
                card?: {
                  info?: {
                    id?: string;
                    name?: string;
                    slugs?: {restaurant?: string};
                    cloudinaryImageId?: string;
                    avgRating?: number;
                    totalRatingsString?: string;
                    totalRatings?: number;
                    isOpen?: boolean;
                    availability?: {opened?: boolean};
                  };
                };
              };
            }
          )?.card?.card?.info;
          if (info?.id && info.name && restaurantNamesMatch(info.name, name)) {
            if (info.slugs?.restaurant && !restaurantUrl) {
              restaurantUrl = `https://www.swiggy.com/restaurants/${encodeURIComponent(info.slugs.restaurant)}-${encodeURIComponent(info.id)}`;
            }
            if (info.cloudinaryImageId && !seenVenue.has(info.cloudinaryImageId)) {
              seenVenue.add(info.cloudinaryImageId);
              const cleanImgId = info.cloudinaryImageId.replace(/^\/+/, '');
              const imgUrl = `https://media-assets.swiggy.com/swiggy/image/upload/fl_lossy,f_auto,q_auto,w_660/${cleanImgId}`;
              venuePhotos.push({
                photoName: `swiggy_${info.id}`,
                url: imgUrl,
                attribution: {
                  displayName: 'Swiggy',
                  uri: restaurantUrl || 'https://www.swiggy.com/',
                },
              });
            }
            if (!meta) {
              const opened =
                typeof info.availability?.opened === 'boolean'
                  ? info.availability.opened
                  : typeof info.isOpen === 'boolean'
                    ? info.isOpen
                    : null;
              const rating =
                typeof info.avgRating === 'number' && info.avgRating > 0 && info.avgRating <= 5
                  ? info.avgRating
                  : null;
              const parseVoteString = (str?: string): number => {
                if (!str) return 0;
                const m = /([\d.,]+)\s*([kKmM])?/.exec(str);
                if (!m) return 0;
                const base = Number(m[1].replace(/,/g, ''));
                if (!Number.isFinite(base)) return 0;
                const mult = m[2]?.toLowerCase() === 'k' ? 1000 : m[2]?.toLowerCase() === 'm' ? 1_000_000 : 1;
                return Math.round(base * mult);
              };
              const rawVotes =
                typeof info.totalRatings === 'number' && info.totalRatings > 0
                  ? info.totalRatings
                  : parseVoteString(info.totalRatingsString);
              const votes = Number.isFinite(rawVotes) && rawVotes > 0 ? rawVotes : 0;
              if (opened !== null || rating !== null || votes > 0) {
                meta = {
                  ...(opened !== null ? {isOpenNow: opened} : {}),
                  ...(rating !== null ? {rating} : {}),
                  ...(votes > 0 ? {userRatingCount: votes} : {}),
                };
              }
            }
          }
        }
      }
    }

    if (dishRes && dishRes.ok) {
      const dishJson = (await dishRes.json().catch(() => null)) as {
        data?: {cards?: Array<Record<string, unknown>>};
      } | null;
      for (const cw of dishJson?.data?.cards ?? []) {
        const grouped = (
          cw as {groupedCard?: {cardGroupMap?: {DISH?: {cards?: Array<Record<string, unknown>>}}}}
        )?.groupedCard?.cardGroupMap?.DISH?.cards;
        for (const g of grouped ?? []) {
          const card = (
            g as {
              card?: {
                card?: {
                  info?: {name?: string; description?: string; price?: number; finalPrice?: number; defaultPrice?: number; category?: string};
                  restaurant?: {info?: {id?: string; name?: string; slugs?: {restaurant?: string}}};
                };
              };
            }
          )?.card?.card;
          const restInfo = card?.restaurant?.info;
          if (!restInfo?.name || !restaurantNamesMatch(restInfo.name, name)) continue;
          if (!restaurantUrl && restInfo.id && restInfo.slugs?.restaurant) {
            restaurantUrl = `https://www.swiggy.com/restaurants/${encodeURIComponent(restInfo.slugs.restaurant)}-${encodeURIComponent(restInfo.id)}`;
          }
          const d = card?.info;
          if (d?.name) {
            const rawPaise = d.finalPrice ?? d.price ?? d.defaultPrice;
            const priceStr =
              typeof rawPaise === 'number' && Number.isFinite(rawPaise) && rawPaise > 0
                ? formatInr(rawPaise / 100)
                : 'Price not listed';
            if (menuItems.length < 20) {
              menuItems.push({
                category: d.category?.trim() || 'Popular Dishes',
                name: d.name.trim(),
                price: priceStr,
                description: typeof d.description === 'string' ? d.description.trim() : '',
              });
            }
          }
        }
      }
    }

    return {
      restaurantUrl,
      venuePhotos: venuePhotos.slice(0, 6),
      foodPhotos: foodPhotos.slice(0, 10),
      menuItems,
      ...(meta ? {meta} : {}),
    };
  } catch {
    return empty;
  }
}

export function createApiApp() {
  const app = express();
  app.use(express.json());

  // OpenStreetMap Nominatim Geocoding & Reverse Geocoding proxy (avoids browser CORS issues and sets User-Agent)
  const geocodeServerCache = new Map<string, {expiresAt: number; payload: Record<string, unknown>}>();
  const GEOCODE_CACHE_TTL_MS = 60 * 60 * 1000;

  app.get('/api/geocode', async (req: Request, res: Response) => {
    const rawAddress = typeof req.query.address === 'string' ? req.query.address.trim() : '';
    const hasLat = typeof req.query.lat === 'string' && req.query.lat.trim() !== '';
    const hasLng = typeof req.query.lng === 'string' && req.query.lng.trim() !== '';
    const latNum = hasLat ? Number(req.query.lat) : NaN;
    const lngNum = hasLng ? Number(req.query.lng) : NaN;
    const isReverse =
      hasLat &&
      hasLng &&
      Number.isFinite(latNum) &&
      Number.isFinite(lngNum) &&
      latNum >= -90 &&
      latNum <= 90 &&
      lngNum >= -180 &&
      lngNum <= 180;

    if (!isReverse && !rawAddress) {
      res.status(400).json({error: 'INVALID_REQUEST', message: 'Please enter an area, street, or city.'});
      return;
    }
    if (!isReverse && rawAddress.length > 200) {
      res.status(400).json({error: 'INVALID_REQUEST', message: 'Search query is too long.'});
      return;
    }

    const cacheKey = isReverse
      ? `rev:${latNum.toFixed(3)},${lngNum.toFixed(3)}`
      : `fwd:${rawAddress.toLowerCase()}`;
    const cached = geocodeServerCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.payload);
      return;
    }

    try {
      if (isReverse) {
        const url = new URL('https://nominatim.openstreetmap.org/reverse');
        url.searchParams.set('lat', String(latNum));
        url.searchParams.set('lon', String(lngNum));
        url.searchParams.set('format', 'jsonv2');
        url.searchParams.set('addressdetails', '1');

        const response = await fetch(url.toString(), {
          headers: {
            'User-Agent': OSM_USER_AGENT,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(7000),
        });
        if (response.status === 429) {
          res.status(429).json({
            error: 'QUOTA_EXCEEDED',
            message: 'OpenStreetMap geocoding is temporarily rate-limited. Please try again in a moment.',
          });
          return;
        }
        if (!response.ok) {
          res.status(502).json({
            error: 'GEOCODE_ERROR',
            message: 'Could not reverse geocode coordinates right now.',
          });
          return;
        }

        const data = (await response.json()) as {
          display_name?: string;
          address?: Record<string, string | undefined>;
        };
        const addr = data.address ?? {};
        const area =
          addr.neighbourhood ||
          addr.suburb ||
          addr.quarter ||
          addr.city_district ||
          addr.road ||
          '';
        const city = addr.city || addr.town || addr.village || addr.county || addr.state || '';
        const shortLabel = [area, city].filter(Boolean).join(', ');
        const payload = {
          lat: latNum,
          lng: lngNum,
          formattedAddress: shortLabel || data.display_name || 'Your current location',
        };
        geocodeServerCache.set(cacheKey, {expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS, payload});
        res.json(payload);
        return;
      }

      const url = new URL('https://nominatim.openstreetmap.org/search');
      url.searchParams.set('q', rawAddress);
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('limit', '1');
      url.searchParams.set('addressdetails', '1');

      const response = await fetch(url.toString(), {
        headers: {
          'User-Agent': OSM_USER_AGENT,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(7000),
      });
      if (response.status === 429) {
        res.status(429).json({
          error: 'QUOTA_EXCEEDED',
          message: 'OpenStreetMap geocoding is temporarily rate-limited. Please try again in a moment.',
        });
        return;
      }
      if (!response.ok) {
        res.status(502).json({
          error: 'GEOCODE_ERROR',
          message: 'Geocoding service could not resolve that area.',
        });
        return;
      }

      const results = (await response.json()) as Array<{
        lat?: string;
        lon?: string;
        display_name?: string;
      }>;
      if (!Array.isArray(results) || results.length === 0) {
        res.status(404).json({
          error: 'ZERO_RESULTS',
          message: 'No matching area found. Try a broader city or neighbourhood.',
        });
        return;
      }

      const top = results[0];
      const lat = Number(top.lat);
      const lng = Number(top.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        res.status(502).json({
          error: 'INVALID_RESPONSE',
          message: 'Location coordinates were missing from the geocoding response.',
        });
        return;
      }

      const payload = {
        lat,
        lng,
        formattedAddress: top.display_name || rawAddress,
      };
      if (geocodeServerCache.size >= 300) {
        const oldest = geocodeServerCache.keys().next().value;
        if (oldest) geocodeServerCache.delete(oldest);
      }
      geocodeServerCache.set(cacheKey, {expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS, payload});
      res.json(payload);
    } catch {
      res.status(502).json({
        error: 'NETWORK_ERROR',
        message: 'Unable to reach OpenStreetMap Nominatim right now.',
      });
    }
  });

  // OpenStreetMap Overpass API proxy for nearby cafes and craving searches
  const osmCafeCache = new Map<string, {expiresAt: number; payload: Record<string, unknown>}>();
  const OSM_CAFE_CACHE_TTL_MS = 10 * 60 * 1000;
  const OVERPASS_ENDPOINTS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ];

  async function queryOverpass(ql: string): Promise<OverpassElement[]> {
    let lastError: unknown = null;
    for (const endpoint of OVERPASS_ENDPOINTS) {
      try {
        const resp = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            'User-Agent': OSM_USER_AGENT,
          },
          body: `data=${encodeURIComponent(ql)}`,
          signal: AbortSignal.timeout(12000),
        });
        if (!resp.ok) {
          lastError = new Error(`Overpass HTTP ${resp.status}`);
          continue;
        }
        const data = (await resp.json()) as {elements?: OverpassElement[]};
        return Array.isArray(data.elements) ? data.elements : [];
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError ?? new Error('All Overpass endpoints failed');
  }

  app.get('/api/osm-cafes', async (req: Request, res: Response) => {
    const latNum = Number(req.query.lat);
    const lngNum = Number(req.query.lng);
    const radiusMetersRaw = Number(req.query.radiusMeters);
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';

    if (
      !Number.isFinite(latNum) ||
      !Number.isFinite(lngNum) ||
      latNum < -90 ||
      latNum > 90 ||
      lngNum < -180 ||
      lngNum > 180
    ) {
      res.status(400).json({error: 'INVALID_REQUEST', message: 'Valid lat and lng coordinates are required.'});
      return;
    }

    const radiusMeters = Math.min(Math.max(Number.isFinite(radiusMetersRaw) ? Math.round(radiusMetersRaw) : 3000, 300), 10000);
    const cacheKey = `${latNum.toFixed(3)},${lngNum.toFixed(3)}:${radiusMeters}:${q.toLowerCase()}`;
    const cached = osmCafeCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.payload);
      return;
    }

    try {
      const ql = `
[out:json][timeout:10];
(
  node["amenity"="cafe"](around:${radiusMeters},${latNum},${lngNum});
  way["amenity"="cafe"](around:${radiusMeters},${latNum},${lngNum});
  node["shop"="bakery"](around:${radiusMeters},${latNum},${lngNum});
  way["shop"="bakery"](around:${radiusMeters},${latNum},${lngNum});
  node["shop"="pastry"](around:${radiusMeters},${latNum},${lngNum});
  way["shop"="pastry"](around:${radiusMeters},${latNum},${lngNum});
  node["shop"="coffee"](around:${radiusMeters},${latNum},${lngNum});
  way["shop"="coffee"](around:${radiusMeters},${latNum},${lngNum});
  node["amenity"="restaurant"](around:${radiusMeters},${latNum},${lngNum});
  way["amenity"="restaurant"](around:${radiusMeters},${latNum},${lngNum});
);
out center 80;
`.trim();

      const elements = await queryOverpass(ql);
      const seen = new Set<string>();
      const allMapped = elements
        .map(mapOsmElementToCafe)
        .filter((c): c is NonNullable<ReturnType<typeof mapOsmElementToCafe>> => {
          if (!c) return false;
          const key = `${c.displayName.toLowerCase()}|${c.location.lat.toFixed(3)}|${c.location.lng.toFixed(3)}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });

      let filtered = allMapped;
      if (q) {
        const tokens = q.toLowerCase().split(/[\s,/]+/).filter((t) => t.length >= 2);
        const scored = allMapped
          .map((c) => {
            const hay = `${c.displayName} ${c.cuisine} ${c.primaryType} ${c.editorialSummary ?? ''}`.toLowerCase();
            let score = hay.includes(q.toLowerCase()) ? 10 : 0;
            for (const tok of tokens) {
              if (c.displayName.toLowerCase().includes(tok)) score += 6;
              else if (hay.includes(tok)) score += 3;
            }
            return {c, score};
          })
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score);

        // If exact keyword match yields results, return those; otherwise include cafes/bakeries for coffee/dessert cravings
        if (scored.length > 0) {
          filtered = scored.map((x) => x.c);
        } else {
          filtered = allMapped.filter(
            (c) => c.primaryType === 'cafe' || c.primaryType === 'coffee_shop' || c.primaryType === 'bakery',
          );
        }
      } else {
        // Prioritize cafes, coffee shops, bakeries over generic restaurants
        filtered.sort((a, b) => {
          const rank = (t: string) =>
            t === 'cafe' || t === 'coffee_shop' ? 0 : t === 'bakery' ? 1 : 2;
          return rank(a.primaryType) - rank(b.primaryType);
        });
      }

      const payload = {cafes: filtered.slice(0, 30)};
      if (osmCafeCache.size >= 120) {
        const oldest = osmCafeCache.keys().next().value;
        if (oldest) osmCafeCache.delete(oldest);
      }
      osmCafeCache.set(cacheKey, {expiresAt: Date.now() + OSM_CAFE_CACHE_TTL_MS, payload});
      res.json(payload);
    } catch {
      res.status(502).json({
        error: 'OVERPASS_ERROR',
        message: 'Could not reach OpenStreetMap Overpass API right now. Please try again shortly.',
      });
    }
  });

  // OSRM routing proxy for OpenStreetMap walking, cycling, and driving routes
  const osmRouteCache = new Map<string, {expiresAt: number; payload: Record<string, unknown>}>();
  const OSM_ROUTE_CACHE_TTL_MS = 30 * 60 * 1000;

  app.get('/api/osm-route', async (req: Request, res: Response) => {
    const oLat = Number(req.query.originLat);
    const oLng = Number(req.query.originLng);
    const dLat = Number(req.query.destLat);
    const dLng = Number(req.query.destLng);
    const mode = typeof req.query.mode === 'string' ? req.query.mode.toUpperCase() : 'WALKING';

    if (![oLat, oLng, dLat, dLng].every((n) => Number.isFinite(n))) {
      res.status(400).json({error: 'INVALID_REQUEST', message: 'Valid origin and destination coordinates are required.'});
      return;
    }

    const osrmProfile = mode === 'DRIVING' ? 'driving' : mode === 'BICYCLING' ? 'cycling' : 'foot';
    const cacheKey = `${osrmProfile}:${oLat.toFixed(4)},${oLng.toFixed(4)}->${dLat.toFixed(4)},${dLng.toFixed(4)}`;
    const cached = osmRouteCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.payload);
      return;
    }

    try {
      const url = `https://router.project-osrm.org/route/v1/${osrmProfile}/${oLng},${oLat};${dLng},${dLat}?overview=full&geometries=geojson`;
      const resp = await fetch(url, {
        headers: {'User-Agent': OSM_USER_AGENT},
        signal: AbortSignal.timeout(6000),
      });
      if (!resp.ok) {
        res.status(502).json({error: 'OSRM_ERROR', message: 'Routing service unavailable.'});
        return;
      }
      const data = (await resp.json()) as {
        code?: string;
        routes?: Array<{
          distance?: number;
          duration?: number;
          geometry?: {coordinates?: Array<[number, number]>};
        }>;
      };
      const primary = data.routes?.[0];
      if (!primary || data.code !== 'Ok') {
        res.status(404).json({error: 'NO_ROUTE', message: 'No route found.'});
        return;
      }
      const polyline = (primary.geometry?.coordinates ?? []).map(([lng, lat]) => ({lat, lng}));
      const payload = {
        distanceMeters: Math.round(primary.distance ?? 0),
        durationMillis: Math.round((primary.duration ?? 0) * 1000),
        polyline,
      };
      if (osmRouteCache.size >= 200) {
        const oldest = osmRouteCache.keys().next().value;
        if (oldest) osmRouteCache.delete(oldest);
      }
      osmRouteCache.set(cacheKey, {expiresAt: Date.now() + OSM_ROUTE_CACHE_TTL_MS, payload});
      res.json(payload);
    } catch {
      res.status(502).json({error: 'OSRM_NETWORK_ERROR', message: 'Unable to reach OSRM router.'});
    }
  });

  // Server-side venue & cafe photo lookup:
  // 1) Google Places API (New) when within quota (halts immediately on 429), staggered 2-at-a-time to prevent bursts
  // 2) Live Zomato / Swiggy / Official Website venue photo fallback only when Google Places yields 0 photos (unless placesOnly=1)
  app.get('/api/place-photo', async (req: Request, res: Response) => {
    const placeId = typeof req.query.placeId === 'string' ? req.query.placeId.trim() : '';
    const maxWidthRaw = Number(req.query.maxWidthPx);
    const maxWidthPx = Number.isFinite(maxWidthRaw)
      ? Math.max(200, Math.min(1200, Math.round(maxWidthRaw)))
      : 600;
    const maxCountRaw = Number(req.query.limit);
    const maxCount = Number.isFinite(maxCountRaw)
      ? Math.max(1, Math.min(10, Math.round(maxCountRaw)))
      : 6;
    const placesOnly = req.query.placesOnly === '1' || req.query.placesOnly === 'true';

    let nameHint = typeof req.query.name === 'string' ? req.query.name.trim().slice(0, 160) : '';
    let addressHint = typeof req.query.address === 'string' ? req.query.address.trim().slice(0, 240) : '';
    let websiteHint = typeof req.query.websiteUri === 'string' ? req.query.websiteUri.trim().slice(0, 240) : '';
    const latRaw = Number(req.query.lat);
    const lngRaw = Number(req.query.lng);
    let latHint = Number.isFinite(latRaw) ? latRaw : undefined;
    let lngHint = Number.isFinite(lngRaw) ? lngRaw : undefined;

    if (!placeId || !/^[a-zA-Z0-9_\-]{5,200}$/.test(placeId)) {
      res.status(400).json({error: 'INVALID_PLACE_ID', message: 'A valid Google Place ID is required.'});
      return;
    }

    if (nameHint || addressHint || websiteHint) {
      const existingMeta = placeMetadataCache.get(placeId);
      placeMetadataCache.set(placeId, {
        name: nameHint || existingMeta?.name || '',
        address: addressHint || existingMeta?.address || '',
        websiteUri: websiteHint || existingMeta?.websiteUri || '',
        lat: latHint ?? existingMeta?.lat,
        lng: lngHint ?? existingMeta?.lng,
        expiresAt: Date.now() + PLACE_PHOTO_CACHE_TTL_MS,
      });
    } else {
      const meta = placeMetadataCache.get(placeId);
      if (meta && meta.expiresAt > Date.now()) {
        nameHint = meta.name;
        addressHint = meta.address;
        websiteHint = meta.websiteUri;
        latHint = meta.lat;
        lngHint = meta.lng;
      }
    }

    const photoCacheKey = `${placeId}:${maxCount}:${maxWidthPx}:${placesOnly ? 'places' : 'all'}`;
    const cachedEntry = placePhotoServerCache.get(photoCacheKey);
    if (cachedEntry && cachedEntry.expiresAt > Date.now()) {
      res.json({photos: cachedEntry.photos, ...(cachedEntry.meta ? {meta: cachedEntry.meta} : {})});
      return;
    }

    const inflight = placePhotoInflight.get(photoCacheKey);
    if (inflight) {
      const outcome = await inflight;
      res.json(outcome);
      return;
    }

    const apiKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
    const referer =
      typeof req.headers.referer === 'string'
        ? req.headers.referer
        : typeof req.headers.origin === 'string'
          ? req.headers.origin
          : '';

    const baseHeaders: Record<string, string> = apiKey ? {'X-Goog-Api-Key': apiKey} : {};
    if (referer) {
      baseHeaders['Referer'] = referer;
    }

    const resolvePhotos = async (): Promise<PlacePhotoBundleResponse> => {
      const resolved: CachedServerPhoto[] = [];
      let extraMeta: PlaceExtraMeta | undefined;

      // 1. Try Google Places API (New) only when key exists and not in 429 cooldown
      if (
        apiKey &&
        placeId !== 'sample-guest-cafe' &&
        Date.now() > placesMediaQuotaBlockedUntil
      ) {
        try {
          const detailsRes = await fetch(
            `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`,
            {
              headers: {
                ...baseHeaders,
                'X-Goog-FieldMask': 'id,displayName,formattedAddress,location,websiteUri,photos',
              },
              signal: AbortSignal.timeout(5000),
            },
          );

          if (detailsRes.status === 429) {
            placesMediaQuotaBlockedUntil = Date.now() + 5 * 60 * 1000;
            console.warn(`[place-photo] Place Details 429 for ${placeId}`);
          } else if (!detailsRes.ok) {
            const errText = await detailsRes.text().catch(() => '');
            console.warn(`[place-photo] Place Details ${detailsRes.status} for ${placeId}: ${errText.slice(0, 200)}`);
          } else if (detailsRes.ok) {
            const details = (await detailsRes.json()) as {
              displayName?: {text?: string};
              formattedAddress?: string;
              websiteUri?: string;
              location?: {latitude?: number; longitude?: number};
              photos?: Array<{
                name?: string;
                authorAttributions?: Array<{displayName?: string; uri?: string}>;
              }>;
            };

            if (!nameHint && details.displayName?.text) nameHint = details.displayName.text;
            if (!addressHint && details.formattedAddress) addressHint = details.formattedAddress;
            if (!websiteHint && details.websiteUri) websiteHint = details.websiteUri;
            if (latHint === undefined && typeof details.location?.latitude === 'number') {
              latHint = details.location.latitude;
            }
            if (lngHint === undefined && typeof details.location?.longitude === 'number') {
              lngHint = details.location.longitude;
            }

            if (nameHint || addressHint || websiteHint) {
              placeMetadataCache.set(placeId, {
                name: nameHint,
                address: addressHint,
                websiteUri: websiteHint,
                lat: latHint,
                lng: lngHint,
                expiresAt: Date.now() + PLACE_PHOTO_CACHE_TTL_MS,
              });
            }

            const rawPhotos = Array.isArray(details.photos) ? details.photos.slice(0, maxCount) : [];

            const resolveSingleMedia = async (photo: {
              name?: string;
              authorAttributions?: Array<{displayName?: string; uri?: string}>;
            }): Promise<CachedServerPhoto | null> => {
              if (Date.now() <= placesMediaQuotaBlockedUntil) return null;
              const photoName = typeof photo.name === 'string' ? photo.name : '';
              if (!/^places\/[a-zA-Z0-9_\-]+\/photos\/[a-zA-Z0-9_\-]+$/.test(photoName)) {
                return null;
              }
              const credit = photo.authorAttributions?.[0];
              const attribution = credit?.displayName
                ? {displayName: credit.displayName, uri: credit.uri || null}
                : null;
              const streamUrl = `/api/place-photo-bytes?photoName=${encodeURIComponent(photoName)}&maxWidthPx=${maxWidthPx}`;

              try {
                const mediaRes = await fetch(
                  `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=${maxWidthPx}&maxHeightPx=${maxWidthPx}&skipHttpRedirect=true`,
                  {headers: baseHeaders, signal: AbortSignal.timeout(4500)},
                );
                if (mediaRes.status === 429) {
                  placesMediaQuotaBlockedUntil = Date.now() + 5 * 60 * 1000;
                  console.warn(`[place-photo] Media 429 for ${photoName}`);
                  return null;
                }
                if (!mediaRes.ok) {
                  const errText = await mediaRes.text().catch(() => '');
                  console.warn(`[place-photo] Media ${mediaRes.status} for ${photoName}: ${errText.slice(0, 200)}`);
                }
                if (mediaRes.ok) {
                  const mediaData = (await mediaRes.json()) as {photoUri?: string};
                  if (typeof mediaData.photoUri === 'string' && mediaData.photoUri.startsWith('https://')) {
                    return {
                      photoName,
                      url: mediaData.photoUri,
                      streamUrl,
                      attribution,
                    };
                  }
                }
              } catch {
                // Skip failed individual photo reference
              }
              return null;
            };

            // Resolve first hero photo immediately, then remaining photos 2 at a time with a brief stagger to avoid HTTP 429
            if (rawPhotos.length > 0) {
              const first = await resolveSingleMedia(rawPhotos[0]);
              if (first) resolved.push(first);

              for (let idx = 1; idx < rawPhotos.length; idx += 2) {
                if (Date.now() <= placesMediaQuotaBlockedUntil) break;
                await new Promise((r) => setTimeout(r, 120));
                if (Date.now() <= placesMediaQuotaBlockedUntil) break;
                const batch = rawPhotos.slice(idx, idx + 2);
                const settled = await Promise.allSettled(batch.map(resolveSingleMedia));
                for (const item of settled) {
                  if (item.status === 'fulfilled' && item.value) {
                    resolved.push(item.value);
                  }
                }
              }
            }
          }
        } catch {
          // Fall through if needed
        }
      }

      // 2. Fallback to live Zomato/Swiggy/Website photos ONLY when Places yielded 0 photos and placesOnly is not requested
      if (!placesOnly && resolved.length === 0 && (nameHint || websiteHint)) {
        let effectiveAddress = addressHint;
        if (
          (!effectiveAddress || /openstreetmap/i.test(effectiveAddress)) &&
          latHint !== undefined &&
          lngHint !== undefined
        ) {
          const revKey = `rev:${latHint.toFixed(2)},${lngHint.toFixed(2)}`;
          const cachedRev = geocodeServerCache.get(revKey);
          if (cachedRev && cachedRev.expiresAt > Date.now() && typeof cachedRev.payload.formattedAddress === 'string') {
            effectiveAddress = cachedRev.payload.formattedAddress;
          } else {
            try {
              const revRes = await fetch(
                `https://nominatim.openstreetmap.org/reverse?lat=${encodeURIComponent(String(latHint))}&lon=${encodeURIComponent(String(lngHint))}&format=jsonv2&addressdetails=1`,
                {headers: {'User-Agent': OSM_USER_AGENT, Accept: 'application/json'}, signal: AbortSignal.timeout(4500)},
              );
              if (revRes.ok) {
                const revJson = (await revRes.json()) as {
                  display_name?: string;
                  address?: Record<string, string | undefined>;
                };
                const addr = revJson.address ?? {};
                const rawCity = addr.city || addr.town || addr.village || addr.county || addr.state || '';
                const cleanCity = rawCity.replace(/\s+city$/i, '').trim();
                const cityLabel = [
                  addr.neighbourhood || addr.suburb || addr.quarter,
                  cleanCity,
                ]
                  .filter(Boolean)
                  .join(', ');
                effectiveAddress = cityLabel || revJson.display_name || '';
                if (effectiveAddress) {
                  geocodeServerCache.set(revKey, {
                    expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS,
                    payload: {lat: latHint, lng: lngHint, formattedAddress: effectiveAddress},
                  });
                }
              }
            } catch {
              // Non-fatal fallback
            }
          }
        }

        const [zomatoBundle, swiggyMedia, siteMedia] = await Promise.all([
          nameHint && effectiveAddress
            ? fetchZomatoRestaurantBundle({name: nameHint, address: effectiveAddress})
            : Promise.resolve(null),
          nameHint && latHint !== undefined && lngHint !== undefined
            ? fetchSwiggyRestaurantMedia({name: nameHint, lat: latHint, lng: lngHint})
            : Promise.resolve({
                restaurantUrl: '',
                venuePhotos: [],
                foodPhotos: [],
                menuItems: [],
                meta: undefined as PlaceExtraMeta | undefined,
              }),
          websiteHint
            ? fetchWebsiteMedia(websiteHint)
            : Promise.resolve({venuePhotos: [], foodPhotos: [], menuBoardPhotos: []}),
        ]);

        const seenUrls = new Set(resolved.map((p) => p.url));
        const pushUnique = (item: CachedServerPhoto) => {
          if (resolved.length >= maxCount || !item.url || seenUrls.has(item.url)) return;
          seenUrls.add(item.url);
          resolved.push(item);
        };

        for (const p of zomatoBundle?.venuePhotos ?? []) pushUnique(p);
        for (const p of swiggyMedia.venuePhotos) pushUnique(p);
        for (const p of siteMedia.venuePhotos) pushUnique(p);
        const mergedMeta: PlaceExtraMeta = {
          ...(swiggyMedia.meta ?? {}),
          ...(zomatoBundle?.meta ?? {}),
        };
        if (Object.keys(mergedMeta).length > 0) {
          extraMeta = mergedMeta;
        }
      }

      if (placePhotoServerCache.size >= 300) {
        const oldest = placePhotoServerCache.keys().next().value;
        if (oldest) placePhotoServerCache.delete(oldest);
      }
      placePhotoServerCache.set(photoCacheKey, {
        expiresAt: Date.now() + (resolved.length > 0 ? PLACE_PHOTO_CACHE_TTL_MS : PLACE_PHOTO_EMPTY_TTL_MS),
        photos: resolved,
        ...(extraMeta ? {meta: extraMeta} : {}),
      });

      return {photos: resolved, ...(extraMeta ? {meta: extraMeta} : {})};
    };

    const promise = resolvePhotos().finally(() => {
      placePhotoInflight.delete(photoCacheKey);
    });
    placePhotoInflight.set(photoCacheKey, promise);

    const outcome = await promise;
    res.json(outcome);
  });

  // Safe Places API (New) photo byte stream proxy for strict browser environments.
  // Strictly validates photoName to prevent SSRF and never exposes API keys.
  app.get('/api/place-photo-bytes', async (req: Request, res: Response) => {
    const photoName = typeof req.query.photoName === 'string' ? req.query.photoName.trim() : '';
    const maxWidthRaw = Number(req.query.maxWidthPx);
    const maxWidthPx = Number.isFinite(maxWidthRaw)
      ? Math.max(200, Math.min(1200, Math.round(maxWidthRaw)))
      : 600;

    if (!/^places\/[a-zA-Z0-9_\-]+\/photos\/[a-zA-Z0-9_\-]+$/.test(photoName)) {
      res.status(400).send('Invalid photo reference');
      return;
    }

    if (Date.now() <= placesMediaQuotaBlockedUntil) {
      res.status(429).send('Photo quota paused');
      return;
    }

    const apiKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
      res.status(503).send('API key unavailable');
      return;
    }

    const referer =
      typeof req.headers.referer === 'string'
        ? req.headers.referer
        : typeof req.headers.origin === 'string'
          ? req.headers.origin
          : '';

    const headers: Record<string, string> = {'X-Goog-Api-Key': apiKey};
    if (referer) {
      headers['Referer'] = referer;
    }

    try {
      const mediaRes = await fetch(
        `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=${maxWidthPx}&maxHeightPx=${maxWidthPx}`,
        {headers, redirect: 'follow', signal: AbortSignal.timeout(4500)},
      );
      if (mediaRes.status === 429) {
        placesMediaQuotaBlockedUntil = Date.now() + 5 * 60 * 1000;
      }
      if (!mediaRes.ok) {
        res.status(mediaRes.status === 429 ? 429 : 404).send('Photo unavailable');
        return;
      }
      const contentType = mediaRes.headers.get('content-type') || '';
      if (!contentType.startsWith('image/')) {
        res.status(502).send('Invalid image response');
        return;
      }
      const buffer = Buffer.from(await mediaRes.arrayBuffer());
      res.setHeader('Content-Type', contentType);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'private, max-age=600');
      res.send(buffer);
    } catch {
      res.status(502).send('Photo fetch failed');
    }
  });

  interface CachedServerReview {
    authorName: string;
    authorUri?: string | null;
    rating: number | null;
    relativeTime: string;
    text: string;
  }

  const placeReviewsServerCache = new Map<
    string,
    {expiresAt: number; reviews: CachedServerReview[]}
  >();
  const placeReviewsInflight = new Map<string, Promise<CachedServerReview[]>>();
  const PLACE_REVIEWS_TTL_MS = 30 * 60 * 1000;
  const PLACE_REVIEWS_EMPTY_TTL_MS = 2 * 60 * 1000;

  // Real Google Places reviews lookup with in-memory TTL caching and quota protection
  app.get('/api/place-reviews', async (req: Request, res: Response) => {
    const placeId = typeof req.query.placeId === 'string' ? req.query.placeId.trim() : '';
    if (!placeId || !/^[a-zA-Z0-9_\-]{5,200}$/.test(placeId)) {
      res.status(400).json({error: 'INVALID_PLACE_ID', message: 'A valid Google Place ID is required.'});
      return;
    }

    const cached = placeReviewsServerCache.get(placeId);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({reviews: cached.reviews});
      return;
    }

    const inflight = placeReviewsInflight.get(placeId);
    if (inflight) {
      const reviews = await inflight;
      res.json({reviews});
      return;
    }

    const apiKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
    const reqName = typeof req.query.name === 'string' ? req.query.name.trim().slice(0, 160) : '';
    const reqAddress = typeof req.query.address === 'string' ? req.query.address.trim().slice(0, 240) : '';
    const reqLat = typeof req.query.lat === 'string' ? Number(req.query.lat) : NaN;
    const reqLng = typeof req.query.lng === 'string' ? Number(req.query.lng) : NaN;

    if (!apiKey || placeId === 'sample-guest-cafe' || Date.now() <= placesMediaQuotaBlockedUntil) {
      // Free Zomato real customer reviews fallback when no Google Places API key is set
      const meta = placeMetadataCache.get(placeId);
      const nameHint = reqName || meta?.name || '';
      let addrHint = reqAddress || meta?.address || '';
      const latHint = Number.isFinite(reqLat) ? reqLat : meta?.lat;
      const lngHint = Number.isFinite(reqLng) ? reqLng : meta?.lng;
      if (!nameHint) {
        res.json({reviews: []});
        return;
      }
      if (
        (!addrHint || /openstreetmap/i.test(addrHint)) &&
        latHint !== undefined &&
        lngHint !== undefined
      ) {
        const revKey = `rev:${latHint.toFixed(2)},${lngHint.toFixed(2)}`;
        const cachedRev = geocodeServerCache.get(revKey);
        if (cachedRev && cachedRev.expiresAt > Date.now() && typeof cachedRev.payload.formattedAddress === 'string') {
          addrHint = cachedRev.payload.formattedAddress;
        } else {
          try {
            const revRes = await fetch(
              `https://nominatim.openstreetmap.org/reverse?lat=${encodeURIComponent(String(latHint))}&lon=${encodeURIComponent(String(lngHint))}&format=jsonv2&addressdetails=1`,
              {headers: {'User-Agent': OSM_USER_AGENT, Accept: 'application/json'}, signal: AbortSignal.timeout(4500)},
            );
            if (revRes.ok) {
              const revJson = (await revRes.json()) as {
                display_name?: string;
                address?: Record<string, string | undefined>;
              };
              const addr = revJson.address ?? {};
              const rawCity = addr.city || addr.town || addr.village || addr.county || addr.state || '';
              const cleanCity = rawCity.replace(/\s+city$/i, '').trim();
              const cityLabel = [
                addr.neighbourhood || addr.suburb || addr.quarter,
                cleanCity,
              ]
                .filter(Boolean)
                .join(', ');
              addrHint = cityLabel || revJson.display_name || addrHint;
              if (addrHint) {
                geocodeServerCache.set(revKey, {
                  expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS,
                  payload: {lat: latHint, lng: lngHint, formattedAddress: addrHint},
                });
              }
            }
          } catch {
            // Non-fatal fallback
          }
        }
      }
      try {
        const bundle = await fetchZomatoRestaurantBundle({name: nameHint, address: addrHint});
        const zReviews = bundle?.meta?.reviews ?? [];
        if (zReviews.length > 0) {
          placeReviewsServerCache.set(placeId, {
            expiresAt: Date.now() + PLACE_REVIEWS_TTL_MS,
            reviews: zReviews,
          });
        }
        res.json({reviews: zReviews});
      } catch {
        res.json({reviews: []});
      }
      return;
    }

    const referer =
      typeof req.headers.referer === 'string'
        ? req.headers.referer
        : typeof req.headers.origin === 'string'
          ? req.headers.origin
          : '';
    const headers: Record<string, string> = {
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'reviews',
    };
    if (referer) {
      headers['Referer'] = referer;
    }

    const loadReviews = async (): Promise<CachedServerReview[]> => {
      try {
        const resp = await fetch(
          `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`,
          {headers, signal: AbortSignal.timeout(4500)},
        );
        if (resp.status === 429) {
          placesMediaQuotaBlockedUntil = Date.now() + 5 * 60 * 1000;
          return [];
        }
        if (!resp.ok) {
          return [];
        }
        const data = (await resp.json()) as {
          reviews?: Array<{
            rating?: number;
            relativePublishTimeDescription?: string;
            text?: {text?: string} | string;
            originalText?: {text?: string} | string;
            authorAttribution?: {displayName?: string; uri?: string};
          }>;
        };
        const raw = Array.isArray(data.reviews) ? data.reviews.slice(0, 5) : [];
        const extractText = (val: {text?: string} | string | undefined): string => {
          if (typeof val === 'string') return val.trim();
          if (val && typeof val.text === 'string') return val.text.trim();
          return '';
        };
        const parsed: CachedServerReview[] = raw
          .map((rev) => ({
            authorName: rev.authorAttribution?.displayName?.trim() || 'Google user',
            authorUri: rev.authorAttribution?.uri || null,
            rating: typeof rev.rating === 'number' ? rev.rating : null,
            relativeTime: rev.relativePublishTimeDescription?.trim() || '',
            text: extractText(rev.text) || extractText(rev.originalText),
          }))
          .filter((r) => r.text.length > 0 || r.rating !== null);

        if (placeReviewsServerCache.size >= 300) {
          const oldest = placeReviewsServerCache.keys().next().value;
          if (oldest) placeReviewsServerCache.delete(oldest);
        }
        placeReviewsServerCache.set(placeId, {
          expiresAt: Date.now() + (parsed.length > 0 ? PLACE_REVIEWS_TTL_MS : PLACE_REVIEWS_EMPTY_TTL_MS),
          reviews: parsed,
        });
        return parsed;
      } catch {
        return [];
      }
    };

    const promise = loadReviews().finally(() => {
      placeReviewsInflight.delete(placeId);
    });
    placeReviewsInflight.set(placeId, promise);

    const reviews = await promise;
    res.json({reviews});
  });

  const cafeMenuCache = new Map<string, {expiresAt: number; payload: Record<string, unknown>}>();
  const cafeMenuInflight = new Map<string, Promise<{status: number; payload: Record<string, unknown>}>>();
  const CAFE_MENU_CACHE_TTL_MS = 15 * 60 * 1000;

  // Live public web menu, food photos, and menu board photos lookup across official websites, Zomato, Swiggy, and Search grounding.
  app.post('/api/cafe-menu', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      name?: unknown;
      address?: unknown;
      websiteUri?: unknown;
      lat?: unknown;
      lng?: unknown;
    };
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const address = typeof body.address === 'string' ? body.address.trim() : '';
    const websiteUri = typeof body.websiteUri === 'string' ? body.websiteUri.trim() : '';
    const lat = typeof body.lat === 'number' && Number.isFinite(body.lat) ? body.lat : undefined;
    const lng = typeof body.lng === 'number' && Number.isFinite(body.lng) ? body.lng : undefined;

    if (!name || name.length > 160) {
      res.status(400).json({error: 'INVALID_REQUEST', message: 'A valid cafe name is required.'});
      return;
    }

    const menuCacheKey = `${name.toLowerCase()}|${address.toLowerCase().slice(0, 80)}|${websiteUri.toLowerCase().slice(0, 80)}`;
    const cachedMenu = cafeMenuCache.get(menuCacheKey);
    if (cachedMenu && cachedMenu.expiresAt > Date.now()) {
      res.json(cachedMenu.payload);
      return;
    }

    const existingInflight = cafeMenuInflight.get(menuCacheKey);
    if (existingInflight) {
      const outcome = await existingInflight;
      res.status(outcome.status).json(outcome.payload);
      return;
    }

    const resolveMenuOutcome = async (): Promise<{status: number; payload: Record<string, unknown>}> => {

    const menuSchema = {
      type: 'object',
      properties: {
        found: {type: 'boolean'},
        currency: {type: 'string'},
        summary: {type: 'string'},
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              category: {type: 'string'},
              name: {type: 'string'},
              price: {type: 'string'},
              description: {type: 'string'},
            },
            required: ['category', 'name', 'price'],
          },
        },
      },
      required: ['found', 'currency', 'summary', 'items'],
    };

    type ParsedMenuPayload = {
      found?: boolean;
      currency?: string;
      summary?: string;
      items?: Array<{
        category?: string;
        name?: string;
        price?: string;
        description?: string;
        photoUrl?: string;
      }>;
    };

    const normalizeItems = (rawItems: ParsedMenuPayload['items']) =>
      Array.isArray(rawItems)
        ? rawItems
            .filter(
              (item): item is {category?: string; name: string; price?: string; description?: string; photoUrl?: string} =>
                typeof item?.name === 'string' && item.name.trim().length > 0,
            )
            .slice(0, 32)
            .map((item) => ({
              category:
                typeof item.category === 'string' && item.category.trim()
                  ? item.category.trim()
                  : 'Menu',
              name: item.name.trim(),
              price:
                typeof item.price === 'string' && item.price.trim()
                  ? item.price.trim()
                  : 'Price not listed',
              description:
                typeof item.description === 'string' ? item.description.trim() : '',
              ...(typeof item.photoUrl === 'string' && item.photoUrl.startsWith('https://')
                ? {photoUrl: item.photoUrl}
                : {}),
            }))
        : [];

    const parseModelJson = (rawText: string): ParsedMenuPayload => {
      if (!rawText.trim()) return {found: false, currency: '', summary: '', items: []};
      const cleaned = rawText
        .trim()
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '');
      try {
        return JSON.parse(cleaned) as ParsedMenuPayload;
      } catch {
        return {found: false, currency: '', summary: '', items: []};
      }
    };

    // 1. Fetch official website menu/media + Zomato live bundle + Swiggy live media in parallel (does not depend on search quota)
    const [siteContent, siteMedia, zomatoBundle, swiggyMedia] = await Promise.all([
      websiteUri ? fetchWebsiteMenuContent(websiteUri).catch(() => null) : Promise.resolve(null),
      websiteUri
        ? fetchWebsiteMedia(websiteUri).catch(() => ({venuePhotos: [], foodPhotos: [], menuBoardPhotos: []}))
        : Promise.resolve({venuePhotos: [], foodPhotos: [], menuBoardPhotos: []}),
      address ? fetchZomatoRestaurantBundle({name, address}).catch(() => null) : Promise.resolve(null),
      lat !== undefined && lng !== undefined
        ? fetchSwiggyRestaurantMedia({name, lat, lng}).catch(() => ({
            restaurantUrl: '',
            venuePhotos: [],
            foodPhotos: [],
            menuItems: [],
          }))
        : Promise.resolve({restaurantUrl: '', venuePhotos: [], foodPhotos: [], menuItems: []}),
    ]);

    const siteItems: ReturnType<typeof normalizeItems> = [];
    const siteCurrency = '';
    const siteSummary = '';

    const dedupeGallery = (list: GalleryMediaItem[], maxLen: number): GalleryMediaItem[] => {
      const seen = new Set<string>();
      const out: GalleryMediaItem[] = [];
      for (const item of list) {
        if (!item?.url || seen.has(item.url)) continue;
        seen.add(item.url);
        out.push(item);
        if (out.length >= maxLen) break;
      }
      return out;
    };

    const menuBoardPhotos = dedupeGallery(
      [...(zomatoBundle?.menuBoardPhotos ?? []), ...siteMedia.menuBoardPhotos],
      10,
    );
    const foodPhotos = dedupeGallery(
      [...(zomatoBundle?.foodPhotos ?? []), ...swiggyMedia.foodPhotos, ...siteMedia.foodPhotos],
      12,
    );

    const venuePhotos: Array<{
      thumbUrl: string;
      largeUrl: string;
      attribution: {displayName: string; uri: string | null} | null;
    }> = [];
    const seenVenueUrls = new Set<string>();
    for (const vp of [
      ...(zomatoBundle?.venuePhotos ?? []),
      ...swiggyMedia.venuePhotos,
      ...siteMedia.venuePhotos,
    ]) {
      if (!vp.url || seenVenueUrls.has(vp.url)) continue;
      seenVenueUrls.add(vp.url);
      venuePhotos.push({
        thumbUrl: vp.url,
        largeUrl: vp.url,
        attribution: vp.attribution,
      });
      if (venuePhotos.length >= 8) break;
    }

    const combinedItems =
      siteItems.length > 0
        ? siteItems
        : zomatoBundle && zomatoBundle.menuItems.length > 0
          ? normalizeItems(zomatoBundle.menuItems)
          : normalizeItems(swiggyMedia.menuItems);

    const directSources: Array<{url: string; title: string}> = [];
    for (const u of siteContent?.sourceUrls ?? []) {
      directSources.push({url: u, title: `${name} official website`});
    }
    if (zomatoBundle?.menuUrl) {
      directSources.push({url: zomatoBundle.menuUrl, title: `${name} menu on Zomato`});
    } else if (zomatoBundle?.orderUrl) {
      directSources.push({url: zomatoBundle.orderUrl, title: `${name} on Zomato`});
    }
    if (swiggyMedia.restaurantUrl) {
      directSources.push({url: swiggyMedia.restaurantUrl, title: `${name} on Swiggy`});
    }

    if (combinedItems.length > 0 || menuBoardPhotos.length > 0 || foodPhotos.length > 0) {
      const payload = {
        found: combinedItems.length > 0,
        currency: siteCurrency || (combinedItems.some((i) => i.price.includes('₹')) ? 'INR' : ''),
        summary:
          siteSummary ||
          (siteItems.length > 0
            ? 'Extracted from the cafe’s official website.'
            : zomatoBundle && zomatoBundle.menuItems.length > 0
              ? 'Live published menu & dish photos from Zomato.'
              : swiggyMedia.menuItems.length > 0
                ? 'Live menu highlights & dish photos from Swiggy.'
                : 'Live food & menu photos found online.'),
        items: combinedItems,
        menuBoardPhotos,
        foodPhotos,
        venuePhotos,
        sources: directSources.slice(0, 5),
      };
      if (cafeMenuCache.size >= 200) {
        const oldest = cafeMenuCache.keys().next().value;
        if (oldest) cafeMenuCache.delete(oldest);
      }
      cafeMenuCache.set(menuCacheKey, {
        expiresAt: Date.now() + CAFE_MENU_CACHE_TTL_MS,
        payload,
      });
      return {status: 200, payload};
    }

    return {
      status: 200,
      payload: {
        found: false,
        currency: '',
        summary: '',
        items: [],
        menuBoardPhotos,
        foodPhotos,
        venuePhotos,
        sources: directSources,
      },
    };
    };

    const run = async (): Promise<{status: number; payload: Record<string, unknown>}> => {
      try {
        return await resolveMenuOutcome();
      } finally {
        cafeMenuInflight.delete(menuCacheKey);
      }
    };
    const promise = run();
    cafeMenuInflight.set(menuCacheKey, promise);
    const outcome = await promise;
    res.status(outcome.status).json(outcome.payload);
  });

  interface LiveDishOffer {
    platform: string;
    dishMatched: string;
    price: string;
    numericPrice?: number;
    note: string;
    url: string;
  }

  interface CompareDishCacheEntry {
    expiresAt: number;
    payload: {
      found: boolean;
      lowestSummary: string;
      offers: Array<{
        platform: string;
        dishMatched: string;
        price: string;
        note: string;
        url: string;
      }>;
      sources: Array<{url: string; title: string}>;
    };
  }

  const COMPARE_DISH_CACHE_TTL_MS = 10 * 60 * 1000;
  const compareDishCache = new Map<string, CompareDishCacheEntry>();

  // Uses shared helper functions (tokenizeMeaningful, restaurantNamesMatch, scoreDishMatch, formatInr, extractAreaCandidates) defined at module scope above.

  async function fetchSwiggyDishOffers(params: {
    name: string;
    dish: string;
    lat?: number;
    lng?: number;
  }): Promise<LiveDishOffer[]> {
    const {name, dish, lat, lng} = params;
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      return [];
    }

    const headers = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36',
      Accept: 'application/json',
    };

    const queryStr = dish ? `${name} ${dish}` : name;
    const dishSearchUrl = `https://www.swiggy.com/dapi/restaurants/search/v3?lat=${encodeURIComponent(
      String(lat),
    )}&lng=${encodeURIComponent(String(lng))}&str=${encodeURIComponent(
      queryStr,
    )}&trackingId=undefined&submitAction=ENTER&queryUniqueId=${Date.now()}&selectedPLTab=DISH`;
    const restSearchUrl = `https://www.swiggy.com/dapi/restaurants/search/v3?lat=${encodeURIComponent(
      String(lat),
    )}&lng=${encodeURIComponent(String(lng))}&str=${encodeURIComponent(
      name,
    )}&trackingId=undefined&submitAction=ENTER&queryUniqueId=${Date.now() + 1}&selectedPLTab=RESTAURANT`;

    try {
      const [dishRes, restRes] = await Promise.all([
        fetch(dishSearchUrl, {headers, signal: AbortSignal.timeout(4500)}).catch(() => null),
        fetch(restSearchUrl, {headers, signal: AbortSignal.timeout(4500)}).catch(() => null),
      ]);

      let restPageUrl = '';
      if (restRes && restRes.ok) {
        try {
          const restJson = (await restRes.json()) as {
            data?: {cards?: Array<Record<string, unknown>>};
          };
          for (const cardWrap of restJson?.data?.cards ?? []) {
            const grouped = (
              cardWrap as {groupedCard?: {cardGroupMap?: {RESTAURANT?: {cards?: Array<Record<string, unknown>>}}}}
            )?.groupedCard?.cardGroupMap?.RESTAURANT?.cards;
            for (const item of grouped ?? []) {
              const info = (
                item as {
                  card?: {
                    card?: {
                      info?: {
                        id?: string;
                        name?: string;
                        slugs?: {city?: string; restaurant?: string};
                      };
                    };
                  };
                }
              )?.card?.card?.info;
              if (info?.id && info.name && restaurantNamesMatch(info.name, name)) {
                const restSlug = info.slugs?.restaurant;
                if (restSlug) {
                  restPageUrl = `https://www.swiggy.com/restaurants/${encodeURIComponent(restSlug)}-${encodeURIComponent(info.id)}`;
                  break;
                }
              }
            }
            if (restPageUrl) break;
          }
        } catch {
          // Ignore malformed restaurant search response
        }
      }

      const candidates: Array<{
        dishName: string;
        priceRupees: number;
        score: number;
        url: string;
      }> = [];

      if (dishRes && dishRes.ok) {
        try {
          const dishJson = (await dishRes.json()) as {
            data?: {cards?: Array<Record<string, unknown>>};
          };
          for (const cardWrap of dishJson?.data?.cards ?? []) {
            const grouped = (
              cardWrap as {groupedCard?: {cardGroupMap?: {DISH?: {cards?: Array<Record<string, unknown>>}}}}
            )?.groupedCard?.cardGroupMap?.DISH?.cards;
            for (const g of grouped ?? []) {
              const card = (
                g as {
                  card?: {
                    card?: {
                      info?: {name?: string; description?: string; price?: number; finalPrice?: number; defaultPrice?: number};
                      dishes?: Array<{
                        info?: {name?: string; description?: string; price?: number; finalPrice?: number; defaultPrice?: number};
                      }>;
                      restaurant?: {
                        info?: {
                          id?: string;
                          name?: string;
                          slugs?: {city?: string; restaurant?: string};
                        };
                      };
                    };
                  };
                }
              )?.card?.card;
              const restInfo = card?.restaurant?.info;
              if (!restInfo?.name || !restaurantNamesMatch(restInfo.name, name)) {
                continue;
              }
              const entryUrl =
                restInfo.id && restInfo.slugs?.restaurant
                  ? `https://www.swiggy.com/restaurants/${encodeURIComponent(restInfo.slugs.restaurant)}-${encodeURIComponent(restInfo.id)}`
                  : restPageUrl;
              if (!restPageUrl && entryUrl) restPageUrl = entryUrl;

              const dishInfos = [
                ...(card?.info ? [card.info] : []),
                ...((card?.dishes ?? []).map((d) => d.info).filter((x): x is NonNullable<typeof x> => Boolean(x))),
              ];
              for (const d of dishInfos) {
                if (!d.name) continue;
                const rawPaise = d.finalPrice ?? d.price ?? d.defaultPrice;
                if (typeof rawPaise !== 'number' || !Number.isFinite(rawPaise) || rawPaise <= 0) {
                  continue;
                }
                const priceRupees = rawPaise / 100;
                const score = scoreDishMatch(d.name, d.description ?? '', dish);
                candidates.push({
                  dishName: d.name,
                  priceRupees,
                  score,
                  url: entryUrl || restPageUrl,
                });
              }
            }
          }
        } catch {
          // Ignore malformed dish search response
        }
      }

      const requiredMinScore = dish ? 10 : 1;
      const strongMatches = candidates.filter((c) => c.score >= requiredMinScore);
      if (strongMatches.length > 0) {
        strongMatches.sort((a, b) => a.priceRupees - b.priceRupees || b.score - a.score);
        const best = strongMatches[0];
        return [
          {
            platform: 'Swiggy',
            dishMatched: best.dishName.slice(0, 80),
            price: formatInr(best.priceRupees),
            numericPrice: best.priceRupees,
            note: 'Live Swiggy menu price',
            url: best.url || restPageUrl,
          },
        ];
      }

      if (restPageUrl) {
        return [
          {
            platform: 'Swiggy',
            dishMatched: dish || name,
            price: 'See live menu',
            note: 'Verified restaurant listing',
            url: restPageUrl,
          },
        ];
      }
      return [];
    } catch {
      return [];
    }
  }

  async function fetchZomatoDishOffers(params: {
    name: string;
    address: string;
    dish: string;
  }): Promise<LiveDishOffer[]> {
    const {name, address, dish} = params;
    const headers = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36',
      Accept: 'application/json',
    };

    try {
      const areaCandidates = extractAreaCandidates(address);
      let entityId: number | string | null = null;
      let entityType = 'city';

      for (const hint of areaCandidates) {
        const locRes = await fetch(
          `https://www.zomato.com/webroutes/location/search?q=${encodeURIComponent(hint)}`,
          {headers, signal: AbortSignal.timeout(3500)},
        ).catch(() => null);
        if (!locRes || !locRes.ok) continue;
        const locJson = (await locRes.json()) as {
          locationSuggestions?: Array<{
            entity_id?: number | string;
            entity_type?: string;
          }>;
        };
        const suggestions = locJson?.locationSuggestions ?? [];
        const picked =
          suggestions.find((s) => s.entity_type === 'city') ??
          suggestions.find((s) => s.entity_type === 'subzone' || s.entity_type === 'zone') ??
          suggestions[0];
        if (picked?.entity_id && picked?.entity_type) {
          entityId = picked.entity_id;
          entityType = picked.entity_type;
          break;
        }
      }

      if (!entityId) return [];

      const autoRes = await fetch(
        `https://www.zomato.com/webroutes/search/autoSuggest?q=${encodeURIComponent(
          name,
        )}&entityId=${encodeURIComponent(String(entityId))}&entityType=${encodeURIComponent(entityType)}`,
        {headers, signal: AbortSignal.timeout(4000)},
      ).catch(() => null);
      if (!autoRes || !autoRes.ok) return [];

      const autoJson = (await autoRes.json()) as {
        results?: Array<{
          entityType?: string;
          info?: {name?: string};
          actionInfo?: {clickUrl?: string};
          items?: Array<{
            entityType?: string;
            info?: {name?: string};
            actionInfo?: {clickUrl?: string};
          }>;
        }>;
      };

      const flatEntries: Array<{name: string; clickUrl: string}> = [];
      for (const resItem of autoJson?.results ?? []) {
        if (resItem.entityType === 'restaurant' && resItem.info?.name && resItem.actionInfo?.clickUrl) {
          flatEntries.push({name: resItem.info.name, clickUrl: resItem.actionInfo.clickUrl});
        }
        if (Array.isArray(resItem.items)) {
          for (const sub of resItem.items) {
            if (sub.info?.name && sub.actionInfo?.clickUrl) {
              flatEntries.push({name: sub.info.name, clickUrl: sub.actionInfo.clickUrl});
            }
          }
        }
      }

      const areaWords = tokenizeMeaningful(address).slice(0, 3);
      const matchedRestaurants = flatEntries.filter((entry) => restaurantNamesMatch(entry.name, name));
      if (matchedRestaurants.length === 0) return [];

      // Prefer outlet whose clickUrl contains neighbourhood words from formattedAddress
      matchedRestaurants.sort((a, b) => {
        const aHits = areaWords.filter((w) => a.clickUrl.toLowerCase().includes(w)).length;
        const bHits = areaWords.filter((w) => b.clickUrl.toLowerCase().includes(w)).length;
        return bHits - aHits;
      });

      const cleanPath = matchedRestaurants[0].clickUrl
        .replace(/^\/[a-z]{2}-[a-z]{2}\//i, '/')
        .replace(/\/+$/, '');
      const orderPath = cleanPath.endsWith('/order') ? cleanPath : `${cleanPath}/order`;
      const fullOrderUrl = `https://www.zomato.com${orderPath}`;

      const pageRes = await fetch(
        `https://www.zomato.com/webroutes/getPage?page_url=${encodeURIComponent(orderPath)}`,
        {headers, signal: AbortSignal.timeout(4500)},
      ).catch(() => null);

      const mainRestaurantUrl = `https://www.zomato.com${cleanPath}`;
      if (!pageRes || !pageRes.ok) {
        return [
          {
            platform: 'Zomato',
            dishMatched: dish || name,
            price: 'See live menu',
            note: 'Verified restaurant listing',
            url: mainRestaurantUrl,
          },
        ];
      }

      const pageJson = (await pageRes.json()) as {
        page_data?: {
          order?: {
            menuList?: {
              menus?: Array<{
                menu?: {
                  categories?: Array<{
                    category?: {
                      items?: Array<{
                        item?: {
                          name?: string;
                          desc?: string;
                          price?: number;
                          display_price?: number;
                          min_price?: number;
                        };
                      }>;
                    };
                  }>;
                };
              }>;
            };
          };
        };
      };

      const dishMatches: Array<{dishName: string; priceNum: number; score: number}> = [];
      for (const m of pageJson?.page_data?.order?.menuList?.menus ?? []) {
        for (const cat of m?.menu?.categories ?? []) {
          for (const it of cat?.category?.items ?? []) {
            const item = it?.item;
            if (!item?.name) continue;
            const rawPrice = item.display_price ?? item.price ?? item.min_price;
            if (typeof rawPrice !== 'number' || !Number.isFinite(rawPrice) || rawPrice <= 0) {
              continue;
            }
            const score = scoreDishMatch(item.name, item.desc ?? '', dish);
            dishMatches.push({
              dishName: item.name,
              priceNum: rawPrice,
              score,
            });
          }
        }
      }

      const requiredScore = dish ? 10 : 1;
      const filtered = dishMatches.filter((d) => d.score >= requiredScore);
      if (filtered.length > 0) {
        filtered.sort((a, b) => a.priceNum - b.priceNum || b.score - a.score);
        const best = filtered[0];
        return [
          {
            platform: 'Zomato',
            dishMatched: best.dishName.slice(0, 80),
            price: formatInr(best.priceNum),
            numericPrice: best.priceNum,
            note: 'Live Zomato menu price',
            url: fullOrderUrl,
          },
        ];
      }

      return [
        {
          platform: 'Zomato',
          dishMatched: dish || name,
          price: 'See live menu',
          note: 'Verified restaurant listing',
          url: fullOrderUrl,
        },
      ];
    } catch {
      return [];
    }
  }

  async function fetchOfficialSiteDishOffers(params: {
    name: string;
    dish: string;
    websiteUri: string;
  }): Promise<LiveDishOffer[]> {
    const {name, dish, websiteUri} = params;
    if (!websiteUri) return [];

    try {
      const siteContent = await Promise.race([
        fetchWebsiteMenuContent(websiteUri),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
      ]);
      if (!siteContent) return [];

      // Fast deterministic extraction of explicit dish prices from official website lines (no Gemini quota needed)
      if (dish) {
        const lines = siteContent.text.split(/\n+/);
        const candidates: Array<{dishName: string; priceNum: number; priceStr: string; score: number}> = [];
        for (let i = 0; i < lines.length; i += 1) {
          const windowText = [lines[i], lines[i + 1] ?? ''].join(' ').trim();
          if (windowText.length > 180) continue;
          const score = scoreDishMatch(lines[i], lines[i + 1] ?? '', dish);
          if (score < 10) continue;
          const priceMatch = windowText.match(/(?:₹|Rs\.?|INR)\s*([0-9]{2,5}(?:\.[0-9]{1,2})?)/i);
          if (!priceMatch) continue;
          const num = Number(priceMatch[1]);
          if (!Number.isFinite(num) || num <= 0 || num > 50000) continue;
          candidates.push({
            dishName: lines[i].replace(/(?:₹|Rs\.?|INR)\s*[0-9.,]+/gi, '').trim().slice(0, 80) || dish,
            priceNum: num,
            priceStr: formatInr(num),
            score,
          });
        }
        if (candidates.length > 0) {
          candidates.sort((a, b) => a.priceNum - b.priceNum || b.score - a.score);
          const best = candidates[0];
          return [
            {
              platform: 'Official website',
              dishMatched: best.dishName,
              price: best.priceStr,
              numericPrice: best.priceNum,
              note: 'Official store / menu',
              url: siteContent.sourceUrls[0] || websiteUri,
            },
          ];
        }
      }

      return [];
    } catch {
      return [];
    }
  }

  // Live online food delivery & menu price check across Swiggy, Zomato, official site, and web citations.
  app.post('/api/compare-dish-price', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      name?: unknown;
      address?: unknown;
      dish?: unknown;
      websiteUri?: unknown;
      lat?: unknown;
      lng?: unknown;
      forceRefresh?: unknown;
    };
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 160) : '';
    const address = typeof body.address === 'string' ? body.address.trim().slice(0, 240) : '';
    const dish = typeof body.dish === 'string' ? body.dish.trim().slice(0, 80) : '';
    const websiteUri = typeof body.websiteUri === 'string' ? body.websiteUri.trim().slice(0, 240) : '';
    const lat = typeof body.lat === 'number' && Number.isFinite(body.lat) ? body.lat : undefined;
    const lng = typeof body.lng === 'number' && Number.isFinite(body.lng) ? body.lng : undefined;
    const forceRefresh = body.forceRefresh === true;

    if (!name) {
      res.status(400).json({error: 'INVALID_REQUEST', message: 'A valid restaurant name is required.'});
      return;
    }

    const cacheKey = `${name.toLowerCase()}|${dish.toLowerCase()}|${address.toLowerCase().slice(0, 60)}`;
    if (!forceRefresh) {
      const cached = compareDishCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        res.json(cached.payload);
        return;
      }
    }

    try {
      // 1. Check live Swiggy, Zomato, and official restaurant website in parallel
      const [swiggyOffers, zomatoOffers, siteOffers] = await Promise.all([
        fetchSwiggyDishOffers({name, dish, lat, lng}),
        fetchZomatoDishOffers({name, address, dish}),
        fetchOfficialSiteDishOffers({name, dish, websiteUri}),
      ]);

      const directOffers: LiveDishOffer[] = [...swiggyOffers, ...zomatoOffers, ...siteOffers];
      const numericOffers = directOffers
        .filter((o): o is LiveDishOffer & {numericPrice: number} => typeof o.numericPrice === 'number')
        .sort((a, b) => a.numericPrice - b.numericPrice);

      if (directOffers.length > 0) {
        let lowestSummary =
          'Verified platform menu links found — open a platform below to check live delivery offers.';
        if (numericOffers.length > 0) {
          const lowest = numericOffers[0];
          const second = numericOffers[1];
          if (second && Math.abs(lowest.numericPrice - second.numericPrice) < 0.01) {
            lowestSummary = `Lowest spotted online: ${lowest.price} on both ${lowest.platform} and ${second.platform}.`;
          } else if (second) {
            lowestSummary = `Lowest spotted online: ${lowest.price} on ${lowest.platform} (vs ${second.price} on ${second.platform}).`;
          } else {
            lowestSummary = `Spotted on ${lowest.platform}: ${lowest.price} (${lowest.dishMatched}).`;
          }
        }

        const sanitizedOffers = directOffers.map(({numericPrice: _n, ...rest}) => rest);
        const sources = directOffers
          .filter((o) => Boolean(o.url))
          .map((o) => ({url: o.url, title: `${name} on ${o.platform}`}));

        const payload = {
          found: true,
          lowestSummary,
          offers: sanitizedOffers,
          sources,
        };
        if (compareDishCache.size >= 250) {
          const oldest = compareDishCache.keys().next().value;
          if (oldest) compareDishCache.delete(oldest);
        }
        compareDishCache.set(cacheKey, {
          expiresAt: Date.now() + COMPARE_DISH_CACHE_TTL_MS,
          payload,
        });
        res.json(payload);
        return;
      }

      res.json({
        found: false,
        lowestSummary: '',
        offers: [],
        sources: [],
      });
    } catch (error) {
      const rawMsg =
        error instanceof Error ? error.message : 'Unable to check live delivery prices right now.';
      const isQuota = /429|resource_exhausted|quota/i.test(rawMsg);
      res.status(isQuota ? 429 : 502).json({
        error: isQuota ? 'PRICE_QUOTA_EXCEEDED' : 'PRICE_CHECK_FAILED',
        message: isQuota
          ? 'Live preview is taking a quick break—tap below to check the latest menu & prices directly on Zomato, Swiggy, or Google.'
          : 'Unable to check live delivery prices right now.',
      });
    }
  });

  return app;
}

async function startServer(): Promise<void> {
  await import('dotenv/config');
  const currentFilename = fileURLToPath(import.meta.url);
  const currentDirname = path.dirname(currentFilename);
  const app = createApiApp();
  const httpServer = http.createServer(app);

  if (!isProduction) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: {server: httpServer},
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(currentDirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Cafe Finder server listening on http://localhost:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  void startServer();
}
