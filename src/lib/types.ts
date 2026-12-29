export type RadiusKm = 1 | 3 | 5;

export type VibeTag =
  | 'quiet'
  | 'work friendly'
  | 'outdoor seating'
  | 'pet friendly'
  | 'dessert'
  | 'budget friendly'
  | 'late night';

export type PersonalTag = string;

export type AmbienceGroupTag = 'couple_friendly' | 'solo' | 'friends' | 'family_friendly';

export type VisitStatus = '' | 'want_to_go' | 'visited';

export type NoiseLevel = '' | 'quiet' | 'moderate' | 'lively';

export type SortOption = 'best_match' | 'rating' | 'distance';

export type AppView = 'explore' | 'preferences' | 'favourites';

export type RouteTravelMode = 'WALKING' | 'BICYCLING' | 'DRIVING';

export interface RouteEstimate {
  mode: RouteTravelMode;
  status: 'loading' | 'ok' | 'unavailable' | 'error';
  distanceMeters?: number;
  durationMillis?: number;
  isEstimated?: boolean;
  errorMessage?: string;
  polyline?: LatLngPoint[];
}

export type CafeRouteMap = Partial<Record<RouteTravelMode, RouteEstimate>>;

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface SearchArea {
  lat: number;
  lng: number;
  label: string;
  source: 'gps' | 'typed';
}

export interface PhotoCredit {
  displayName: string;
  uri?: string | null;
}

export interface CafePhoto {
  thumbUrl: string;
  largeUrl: string;
  attribution: PhotoCredit | null;
}

export interface CafeReview {
  authorName: string;
  authorUri?: string | null;
  rating: number | null;
  relativeTime: string;
  text: string;
}

export interface MenuItem {
  category: string;
  name: string;
  price: string;
  description: string;
  photoUrl?: string;
}

export interface MenuSource {
  url: string;
  title: string;
}

export interface MenuGalleryPhoto {
  url: string;
  thumbUrl?: string;
  proxyUrl?: string;
  caption?: string;
  label?: string;
  price?: string;
}

export interface CafeMenuState {
  status: 'idle' | 'loading' | 'loaded' | 'error';
  found: boolean;
  currency: string;
  summary: string;
  items: MenuItem[];
  sources: MenuSource[];
  menuBoardPhotos?: MenuGalleryPhoto[];
  foodPhotos?: MenuGalleryPhoto[];
  venuePhotos?: CafePhoto[];
  errorMessage?: string;
}

export type OwnerPhotoCategory = 'cover' | 'interior' | 'exterior' | 'food' | 'menu';

export interface CafeProfileDoc {
  placeId: string;
  ownerId: string;
  displayName: string;
  coverPhotoUrl: string;
  coverPhotoId: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface OwnerPhotoDoc {
  photoId: string;
  placeId: string;
  ownerId: string;
  uploaderId: string;
  category: OwnerPhotoCategory;
  url: string;
  storagePath: string;
  caption: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface OwnerMenuItemDoc {
  itemId: string;
  placeId: string;
  ownerId: string;
  uploaderId: string;
  category: string;
  name: string;
  price: string;
  description: string;
  photoUrl: string;
  storagePath: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CafeOwnerData {
  status: 'idle' | 'loading' | 'loaded' | 'error';
  profile: CafeProfileDoc | null;
  photos: OwnerPhotoDoc[];
  menuItems: OwnerMenuItemDoc[];
  errorMessage?: string;
}

export interface LiveCafe {
  id: string;
  displayName: string;
  location: LatLngPoint;
  formattedAddress: string;
  rating: number | null;
  userRatingCount: number;
  /** Mapped 1-4 from Places priceLevel enum (FREE=0, INEXPENSIVE=1, MODERATE=2, EXPENSIVE=3, VERY_EXPENSIVE=4) */
  priceLevel: number | null;
  priceLevelLabel: string;
  isOpenNow: boolean | null;
  weekdayDescriptions: string[];
  businessStatus: string;
  primaryType?: string;
  googleMapsURI: string;
  photoUrl: string | null;
  photoAttribution: PhotoCredit | null;
  photoCandidates?: CafePhoto[];
  // On-demand atmosphere extras (fetched only for Top 3 or detail drawer to control cost)
  extrasLoaded: boolean;
  outdoorSeating?: boolean | null;
  allowsDogs?: boolean | null;
  servesDessert?: boolean | null;
  // On-demand full details (fetched only when opening a cafe's Details drawer)
  detailsLoaded?: boolean;
  detailsError?: string;
  photosList?: CafePhoto[];
  websiteURI?: string;
  editorialSummary?: string;
  priceRangeText?: string;
  servesCoffee?: boolean | null;
  servesBreakfast?: boolean | null;
  servesBrunch?: boolean | null;
  servesLunch?: boolean | null;
  servesDinner?: boolean | null;
  servesVegetarianFood?: boolean | null;
  reviews?: CafeReview[];
}

export interface UserPreferences {
  budget: 1 | 2 | 3 | 4;
  maxKm: RadiusKm;
  minRating: number;
  tags: VibeTag[];
  defaultTravelMode?: RouteTravelMode;
}

export type TasteOrder = 'iced_coffee' | 'hot_espresso' | 'chai_snacks' | 'desserts';
export type TasteVibe = 'quiet_minimal' | 'cozy_warm' | 'lively_aesthetic';
export type TasteCompany = 'solo' | 'partner' | 'friends' | 'family';

export interface TasteProfile {
  order: TasteOrder;
  vibe: TasteVibe;
  company: TasteCompany;
  updatedAt: string;
}

/**
 * Strictly stored in localStorage.
 * Per Google Maps Platform Places policies, ONLY the placeId plus the user's
 * own notes, tags, noise rating, journal entries, and saved date are persisted locally.
 */
export interface FavouriteRecord {
  placeId: string;
  note: string;
  tags: PersonalTag[];
  ambienceTags?: AmbienceGroupTag[];
  noise: NoiseLevel;
  visited?: boolean;
  orderedDish?: string;
  cupRating?: number | null;
  visitDate?: string;
  visitStatus?: VisitStatus;
  personalRating?: number | null;
  visitedDate?: string;
  visitMemory?: string;
  collections?: string[];
  mustTryItems?: string[];
  topRank?: 1 | 2 | 3 | null;
  savedOn: string;
}

export interface ScoreBreakdown {
  score: number;
  ratingScore: number;
  closeness: number;
  preferenceMatch: number;
  popularity: number;
  matchedCriteria: string[];
  unknownCriteria: string[];
  missedCriteria: string[];
}

export interface RankedCafe {
  cafe: LiveCafe;
  distanceKm: number;
  breakdown: ScoreBreakdown;
  reason: string;
}

export interface SearchFilters {
  openNowOnly: boolean;
  minRating: number;
  maxBudget: 1 | 2 | 3 | 4;
  radiusKm: RadiusKm;
  sortBy: SortOption;
}

export const VIBE_TAGS: {id: VibeTag; label: string; hint: string}[] = [
  {id: 'quiet', label: 'Quiet', hint: 'Uses your saved noise tags'},
  {id: 'work friendly', label: 'Work friendly', hint: 'Uses your saved WiFi & socket tags'},
  {id: 'outdoor seating', label: 'Outdoor seating', hint: 'Patio, garden, or sidewalk tables'},
  {id: 'pet friendly', label: 'Pet friendly', hint: 'Welcomes furry companions'},
  {id: 'budget friendly', label: 'Budget-friendly', hint: 'Affordable everyday cafes & chai spots'},
  {id: 'late night', label: 'Late-night', hint: 'Open late into the evening (10 pm+)'},
  {id: 'dessert', label: 'Dessert', hint: 'Bakeries, cakes, pastries & sweet treats'},
];

export type FoodPricePlatform = 'dine_in' | 'swiggy' | 'zomato';

export interface DishPriceLog {
  logId: string;
  placeId: string;
  userId: string;
  dishName: string;
  platform: FoodPricePlatform;
  priceInr: number;
  note: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserFoodPreferences {
  cravings: string[];
  dietaryTags: string[];
  activeCraving: string;
}

export interface OnlinePlatformOffer {
  platform: string;
  dishMatched: string;
  price: string;
  note: string;
  url: string;
}

export interface LivePriceComparisonState {
  status: 'idle' | 'loading' | 'loaded' | 'error';
  found: boolean;
  lowestSummary: string;
  offers: OnlinePlatformOffer[];
  sources: MenuSource[];
  errorMessage?: string;
}


