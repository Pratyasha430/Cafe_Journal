export interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: {lat: number; lon: number};
  tags?: Record<string, string>;
}

export function formatOsmAddress(tags: Record<string, string>): string {
  const line1 = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ').trim();
  const parts = [
    line1,
    tags['addr:suburb'] || tags['addr:neighbourhood'] || tags['addr:quarter'],
    tags['addr:city'] || tags['addr:town'] || tags['addr:village'],
    tags['addr:postcode'],
  ].filter((v): v is string => Boolean(v && v.trim()));
  if (parts.length > 0) return parts.join(', ');
  if (tags['addr:full']) return tags['addr:full'];
  return 'Address not listed on OpenStreetMap';
}

const DAY_INDEX: Record<string, number> = {
  su: 0, sun: 0,
  mo: 1, mon: 1,
  tu: 2, tue: 2,
  we: 3, wed: 3,
  th: 4, thu: 4,
  fr: 5, fri: 5,
  sa: 6, sat: 6,
};

const FULL_DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON_FIRST_DAYS = [1, 2, 3, 4, 5, 6, 0];

function parseOsmTimeToMinutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || h < 0 || h > 24 || min < 0 || min > 59) {
    return null;
  }
  return h * 60 + min;
}

function expandOsmDayPart(daySpec: string): number[] | null {
  const cleaned = daySpec.trim().toLowerCase();
  if (!cleaned || cleaned === 'daily') return [0, 1, 2, 3, 4, 5, 6];
  const days = new Set<number>();
  for (const part of cleaned.split(',')) {
    const p = part.trim();
    if (!p) continue;
    if (p.includes('-')) {
      const [startStr, endStr] = p.split('-').map((s) => s.trim());
      const s = DAY_INDEX[startStr];
      const e = DAY_INDEX[endStr];
      if (s === undefined || e === undefined) return null;
      let cur = s;
      for (let i = 0; i < 7; i += 1) {
        days.add(cur);
        if (cur === e) break;
        cur = (cur + 1) % 7;
      }
    } else {
      const d = DAY_INDEX[p];
      if (d === undefined) return null;
      days.add(d);
    }
  }
  return days.size > 0 ? Array.from(days) : null;
}

function formatMinutes12h(totalMin: number): string {
  const wrapped = ((totalMin % 1440) + 1440) % 1440;
  const h24 = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  const ap = h24 >= 12 ? 'pm' : 'am';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ap}`;
}

export function evaluateOsmOpeningHours(
  raw: string,
  lng: number,
): {isOpenNow: boolean | null; weekdayDescriptions: string[]} {
  const trimmed = raw.trim();
  if (!trimmed) return {isOpenNow: null, weekdayDescriptions: []};
  if (/^24\/7$/i.test(trimmed)) {
    return {
      isOpenNow: true,
      weekdayDescriptions: MON_FIRST_DAYS.map((d) => `${FULL_DAY_NAMES[d]}: Open 24 hours`),
    };
  }

  const isIndia = lng >= 68 && lng <= 97.5;
  const offsetMin = isIndia ? 330 : Math.round(lng / 15) * 60;
  const localNow = new Date(Date.now() + offsetMin * 60_000);
  const today = localNow.getUTCDay();
  const yesterday = (today + 6) % 7;
  const nowMin = localNow.getUTCHours() * 60 + localNow.getUTCMinutes();

  let matchedRuleState: boolean | null = null;
  const perDayText = new Map<number, string>();
  const fallbackLines: string[] = [];

  for (const rawRule of trimmed.split(';')) {
    const rule = rawRule.trim();
    if (!rule) continue;

    const m = /^(?:([A-Za-z,\-\s]+?)\s+)?(off|closed|open|\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}(?:\s*,\s*\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2})*)$/i.exec(
      rule,
    );
    if (!m) {
      fallbackLines.push(rule);
      continue;
    }

    const daySpec = (m[1] || '').trim();
    const timeSpec = (m[2] || '').trim();
    const days = expandOsmDayPart(daySpec || 'daily');
    if (!days) {
      fallbackLines.push(rule);
      continue;
    }

    if (/^(off|closed)$/i.test(timeSpec)) {
      for (const d of days) perDayText.set(d, 'Closed');
      if (days.includes(today)) matchedRuleState = false;
      continue;
    }
    if (/^open$/i.test(timeSpec)) {
      for (const d of days) perDayText.set(d, 'Open 24 hours');
      if (days.includes(today)) matchedRuleState = true;
      continue;
    }

    const ranges = timeSpec.split(',').map((r) => r.trim());
    const formattedRanges: string[] = [];
    let openOnThisRule = false;
    for (const r of ranges) {
      const [startStr, endStr] = r.split('-').map((s) => s.trim());
      const startMin = parseOsmTimeToMinutes(startStr);
      const endMin = parseOsmTimeToMinutes(endStr);
      if (startMin === null || endMin === null) continue;
      formattedRanges.push(`${formatMinutes12h(startMin)} – ${formatMinutes12h(endMin)}`);
      if (endMin > startMin) {
        if (days.includes(today) && nowMin >= startMin && nowMin < endMin) {
          openOnThisRule = true;
        }
      } else if (endMin === startMin) {
        if (days.includes(today)) openOnThisRule = true;
      } else if (
        (days.includes(today) && nowMin >= startMin) ||
        (days.includes(yesterday) && nowMin < endMin)
      ) {
        openOnThisRule = true;
      }
    }
    if (formattedRanges.length > 0) {
      const label = formattedRanges.join(', ');
      for (const d of days) perDayText.set(d, label);
    }
    if (days.includes(today) || days.includes(yesterday)) {
      if (openOnThisRule) {
        matchedRuleState = true;
      } else if (days.includes(today) && matchedRuleState === null) {
        matchedRuleState = false;
      }
    }
  }

  const weekdayDescriptions =
    perDayText.size > 0
      ? MON_FIRST_DAYS.map((d) => `${FULL_DAY_NAMES[d]}: ${perDayText.get(d) ?? 'Closed'}`)
      : fallbackLines;

  return {isOpenNow: matchedRuleState, weekdayDescriptions};
}

export function mapOsmElementToCafe(el: OverpassElement) {
  const tags = el.tags ?? {};
  const lat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
  const lng = typeof el.lon === 'number' ? el.lon : el.center?.lon;
  const name = (tags.name || tags['name:en'] || '').trim();
  if (!name || typeof lat !== 'number' || typeof lng !== 'number') return null;

  const outdoorTag = (tags.outdoor_seating || '').toLowerCase();
  const dogTag = (tags.dog || tags.pets || '').toLowerCase();
  const vegTag = (tags['diet:vegetarian'] || tags['diet:vegan'] || '').toLowerCase();
  const cuisine = (tags.cuisine || '').toLowerCase();
  const amenity = (tags.amenity || '').toLowerCase();
  const shop = (tags.shop || '').toLowerCase();
  const primaryType =
    shop === 'bakery' || shop === 'pastry'
      ? 'bakery'
      : shop === 'coffee'
        ? 'coffee_shop'
        : amenity === 'restaurant'
          ? 'restaurant'
          : amenity === 'fast_food'
            ? 'fast_food'
            : 'cafe';

  const openingHours = tags.opening_hours || '';
  const parsedHours = evaluateOsmOpeningHours(openingHours, lng);
  const website = tags.website || tags['contact:website'] || '';
  const safeWebsite = website
    ? website.startsWith('http://') || website.startsWith('https://')
      ? website
      : `https://${website}`
    : '';

  const summaryParts: string[] = [];
  if (tags.cuisine) summaryParts.push(`Cuisine: ${tags.cuisine.replace(/;/g, ', ')}`);
  if (tags.description) summaryParts.push(tags.description);
  if (tags.internet_access === 'wlan' || tags.internet_access === 'yes') {
    summaryParts.push('Wi-Fi available');
  }

  const osmImage = (tags.image || '').trim();
  const safeOsmImage = osmImage.startsWith('https://') ? osmImage : null;

  return {
    id: `osm_${el.type}_${el.id}`,
    osmType: el.type,
    osmId: el.id,
    displayName: name,
    location: {lat, lng},
    formattedAddress: formatOsmAddress(tags),
    rating: null,
    userRatingCount: 0,
    priceLevel: null,
    priceLevelLabel: 'Price unknown',
    isOpenNow: parsedHours.isOpenNow,
    openingHoursRaw: openingHours,
    weekdayDescriptions: parsedHours.weekdayDescriptions,
    businessStatus: 'OPERATIONAL',
    primaryType,
    googleMapsURI: `https://www.openstreetmap.org/${el.type}/${el.id}`,
    websiteURI: safeWebsite,
    photoUrl: safeOsmImage,
    editorialSummary: summaryParts.join(' · ') || undefined,
    outdoorSeating:
      outdoorTag === 'yes' ? true : outdoorTag === 'no' ? false : null,
    allowsDogs:
      dogTag === 'yes' || dogTag === 'leashed' ? true : dogTag === 'no' ? false : null,
    servesDessert:
      shop === 'bakery' ||
      shop === 'pastry' ||
      /cake|dessert|pastry|sweet|bakery|ice_cream|donut|waffle|crepe/.test(cuisine)
        ? true
        : null,
    servesCoffee:
      primaryType === 'cafe' ||
      primaryType === 'coffee_shop' ||
      /coffee|espresso/.test(cuisine)
        ? true
        : null,
    servesVegetarianFood:
      vegTag === 'yes' || vegTag === 'only' ? true : vegTag === 'no' ? false : null,
    servesBreakfast: /breakfast|brunch/.test(cuisine) ? true : null,
    servesBrunch: /brunch/.test(cuisine) ? true : null,
    cuisine: tags.cuisine || '',
    wifi: tags.internet_access || tags.wifi || '',
  };
}
