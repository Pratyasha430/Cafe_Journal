import {useState} from 'react';
import {
  ArrowRight,
  Bike,
  CakeSlice,
  Car,
  Check,
  Coffee,
  Footprints,
  Moon,
  PawPrint,
  RotateCcw,
  Sparkles,
  Star,
  Trees,
  Utensils,
  VolumeX,
  Wallet,
  Wifi,
} from 'lucide-react';
import {DEFAULT_PREFERENCES} from '../lib/storage';
import {
  VIBE_TAGS,
  type RadiusKm,
  type RouteTravelMode,
  type UserPreferences,
  type VibeTag,
} from '../lib/types';

interface PreferencesViewProps {
  preferences: UserPreferences;
  onSave: (next: UserPreferences) => void;
  onBackToExplore: () => void;
}

const BUDGET_CARDS: {
  level: 1 | 2 | 3 | 4;
  label: string;
  range: string;
  Icon: typeof Coffee;
}[] = [
  {level: 1, label: 'Budget', range: '₹200–₹400', Icon: Coffee},
  {level: 2, label: 'Moderate', range: '₹400–₹800', Icon: Utensils},
  {level: 3, label: 'Treat', range: '₹800–₹1,400', Icon: CakeSlice},
  {level: 4, label: 'Splurge', range: '₹1,400+', Icon: Sparkles},
];

const DISTANCE_CARDS: {
  km: RadiusKm;
  label: string;
  context: string;
  Icon: typeof Footprints;
}[] = [
  {km: 1, label: '1 km', context: 'Short stroll · ~13 min walk', Icon: Footprints},
  {km: 3, label: '3 km', context: 'Quick bike ride · ~12 min', Icon: Bike},
  {km: 5, label: '5 km', context: 'Easy drive · ~15 min', Icon: Car},
];

const TRAVEL_MODE_CARDS: {
  mode: RouteTravelMode;
  label: string;
  Icon: typeof Footprints;
}[] = [
  {mode: 'WALKING', label: 'Walk', Icon: Footprints},
  {mode: 'BICYCLING', label: 'Bike', Icon: Bike},
  {mode: 'DRIVING', label: 'Car', Icon: Car},
];

function VibeIcon({id}: {id: VibeTag}) {
  switch (id) {
    case 'quiet':
      return <VolumeX className="w-4 h-4" aria-hidden="true" />;
    case 'work friendly':
      return <Wifi className="w-4 h-4" aria-hidden="true" />;
    case 'outdoor seating':
      return <Trees className="w-4 h-4" aria-hidden="true" />;
    case 'pet friendly':
      return <PawPrint className="w-4 h-4" aria-hidden="true" />;
    case 'budget friendly':
      return <Wallet className="w-4 h-4" aria-hidden="true" />;
    case 'late night':
      return <Moon className="w-4 h-4" aria-hidden="true" />;
    case 'dessert':
    default:
      return <CakeSlice className="w-4 h-4" aria-hidden="true" />;
  }
}

export function PreferencesView({
  preferences,
  onSave,
  onBackToExplore,
}: PreferencesViewProps) {
  const [draft, setDraft] = useState<UserPreferences>({
    ...DEFAULT_PREFERENCES,
    ...preferences,
  });
  const [resetNotice, setResetNotice] = useState(false);

  const toggleVibe = (tag: VibeTag) => {
    setResetNotice(false);
    setDraft((prev) => ({
      ...prev,
      tags: prev.tags.includes(tag)
        ? prev.tags.filter((item) => item !== tag)
        : [...prev.tags, tag],
    }));
  };

  const handleReset = () => {
    setDraft({...DEFAULT_PREFERENCES});
    setResetNotice(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(draft);
    onBackToExplore();
  };

  const activeMode: RouteTravelMode = draft.defaultTravelMode ?? 'WALKING';

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border-[1.5px] border-[#DFCCB8] bg-[#FCF8F2] dark:border-[#4A372B] dark:bg-[#2B1E17] p-6 sm:p-8 shadow-[0_10px_28px_rgba(62,39,27,0.09)] dark:shadow-[0_12px_30px_rgba(0,0,0,0.42)]"
      >
        {/* Warm serif card header */}
        <header className="pb-6 border-b border-[#EAE0D5] dark:border-[#3D2D23]">
          <h1 className="font-display text-3xl sm:text-[34px] font-semibold tracking-tight text-[#332118] dark:text-[#F2E9DB] leading-tight">
            Tailor your cafe hunt
          </h1>
          <p className="text-sm text-[#6E5B4F] dark:text-[#C8B6A4] mt-1.5 max-w-prose">
            We&apos;ll use these preferences to score and rank every spot on your map.
          </p>
        </header>

        {/* Maximum budget */}
        <section aria-labelledby="pref-budget-heading" className="py-6 border-b border-[#EAE0D5] dark:border-[#3D2D23]">
          <div>
            <h2 id="pref-budget-heading" className="text-sm font-semibold text-[#332118] dark:text-[#F2E9DB]">
              Maximum budget
            </h2>
            <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-0.5">
              Estimated spend for two people.
            </p>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
            {BUDGET_CARDS.map((card) => {
              const active = draft.budget === card.level;
              const CardIcon = card.Icon;
              return (
                <button
                  key={card.level}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setResetNotice(false);
                    setDraft((prev) => ({...prev, budget: card.level}));
                  }}
                  className={`relative text-left p-4 rounded-2xl border flex flex-col justify-between gap-3 transition-all duration-150 hover:-translate-y-0.5 cursor-pointer ${
                    active
                      ? 'bg-[#332118] text-white border-[#332118] dark:bg-[#1A110C] dark:border-[#C86D4D] shadow-[0_8px_20px_rgba(51,33,24,0.24)]'
                      : 'bg-gradient-to-b from-[#FCF8F2] to-[#F2E9DB] dark:from-[#34241C] dark:to-[#241913] text-[#332118] dark:text-[#F2E9DB] border-[#DFCCB8] dark:border-[#4A372B] shadow-[0_2px_8px_rgba(62,39,27,0.06)] hover:border-[#A85538]/70 dark:hover:border-[#C86D4D]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        active
                          ? 'bg-white/15 text-[#FAF5ED]'
                          : 'bg-[#EBDCCA] text-[#A85538] dark:bg-[#3F2C22] dark:text-[#E08A68]'
                      }`}
                    >
                      <CardIcon className="w-4 h-4" aria-hidden="true" />
                    </span>
                    {active && (
                      <span
                        aria-hidden="true"
                        className="w-5 h-5 rounded-full bg-[#A85538] dark:bg-[#C86D4D] text-white dark:text-[#1E1510] flex items-center justify-center shadow-xs"
                      >
                        <Check className="w-3 h-3 stroke-[2.5]" />
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="block text-sm font-semibold leading-tight">
                      {card.label}
                    </span>
                    <span
                      className={`block text-xs mt-1 leading-snug tabular-nums ${
                        active ? 'text-[#E8D8C6]' : 'text-[#6E5B4F] dark:text-[#C8B6A4]'
                      }`}
                    >
                      {card.range}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Maximum distance */}
        <section aria-labelledby="pref-distance-heading" className="py-6 border-b border-[#EAE0D5] dark:border-[#3D2D23]">
          <div>
            <h2 id="pref-distance-heading" className="text-sm font-semibold text-[#332118] dark:text-[#F2E9DB]">
              Maximum distance
            </h2>
            <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-0.5">
              Search radius used when exploring cafes around you.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
            {DISTANCE_CARDS.map((card) => {
              const active = draft.maxKm === card.km;
              const DistIcon = card.Icon;
              return (
                <button
                  key={card.km}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setResetNotice(false);
                    setDraft((prev) => ({...prev, maxKm: card.km}));
                  }}
                  className={`text-left p-4 rounded-2xl border transition-all duration-150 hover:-translate-y-0.5 cursor-pointer flex items-start gap-3 ${
                    active
                      ? 'bg-gradient-to-br from-[#B86748] to-[#9E5035] dark:from-[#C86D4D] dark:to-[#A65337] text-white border-[#9E5035] dark:border-[#E08A68] shadow-[0_8px_20px_rgba(158,80,53,0.28)]'
                      : 'bg-gradient-to-b from-[#FCF8F2] to-[#F2E9DB] dark:from-[#34241C] dark:to-[#241913] text-[#332118] dark:text-[#F2E9DB] border-[#DFCCB8] dark:border-[#4A372B] shadow-[0_2px_8px_rgba(62,39,27,0.06)] hover:border-[#A85538]/70 dark:hover:border-[#C86D4D]'
                  }`}
                >
                  <span
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                      active
                        ? 'bg-white/18 text-white'
                        : 'bg-[#EBDCCA] text-[#A85538] dark:bg-[#3F2C22] dark:text-[#E08A68]'
                    }`}
                  >
                    <DistIcon className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-base font-bold leading-tight tabular-nums">
                      {card.label}
                    </span>
                    <span
                      className={`block text-[11px] mt-1 leading-snug ${
                        active ? 'text-[#FFF2E6]/92' : 'text-[#6E5B4F] dark:text-[#C8B6A4]'
                      }`}
                    >
                      {card.context}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Minimum rating + Default travel mode */}
        <section className="py-6 border-b border-[#EAE0D5] dark:border-[#3D2D23] grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8">
          {/* Minimum rating slider */}
          <div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="pref-min-rating" className="text-sm font-semibold text-[#332118] dark:text-[#F2E9DB]">
                Minimum rating
              </label>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F5E7DA] border border-[#E2CCB6] text-xs font-semibold text-[#A85538] dark:bg-[#38271E] dark:border-[#4A372B] dark:text-[#E08A68] tabular-nums">
                <Star className="w-3 h-3 fill-[#A85538] text-[#A85538] dark:fill-[#E08A68] dark:text-[#E08A68]" aria-hidden="true" />
                {draft.minRating.toFixed(1)}+
              </span>
            </div>
            <input
              id="pref-min-rating"
              type="range"
              min="3.0"
              max="4.8"
              step="0.1"
              value={draft.minRating}
              onChange={(e) => {
                setResetNotice(false);
                setDraft((prev) => ({...prev, minRating: Number(e.target.value)}));
              }}
              className="w-full mt-4 accent-[#A85538] dark:accent-[#C86D4D] cursor-pointer"
            />
            <div className="flex justify-between text-[11px] text-[#6E5B4F] dark:text-[#C8B6A4] tabular-nums mt-1.5">
              <span>3.0</span>
              <span>4.0</span>
              <span>4.8</span>
            </div>
          </div>

          {/* Default travel mode 3-pill selector */}
          <div aria-labelledby="pref-travel-heading">
            <h2 id="pref-travel-heading" className="text-sm font-semibold text-[#332118] dark:text-[#F2E9DB]">
              Default travel mode
            </h2>
            <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-0.5">
              How you usually get to cafes.
            </p>
            <div className="grid grid-cols-3 gap-2 mt-3.5">
              {TRAVEL_MODE_CARDS.map((item) => {
                const active = activeMode === item.mode;
                const ModeIcon = item.Icon;
                return (
                  <button
                    key={item.mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setResetNotice(false);
                      setDraft((prev) => ({...prev, defaultTravelMode: item.mode}));
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-3 min-h-[42px] rounded-full border text-xs font-semibold transition-all duration-150 cursor-pointer ${
                      active
                        ? 'bg-[#332118] text-white border-[#332118] dark:bg-[#F2E9DB] dark:text-[#1E1510] dark:border-[#F2E9DB] shadow-[0_4px_12px_rgba(51,33,24,0.22)]'
                        : 'bg-[#F2E9DB] text-[#332118] border-[#DFCCB8] hover:border-[#A85538]/70 dark:bg-[#221812] dark:text-[#F2E9DB] dark:border-[#4A372B] dark:hover:border-[#C86D4D]'
                    }`}
                  >
                    <ModeIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Preferred vibe cards */}
        <section aria-labelledby="pref-vibe-heading" className="py-6 border-b border-[#EAE0D5] dark:border-[#3D2D23]">
          <div>
            <h2 id="pref-vibe-heading" className="text-sm font-semibold text-[#332118] dark:text-[#F2E9DB]">
              Preferred vibe
            </h2>
            <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-0.5">
              Pick the atmosphere traits that matter most—missing details stay neutral in scoring.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 gap-3 mt-4">
            {VIBE_TAGS.map((vibe) => {
              const active = draft.tags.includes(vibe.id);
              return (
                <button
                  key={vibe.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleVibe(vibe.id)}
                  className={`relative text-left p-4 min-h-[68px] rounded-2xl border transition-all duration-150 hover:-translate-y-0.5 cursor-pointer flex items-start gap-3 ${
                    active
                      ? 'bg-[#FBF0E6] border-[#A85538] dark:bg-[#38271E] dark:border-[#C86D4D] shadow-[0_4px_14px_rgba(168,85,56,0.12)]'
                      : 'bg-[#F7F1E7] border-[#E2D4C4] hover:border-[#B88B6E] dark:bg-[#221812] dark:border-[#4A372B] dark:hover:border-[#C86D4D]/70 shadow-[0_1px_4px_rgba(62,39,27,0.04)]'
                  }`}
                >
                  {/* Checkmark badge in top-right when selected */}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute top-3 right-3 w-5 h-5 rounded-full bg-[#A85538] dark:bg-[#C86D4D] text-white dark:text-[#1E1510] flex items-center justify-center shadow-xs"
                    >
                      <Check className="w-3 h-3 stroke-[2.5]" />
                    </span>
                  )}

                  <span
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                      active
                        ? 'bg-[#A85538] text-white dark:bg-[#C86D4D] dark:text-[#1E1510]'
                        : 'bg-[#EBDCCA] text-[#8C5B3E] dark:bg-[#35251D] dark:text-[#E08A68]'
                    }`}
                  >
                    <VibeIcon id={vibe.id} />
                  </span>
                  <div className="min-w-0 pr-5">
                    <span className="block text-sm font-semibold text-[#332118] dark:text-[#F2E9DB] leading-snug">
                      {vibe.label}
                    </span>
                    <p className="text-[11px] text-[#6E5B4F] dark:text-[#C8B6A4] mt-0.5 leading-snug">
                      {vibe.hint}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Bottom Action Bar */}
        <div className="pt-6 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6E5B4F] hover:text-[#332118] dark:text-[#C8B6A4] dark:hover:text-[#F2E9DB] py-2 px-1 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset to defaults
            </button>
            {resetNotice && (
              <span className="text-[11px] text-[#4F6F52] dark:text-[#8FC093] font-medium">
                Defaults restored — save to apply.
              </span>
            )}
          </div>

          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 px-6 py-2.5 min-h-[44px] rounded-full bg-gradient-to-br from-[#B86748] to-[#9E5035] dark:from-[#C86D4D] dark:to-[#B55939] text-white text-sm font-medium hover:brightness-105 hover:-translate-y-0.5 transition-all cursor-pointer shadow-[0_4px_14px_rgba(168,85,56,0.3)] whitespace-nowrap"
          >
            Save &amp; Explore Cafes
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </form>
    </div>
  );
}
