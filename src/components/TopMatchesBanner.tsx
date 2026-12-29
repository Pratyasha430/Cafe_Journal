import {ArrowUpRight} from 'lucide-react';
import {buildDirectionsUrl} from '../lib/places';
import {formatDistance} from '../lib/ranking';
import type {RankedCafe} from '../lib/types';

interface TopMatchesBannerProps {
  matches: RankedCafe[];
  loadingExtras: boolean;
  onSelect: (cafeId: string) => void;
  onShowRoute: (cafeId: string) => void;
  onOpenDetails: (cafeId: string) => void;
  onClose: () => void;
}

export function TopMatchesBanner({
  matches,
  loadingExtras,
  onSelect,
  onShowRoute,
  onOpenDetails,
  onClose,
}: TopMatchesBannerProps) {
  if (matches.length === 0) return null;

  return (
    <section
      aria-label="Top 3 matches"
      className="rounded-2xl border border-[#DFD3C3] bg-[#FFFCF8] dark:border-[#4A372B] dark:bg-[#2B1E17] p-5 journal-card-shadow"
    >
      <div className="flex items-start justify-between gap-4 pb-3.5 border-b border-[#E8DEC9] dark:border-[#3D2D23]">
        <div>
          <h2 className="font-display text-xl font-semibold text-[#332118] dark:text-[#F2E9DB]">
            Top 3 matches for your taste
          </h2>
          <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-0.5">
            {loadingExtras
              ? 'Checking outdoor seating, pet access, and dessert details live...'
              : 'Ranked by rating, distance, your preferences, and popularity.'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-xs font-medium text-[#6E5B4F] hover:text-[#332118] hover:bg-[#F2E9DB] dark:text-[#C8B6A4] dark:hover:text-[#F2E9DB] dark:hover:bg-[#38271E] px-3 py-1 rounded-full transition-colors cursor-pointer shrink-0"
        >
          Hide
        </button>
      </div>

      <ol className="divide-y divide-[#E8DEC9] dark:divide-[#3D2D23]">
        {matches.map((item, idx) => (
          <li
            key={item.cafe.id}
            className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <span className="text-xs font-semibold italic text-[#A85538] dark:text-[#E08A68] tabular-nums">
                  0{idx + 1}.
                </span>
                <button
                  type="button"
                  onClick={() => onSelect(item.cafe.id)}
                  className="font-display text-base font-semibold text-[#332118] hover:text-[#A85538] dark:text-[#F2E9DB] dark:hover:text-[#E08A68] text-left cursor-pointer transition-colors"
                >
                  {item.cafe.displayName}
                </button>
                <span className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] tabular-nums">
                  {Math.round(item.breakdown.score * 100)} / 100 match
                </span>
              </div>
              <p className="text-xs text-[#332118] dark:text-[#F2E9DB] mt-1">{item.reason}</p>
              <p className="text-[11px] text-[#6E5B4F] dark:text-[#C8B6A4] mt-0.5 tabular-nums">
                {formatDistance(item.distanceKm)}
                {item.cafe.isOpenNow === true
                  ? ' · Open now'
                  : item.cafe.isOpenNow === false
                    ? ' · Closed now'
                    : ' · Hours unknown'}
                {item.breakdown.unknownCriteria.length > 0
                  ? ` · Unknown: ${item.breakdown.unknownCriteria.join(', ')}`
                  : ''}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onShowRoute(item.cafe.id)}
                className="px-3.5 py-1.5 min-h-[36px] text-xs font-medium rounded-full bg-[#A85538] text-white hover:bg-[#8F442B] dark:bg-[#C86D4D] dark:text-[#1E1510] dark:font-semibold dark:hover:bg-[#D57C5D] transition-colors whitespace-nowrap cursor-pointer"
              >
                Route
              </button>
              <button
                type="button"
                onClick={() => onOpenDetails(item.cafe.id)}
                className="px-3.5 py-1.5 min-h-[36px] text-xs font-medium rounded-full border border-[#E2D5C5] bg-[#F4ECE1] text-[#332118] hover:border-[#332118] dark:border-[#4A372B] dark:bg-[#35251D] dark:text-[#F2E9DB] dark:hover:border-[#C86D4D] transition-colors whitespace-nowrap cursor-pointer"
              >
                Details
              </button>
              <a
                href={buildDirectionsUrl(item.cafe)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] text-xs font-medium rounded-full text-[#332118] hover:bg-[#F2E9DB] dark:text-[#F2E9DB] dark:hover:bg-[#38271E] transition-colors whitespace-nowrap"
              >
                Maps
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
