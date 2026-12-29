import {useEffect, useState} from 'react';
import {
  Award,
  Bike,
  Bookmark,
  ExternalLink,
  Loader2,
  MapPin,
  MessageSquareQuote,
  Plus,
  Route,
  Share2,
  Star,
  Store,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  buildAllDeliverySearchUrl,
  buildMagicpinSearchUrl,
  buildSwiggySearchUrl,
  buildZomatoSearchUrl,
  formatEstimatedPerPersonRange,
  formatPlatformLabel,
  pickDishReviewSnippet,
} from '../lib/dishPrices';
import {buildDirectionsUrl} from '../lib/places';
import {formatDistance} from '../lib/ranking';
import {getBikeEstimateFromDistanceKm} from '../lib/routes';
import type {
  CafeRouteMap,
  DishPriceLog,
  FavouriteRecord,
  FoodPricePlatform,
  RankedCafe,
} from '../lib/types';
import {CafeImage} from './CafeImage';

interface DishRecommendationCardProps {
  ranked: RankedCafe;
  activeCraving: string;
  dietaryTags: string[];
  ownerCoverUrl?: string | null;
  priceLogs: DishPriceLog[];
  isBestValuePick: boolean;
  isSelected: boolean;
  isRouteActive?: boolean;
  routeMap?: CafeRouteMap;
  favourite?: FavouriteRecord;
  currentUserId?: string | null;
  isSignedIn: boolean;
  emailVerified: boolean;
  isOffline?: boolean;
  priority?: boolean;
  autoLoadPhoto?: boolean;
  onSelect: () => void;
  onShowRoute: () => void;
  onToggleSave: () => void;
  onShareSpot: () => void;
  onOpenDetails: () => void;
  onRequireAuth: () => void;
  onLogPrice: (input: {
    placeId: string;
    dishName: string;
    platform: FoodPricePlatform;
    priceInr: number;
    note: string;
  }) => Promise<void>;
  onDeletePriceLog: (placeId: string, logId: string) => Promise<void>;
}

export function DishRecommendationCard({
  ranked,
  activeCraving,
  dietaryTags,
  ownerCoverUrl,
  priceLogs,
  isBestValuePick,
  isSelected,
  isRouteActive = false,
  routeMap,
  favourite,
  currentUserId,
  isSignedIn,
  emailVerified,
  isOffline = false,
  priority = false,
  autoLoadPhoto = false,
  onSelect,
  onShowRoute,
  onToggleSave,
  onShareSpot,
  onOpenDetails,
  onRequireAuth,
  onLogPrice,
  onDeletePriceLog,
}: DishRecommendationCardProps) {
  const {cafe, distanceKm} = ranked;
  const isSaved = Boolean(favourite);
  const bikeSummary = getBikeEstimateFromDistanceKm(distanceKm, routeMap?.BICYCLING);
  const priceEstimate = formatEstimatedPerPersonRange(cafe);
  const snippetResult = pickDishReviewSnippet(cafe, activeCraving, dietaryTags);

  const [logFormOpen, setLogFormOpen] = useState(false);
  const [dishInput, setDishInput] = useState(activeCraving);
  const [platform, setPlatform] = useState<FoodPricePlatform>('swiggy');
  const [priceInput, setPriceInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [submittingLog, setSubmittingLog] = useState(false);
  const [logError, setLogError] = useState('');
  const [deletingLogId, setDeletingLogId] = useState<string | null>(null);

  useEffect(() => {
    setLogFormOpen(false);
    setDishInput(activeCraving);
  }, [cafe.id, activeCraving]);

  const openText =
    cafe.isOpenNow === true
      ? 'Open now'
      : cafe.isOpenNow === false
        ? 'Closed now'
        : 'Hours unknown';

  const lowestLogged = priceLogs.length > 0 ? priceLogs[0] : null;
  const swiggyUrl = buildSwiggySearchUrl(
    cafe.displayName,
    activeCraving,
    cafe.formattedAddress,
  );
  const zomatoUrl = buildZomatoSearchUrl(
    cafe.displayName,
    activeCraving,
    cafe.formattedAddress,
  );
  const magicpinUrl = buildMagicpinSearchUrl(
    cafe.displayName,
    activeCraving,
    cafe.formattedAddress,
  );
  const allDeliveryUrl = buildAllDeliverySearchUrl(
    cafe.displayName,
    activeCraving,
    cafe.formattedAddress,
  );

  const handleOpenLogForm = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isSignedIn || !emailVerified) {
      onRequireAuth();
      return;
    }
    setDishInput(activeCraving);
    setLogError('');
    setLogFormOpen((v) => !v);
  };

  const handleSubmitPriceLog = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const numeric = Number(priceInput);
    if (!dishInput.trim()) {
      setLogError('Enter the dish name.');
      return;
    }
    if (!Number.isFinite(numeric) || numeric < 10 || numeric > 50000) {
      setLogError('Enter a valid price between ₹10 and ₹50,000.');
      return;
    }

    setSubmittingLog(true);
    setLogError('');
    try {
      await onLogPrice({
        placeId: cafe.id,
        dishName: dishInput.trim(),
        platform,
        priceInr: Math.round(numeric),
        note: noteInput.trim(),
      });
      setPriceInput('');
      setNoteInput('');
      setLogFormOpen(false);
    } catch (err) {
      setLogError(err instanceof Error ? err.message : 'Could not save price log.');
    } finally {
      setSubmittingLog(false);
    }
  };

  return (
    <article
      onClick={onSelect}
      className={`group text-left rounded-2xl border bg-[#FFFCF8] dark:bg-[#2B1E17] journal-card-shadow overflow-hidden transition-all duration-200 cursor-pointer hover:-translate-y-0.5 hover:shadow-[0_8px_28px_rgba(51,33,24,0.09)] dark:hover:shadow-[0_10px_28px_rgba(0,0,0,0.45)] ${
        isSelected || isRouteActive
          ? 'border-[#A34A30] dark:border-[#C86D4D] ring-1 ring-[#A34A30]/60 dark:ring-[#C86D4D]/70'
          : isBestValuePick
            ? 'border-[#4F6F52]/70 dark:border-[#78A67C]/60'
            : 'border-[#DFD3C3] dark:border-[#4A372B] hover:border-[#A34A30]/60 dark:hover:border-[#C86D4D]/60'
      }`}
    >
      <div className="flex flex-col sm:flex-row">
        {/* Dish / Venue Real Photo with Warm Parchment Fallback */}
        <div className="w-full aspect-[4/3] sm:aspect-auto sm:w-40 md:w-44 shrink-0 relative sm:min-h-[210px]">
          <CafeImage
            placeId={cafe.id}
            primaryUrl={ownerCoverUrl}
            placesPhotoUrl={cafe.photoUrl}
            placesAttribution={cafe.photoAttribution}
            cafeName={cafe.displayName}
            primaryType={cafe.primaryType}
            address={cafe.formattedAddress}
            lat={cafe.location.lat}
            lng={cafe.location.lng}
            websiteUri={cafe.websiteURI}
            priority={priority}
            autoLoad={autoLoadPhoto}
            label="Owner dish photo"
            showLabel={Boolean(ownerCoverUrl)}
            alt={`${cafe.displayName} — ${activeCraving}`}
          />
          {isBestValuePick && (
            <span className="absolute top-2.5 left-2.5 z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#4F6F52] text-white text-[11px] font-semibold shadow-sm">
              <Award className="w-3 h-3 shrink-0" aria-hidden="true" />
              Best Value Pick
            </span>
          )}
        </div>

        {/* Details & Price Comparison */}
        <div className="flex-1 p-4 sm:p-5 flex flex-col justify-between min-w-0 space-y-3">
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2.5">
              <div className="min-w-0">
                <h3 className="font-display text-lg sm:text-[19px] font-semibold leading-snug text-[#3B2A20] dark:text-[#F3E9DA] break-words">
                  {cafe.displayName}
                </h3>
                <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-1 tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span className="inline-flex items-center gap-1 font-semibold text-[#3B2A20] dark:text-[#F3E9DA]">
                    <Star className="w-3.5 h-3.5 text-[#A34A30] fill-[#A34A30] dark:text-[#C86D4D] dark:fill-[#C86D4D]" aria-hidden="true" />
                    {cafe.rating !== null ? cafe.rating.toFixed(1) : 'New'}
                  </span>
                  {cafe.rating !== null && (
                    <span>({cafe.userRatingCount.toLocaleString()} reviews)</span>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{formatDistance(distanceKm)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[#A34A30] dark:text-[#E08A68] font-medium">
                    <Wallet className="w-3 h-3 shrink-0" aria-hidden="true" />
                    {priceEstimate.dineInLabel}
                  </span>
                </p>
              </div>

              <span
                className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0 ${
                  cafe.isOpenNow === true
                    ? 'bg-[#4F6F52] text-white'
                    : cafe.isOpenNow === false
                      ? 'bg-[#E9DFD1] text-[#3B2A20] dark:bg-[#3A2920] dark:text-[#C8B6A4]'
                      : 'bg-[#F4ECE1] text-[#6E5B4F] border border-[#E2D5C5] dark:bg-[#35251D] dark:text-[#C8B6A4] dark:border-[#4A372B]'
                }`}
              >
                {openText}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6E5B4F] dark:text-[#C8B6A4]">
              <span className="inline-flex items-start gap-1.5 min-w-0">
                <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#A34A30]/80 dark:text-[#C86D4D]" aria-hidden="true" />
                <span className="line-clamp-1">{cafe.formattedAddress}</span>
              </span>
              <span className="inline-flex items-center gap-1 text-[#3B2A20] dark:text-[#E8D8C6] font-medium tabular-nums shrink-0">
                <Bike className="w-3.5 h-3.5 text-[#A34A30] dark:text-[#E08A68]" aria-hidden="true" />
                {bikeSummary.label}
              </span>
            </div>

            {/* Highlighted Real Customer Review Snippet */}
            {snippetResult && (
              <div className="rounded-xl border border-[#E6D9CB] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] p-3 space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#7A5D4B] dark:text-[#C8B6A4]">
                  <span className="inline-flex items-center gap-1 text-[#A34A30] dark:text-[#E08A68]">
                    <MessageSquareQuote className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {snippetResult.matchesDishWord
                      ? `Review mentioning ${activeCraving}`
                      : 'Recent customer review'}
                  </span>
                  <span>
                    {snippetResult.review.authorName}
                    {snippetResult.review.relativeTime ? ` · ${snippetResult.review.relativeTime}` : ''}
                  </span>
                </div>
                <p className="text-xs text-[#3B2A20] dark:text-[#E5D7C6] italic leading-relaxed line-clamp-2">
                  &ldquo;{snippetResult.review.text}&rdquo;
                </p>
              </div>
            )}

            {/* Compare Online Prices (Swiggy & Zomato + Community Logs) */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="rounded-xl border border-[#DFCCB8] dark:border-[#4A372B] bg-[#F7EFE4]/75 dark:bg-[#241913] p-3 space-y-2.5 cursor-default"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#3B2A20] dark:text-[#F3E9DA] inline-flex items-center gap-1.5">
                  <Store className="w-3.5 h-3.5 text-[#A34A30] dark:text-[#E08A68]" aria-hidden="true" />
                  Compare Online Prices
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleOpenLogForm}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#D4B59E] dark:border-[#5C4537] bg-[#FCF8F2] dark:bg-[#2B1E17] text-[11px] font-medium text-[#A34A30] dark:text-[#E08A68] hover:border-[#A34A30] dark:hover:border-[#C86D4D] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                    Log Price
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-[#FCF8F2] dark:bg-[#1E1510] border border-[#E6D9CB] dark:border-[#3D2C22] px-2.5 py-2">
                  <p className="text-[11px] text-[#7A6555] dark:text-[#C8B6A4]">Estimated Dine-in</p>
                  <p className="font-semibold text-[#3B2A20] dark:text-[#F3E9DA] tabular-nums mt-0.5">
                    {priceEstimate.dineInLabel}
                  </p>
                </div>
                <div className="rounded-lg bg-[#FCF8F2] dark:bg-[#1E1510] border border-[#E6D9CB] dark:border-[#3D2C22] px-2.5 py-2">
                  <p className="text-[11px] text-[#7A6555] dark:text-[#C8B6A4]">
                    {lowestLogged
                      ? `Spotted lowest (${formatPlatformLabel(lowestLogged.platform)})`
                      : 'Estimated Delivery'}
                  </p>
                  <p className="font-semibold text-[#3B2A20] dark:text-[#F3E9DA] tabular-nums mt-0.5">
                    {lowestLogged
                      ? `₹${lowestLogged.priceInr.toLocaleString()} · ${lowestLogged.dishName}`
                      : priceEstimate.deliveryLabel}
                  </p>
                </div>
              </div>

              {priceLogs.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[11px] font-medium text-[#7A6555] dark:text-[#C8B6A4]">
                    Community spotted prices:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {priceLogs.slice(0, 4).map((log) => (
                      <span
                        key={log.logId}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FCF8F2] dark:bg-[#2B1E17] border border-[#DFD3C3] dark:border-[#4A372B] text-[11px] text-[#3B2A20] dark:text-[#F3E9DA]"
                        title={log.note || undefined}
                      >
                        <span className="font-semibold text-[#A34A30] dark:text-[#E08A68]">
                          {formatPlatformLabel(log.platform)}
                        </span>
                        <span className="tabular-nums font-medium">₹{log.priceInr}</span>
                        <span className="text-[#6E5B4F] dark:text-[#C8B6A4] truncate max-w-[120px]">
                          {log.dishName}
                        </span>
                        {log.note && (
                          <span className="text-[#8A7463] dark:text-[#9E8875] hidden sm:inline truncate max-w-[90px]">
                            · {log.note}
                          </span>
                        )}
                        {currentUserId && log.userId === currentUserId && (
                          <button
                            type="button"
                            disabled={deletingLogId === log.logId}
                            aria-label={`Delete price log for ${log.dishName}`}
                            onClick={async () => {
                              setDeletingLogId(log.logId);
                              try {
                                await onDeletePriceLog(cafe.id, log.logId);
                              } finally {
                                setDeletingLogId(null);
                              }
                            }}
                            className="text-[#8A7463] hover:text-[#A34A30] dark:hover:text-[#E08A68] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {logFormOpen && (
                <form
                  onSubmit={handleSubmitPriceLog}
                  className="rounded-xl border border-[#D4B59E] dark:border-[#5C4537] bg-[#FCF8F2] dark:bg-[#1E1510] p-3 space-y-2"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      maxLength={80}
                      value={dishInput}
                      onChange={(e) => setDishInput(e.target.value)}
                      placeholder="Dish name"
                      className="px-2.5 py-1.5 rounded-lg border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#2B1E17] text-xs text-[#3B2A20] dark:text-[#F3E9DA] focus:outline-none focus:border-[#A34A30]"
                    />
                    <select
                      aria-label="Platform"
                      value={platform}
                      onChange={(e) => setPlatform(e.target.value as FoodPricePlatform)}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#2B1E17] text-xs text-[#3B2A20] dark:text-[#F3E9DA] focus:outline-none focus:border-[#A34A30]"
                    >
                      <option value="swiggy">Swiggy</option>
                      <option value="zomato">Zomato</option>
                      <option value="dine_in">Dine-in</option>
                    </select>
                    <input
                      type="number"
                      min={10}
                      max={50000}
                      step={1}
                      value={priceInput}
                      onChange={(e) => setPriceInput(e.target.value)}
                      placeholder="Price (₹)"
                      className="px-2.5 py-1.5 rounded-lg border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#2B1E17] text-xs text-[#3B2A20] dark:text-[#F3E9DA] focus:outline-none focus:border-[#A34A30]"
                    />
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      maxLength={200}
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      placeholder="Optional note (e.g. w/ coupon, half portion)"
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#2B1E17] text-xs text-[#3B2A20] dark:text-[#F3E9DA] focus:outline-none focus:border-[#A34A30]"
                    />
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="submit"
                        disabled={submittingLog}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#A34A30] dark:bg-[#C86D4D] text-white dark:text-[#1E1510] text-xs font-medium hover:bg-[#8B3D26] disabled:opacity-60 cursor-pointer"
                      >
                        {submittingLog && <Loader2 className="w-3 h-3 animate-spin" />}
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setLogFormOpen(false)}
                        className="px-2.5 py-1.5 rounded-full text-xs text-[#6E5B4F] dark:text-[#C8B6A4] hover:text-[#3B2A20] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                  {logError && (
                    <p className="text-[11px] text-[#A34A30] dark:text-[#E08A68]">{logError}</p>
                  )}
                </form>
              )}

              {isOffline && (
                <p className="text-[11px] text-[#7A6555] dark:text-[#C8B6A4]">
                  You&apos;re offline — reconnect to check live prices on Swiggy, Zomato, or other delivery apps.
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <a
                  href={swiggyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-disabled={isOffline || undefined}
                  title={isOffline ? 'Connect to the internet to check Swiggy prices' : undefined}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isOffline) e.preventDefault();
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-full border border-[#D4B59E] dark:border-[#5C4537] bg-[#FCF8F2] dark:bg-[#2B1E17] text-xs font-medium text-[#3B2A20] dark:text-[#F3E9DA] transition-colors whitespace-nowrap ${
                    isOffline
                      ? 'opacity-50 cursor-not-allowed'
                      : 'hover:border-[#A34A30] hover:text-[#A34A30] dark:hover:border-[#C86D4D] dark:hover:text-[#E08A68]'
                  }`}
                >
                  Check Lowest Price on Swiggy
                  <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                </a>
                <a
                  href={zomatoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-disabled={isOffline || undefined}
                  title={isOffline ? 'Connect to the internet to check Zomato prices' : undefined}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isOffline) e.preventDefault();
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-full border border-[#D4B59E] dark:border-[#5C4537] bg-[#FCF8F2] dark:bg-[#2B1E17] text-xs font-medium text-[#3B2A20] dark:text-[#F3E9DA] transition-colors whitespace-nowrap ${
                    isOffline
                      ? 'opacity-50 cursor-not-allowed'
                      : 'hover:border-[#A34A30] hover:text-[#A34A30] dark:hover:border-[#C86D4D] dark:hover:text-[#E08A68]'
                  }`}
                >
                  Check Lowest Price on Zomato
                  <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                </a>
                <a
                  href={magicpinUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-disabled={isOffline || undefined}
                  title={isOffline ? 'Connect to the internet to check Magicpin prices' : undefined}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isOffline) e.preventDefault();
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-full border border-[#D4B59E] dark:border-[#5C4537] bg-[#FCF8F2] dark:bg-[#2B1E17] text-xs font-medium text-[#3B2A20] dark:text-[#F3E9DA] transition-colors whitespace-nowrap ${
                    isOffline
                      ? 'opacity-50 cursor-not-allowed'
                      : 'hover:border-[#A34A30] hover:text-[#A34A30] dark:hover:border-[#C86D4D] dark:hover:text-[#E08A68]'
                  }`}
                >
                  Magicpin
                  <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                </a>
                <a
                  href={allDeliveryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-disabled={isOffline || undefined}
                  title={isOffline ? 'Connect to the internet to check other delivery apps' : undefined}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isOffline) e.preventDefault();
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-full border border-[#D4B59E] dark:border-[#5C4537] bg-[#FCF8F2] dark:bg-[#2B1E17] text-xs font-medium text-[#3B2A20] dark:text-[#F3E9DA] transition-colors whitespace-nowrap ${
                    isOffline
                      ? 'opacity-50 cursor-not-allowed'
                      : 'hover:border-[#A34A30] hover:text-[#A34A30] dark:hover:border-[#C86D4D] dark:hover:text-[#E08A68]'
                  }`}
                >
                  Other delivery apps
                  <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>

          {/* Bottom Card Actions */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 pt-2.5 border-t border-[#E8DEC9] dark:border-[#3D2D23]">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onShowRoute();
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                isRouteActive
                  ? 'bg-[#3B2A20] text-[#FFFCF8] dark:bg-[#F3E9DA] dark:text-[#1E1510]'
                  : 'bg-[#A34A30] text-white hover:bg-[#8B3D26] dark:bg-[#C86D4D] dark:text-[#1E1510] dark:font-semibold dark:hover:bg-[#D57C5D]'
              }`}
            >
              <Route className="w-3.5 h-3.5" aria-hidden="true" />
              {isRouteActive ? 'Route shown' : 'Route'}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleSave();
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-full border transition-colors whitespace-nowrap cursor-pointer ${
                isSaved
                  ? 'bg-[#3B2A20] text-[#FFFCF8] border-[#3B2A20] dark:bg-[#F3E9DA] dark:text-[#1E1510] dark:border-[#F3E9DA]'
                  : 'bg-[#F4ECE1] text-[#3B2A20] border-[#E2D5C5] hover:border-[#3B2A20] dark:bg-[#35251D] dark:text-[#F3E9DA] dark:border-[#4A372B] dark:hover:border-[#C86D4D]'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" fill={isSaved ? 'currentColor' : 'none'} aria-hidden="true" />
              {isSaved ? 'Saved' : 'Save'}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onShareSpot();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] text-xs font-medium rounded-full border border-[#E2D5C5] bg-[#FAF5ED] text-[#3B2A20] hover:border-[#A34A30] hover:text-[#A34A30] dark:border-[#4A372B] dark:bg-[#221812] dark:text-[#F3E9DA] dark:hover:border-[#C86D4D] dark:hover:text-[#E08A68] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Share2 className="w-3 h-3" aria-hidden="true" />
              Share spot
            </button>

            <a
              href={buildDirectionsUrl(cafe)}
              target="_blank"
              rel="noopener noreferrer"
              aria-disabled={isOffline || undefined}
              title={isOffline ? 'Needs an internet connection to open OpenStreetMap' : undefined}
              onClick={(e) => {
                e.stopPropagation();
                if (isOffline) e.preventDefault();
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] text-xs font-medium rounded-full text-[#3B2A20] dark:text-[#F3E9DA] transition-colors whitespace-nowrap ${
                isOffline
                  ? 'opacity-50 cursor-not-allowed'
                  : 'hover:bg-[#F2E9DB] dark:hover:bg-[#38271E]'
              }`}
            >
              Maps
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenDetails();
              }}
              className="px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-full text-[#6E5B4F] hover:text-[#3B2A20] hover:bg-[#F2E9DB] dark:text-[#C8B6A4] dark:hover:text-[#F3E9DA] dark:hover:bg-[#38271E] transition-colors whitespace-nowrap cursor-pointer ml-auto"
            >
              Details
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
