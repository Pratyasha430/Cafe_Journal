import {useState} from 'react';
import {
  Check,
  Loader2,
  Plus,
  Search,
  Sparkles,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {CRAVING_PRESET_ITEMS, DIETARY_TAG_OPTIONS} from '../lib/cravingPreferences';

interface CravingFinderBarProps {
  savedCravings: string[];
  dietaryTags: string[];
  activeCraving: string;
  searching: boolean;
  isCravingMode: boolean;
  isSignedIn: boolean;
  savingPrefs: boolean;
  isOffline?: boolean;
  onSelectCraving: (craving: string) => void;
  onToggleDietaryTag: (tag: string) => void;
  onRemoveSavedCraving: (craving: string) => void;
  onClearCravingSearch: () => void;
}

export function CravingFinderBar({
  savedCravings,
  dietaryTags,
  activeCraving,
  searching,
  isCravingMode,
  isSignedIn,
  savingPrefs,
  isOffline = false,
  onSelectCraving,
  onToggleDietaryTag,
  onRemoveSavedCraving,
  onClearCravingSearch,
}: CravingFinderBarProps) {
  const [inputValue, setInputValue] = useState('');

  // Merge user-saved custom cravings cleanly with built-in popular presets
  const presetLower = new Set(CRAVING_PRESET_ITEMS.map((item) => item.toLowerCase()));
  const customSaved = savedCravings.filter((item) => !presetLower.has(item.toLowerCase()));
  const allCravingChips = [...customSaved, ...CRAVING_PRESET_ITEMS];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isOffline) return;
    const cleaned = inputValue.trim().slice(0, 50);
    if (!cleaned) return;
    onSelectCraving(cleaned);
    setInputValue('');
  };

  return (
    <section
      aria-label="Craving and Dish Finder"
      className="rounded-2xl border-[1.5px] border-[#DFCCB8] dark:border-[#4A372B] bg-[#FAF5ED]/95 dark:bg-[#261B15]/95 px-5 py-4 sm:px-7 sm:py-5 shadow-[0_6px_22px_rgba(62,39,27,0.06)] dark:shadow-[0_6px_22px_rgba(0,0,0,0.32)] space-y-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-full bg-[#F2E9DB] dark:bg-[#38271E] border border-[#DFCCB8] dark:border-[#5C4537] flex items-center justify-center text-[#A34A30] dark:text-[#E08A68] shrink-0">
            <UtensilsCrossed className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-lg sm:text-xl font-semibold text-[#3B2A20] dark:text-[#F3E9DA] leading-tight">
              What are you craving today?
            </h2>
            <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-0.5">
              {isOffline
                ? 'Offline — your saved cravings stay ready, and live dish searches will resume once connected.'
                : 'Pick a dish or dietary vibe to see nearby spots with reviews & Swiggy / Zomato price checks.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {savingPrefs ? (
            <span className="text-[11px] text-[#7A6555] dark:text-[#C8B6A4] inline-flex items-center gap-1">
              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
              Saving…
            </span>
          ) : isSignedIn && (savedCravings.length > 0 || dietaryTags.length > 0) ? (
            <span className="text-[11px] text-[#4F6F52] dark:text-[#8FC093] font-medium inline-flex items-center gap-1">
              <Check className="w-3 h-3" aria-hidden="true" />
              {isOffline ? 'Saved locally' : 'Saved to profile'}
            </span>
          ) : null}

          {isCravingMode && (
            <button
              type="button"
              onClick={onClearCravingSearch}
              className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[34px] rounded-full border border-[#D4B59E] dark:border-[#5C4537] bg-[#FCF8F2] dark:bg-[#2B1E17] text-xs font-medium text-[#3B2A20] dark:text-[#F3E9DA] hover:border-[#A34A30] dark:hover:border-[#C86D4D] transition-colors whitespace-nowrap cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              All cafes
            </button>
          )}
        </div>
      </div>

      {/* Custom Dish Search Input */}
      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
        <label htmlFor="craving-dish-input" className="sr-only">
          Type a dish or food preference
        </label>
        <div className="relative flex-1">
          <input
            id="craving-dish-input"
            type="text"
            maxLength={50}
            value={inputValue}
            disabled={isOffline}
            title={isOffline ? 'Connect to the internet to search for a dish' : undefined}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder={
              isOffline
                ? 'Reconnect to search live dishes nearby'
                : 'Search a craving (e.g. Hazelnut Cold Brew, Biscoff Cheesecake, Wood-fired Pizza)'
            }
            className="w-full min-h-[42px] pl-4 pr-10 py-2 rounded-full border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#1E1510] text-sm text-[#3B2A20] dark:text-[#F3E9DA] placeholder:text-[#8A7463]/80 dark:placeholder:text-[#9E8875] focus:outline-none focus:border-[#A34A30] dark:focus:border-[#C86D4D] focus:ring-2 focus:ring-[#A34A30]/20 disabled:opacity-60 disabled:cursor-not-allowed"
          />
          <Sparkles
            className="w-4 h-4 text-[#A34A30]/60 dark:text-[#C86D4D]/70 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
        </div>
        <button
          type="submit"
          disabled={isOffline || searching || !inputValue.trim()}
          title={isOffline ? 'Dish search needs an internet connection' : undefined}
          className="inline-flex items-center justify-center gap-1.5 px-5 py-2 min-h-[42px] rounded-full bg-[#A34A30] dark:bg-[#C86D4D] text-white dark:text-[#1E1510] text-sm font-medium hover:bg-[#8B3D26] dark:hover:bg-[#D57C5D] disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
        >
          {searching ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : (
            <Search className="w-4 h-4" aria-hidden="true" />
          )}
          Find dishes
        </button>
      </form>

      {/* Preset & Saved Craving Chips */}
      <div className="space-y-2">
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Food cravings"
        >
          <span className="text-[11px] font-medium text-[#7A6555] dark:text-[#C8B6A4] mr-1">
            Cravings:
          </span>
          {allCravingChips.map((chip) => {
            const isActive =
              isCravingMode && activeCraving.toLowerCase() === chip.toLowerCase();
            const isSavedChip = savedCravings.some(
              (item) => item.toLowerCase() === chip.toLowerCase(),
            );
            const isCustom = !presetLower.has(chip.toLowerCase());

            return (
              <span
                key={chip}
                className={`inline-flex items-center rounded-full border text-xs font-medium transition-all ${
                  isActive
                    ? 'bg-[#A34A30] dark:bg-[#C86D4D] text-white dark:text-[#1E1510] border-[#A34A30] dark:border-[#C86D4D] shadow-xs'
                    : isSavedChip
                      ? 'bg-[#F2E5D4] dark:bg-[#38271E] text-[#3B2A20] dark:text-[#F3E9DA] border-[#CFAF93] dark:border-[#6E4D3B]'
                      : 'bg-[#FCF8F2] dark:bg-[#221812] text-[#3B2A20] dark:text-[#F3E9DA] border-[#DFD3C3] dark:border-[#4A372B] hover:border-[#A34A30] dark:hover:border-[#C86D4D]'
                }`}
              >
                <button
                  type="button"
                  aria-pressed={isActive}
                  disabled={isOffline}
                  title={isOffline ? 'Reconnect to search live spots for this craving' : undefined}
                  onClick={() => onSelectCraving(chip)}
                  className="inline-flex items-center gap-1 px-3 py-1 min-h-[32px] whitespace-nowrap cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isSavedChip && !isActive && (
                    <Plus className="w-2.5 h-2.5 text-[#A34A30] dark:text-[#E08A68] rotate-45 hidden" aria-hidden="true" />
                  )}
                  <span>{chip}</span>
                </button>
                {isCustom && (
                  <button
                    type="button"
                    aria-label={`Remove saved craving ${chip}`}
                    onClick={() => onRemoveSavedCraving(chip)}
                    className={`pr-2 pl-0.5 py-1 flex items-center justify-center opacity-75 hover:opacity-100 cursor-pointer ${
                      isActive
                        ? 'text-white dark:text-[#1E1510]'
                        : 'text-[#6E5B4F] dark:text-[#C8B6A4]'
                    }`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </span>
            );
          })}
        </div>

        {/* Dietary Preference Toggles */}
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Dietary preferences"
        >
          <span className="text-[11px] font-medium text-[#7A6555] dark:text-[#C8B6A4] mr-1">
            Dietary:
          </span>
          {DIETARY_TAG_OPTIONS.map((tag) => {
            const active = dietaryTags.some(
              (item) => item.toLowerCase() === tag.toLowerCase(),
            );
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={active}
                onClick={() => onToggleDietaryTag(tag)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 min-h-[30px] rounded-full border text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#4F6F52] text-white border-[#4F6F52] shadow-xs'
                    : 'bg-[#FCF8F2] dark:bg-[#221812] text-[#6E5B4F] dark:text-[#C8B6A4] border-[#E4D8CA] dark:border-[#4A372B] hover:border-[#4F6F52] hover:text-[#3B2A20] dark:hover:text-[#F3E9DA]'
                }`}
              >
                {active && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                {tag}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
