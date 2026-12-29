import {useEffect, useState} from 'react';
import {Check, ChevronLeft, Coffee, Sparkles, Users, X} from 'lucide-react';
import {
  TASTE_COMPANY_OPTIONS,
  TASTE_ORDER_OPTIONS,
  TASTE_VIBE_OPTIONS,
} from '../lib/tasteProfile';
import {todayIsoDate} from '../lib/storage';
import type {
  TasteCompany,
  TasteOrder,
  TasteProfile,
  TasteVibe,
} from '../lib/types';

interface TasteProfileQuizModalProps {
  open: boolean;
  initialProfile: TasteProfile | null;
  onClose: () => void;
  onSave: (profile: TasteProfile) => void;
  onClear?: () => void;
}

export function TasteProfileQuizModal({
  open,
  initialProfile,
  onClose,
  onSave,
  onClear,
}: TasteProfileQuizModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [order, setOrder] = useState<TasteOrder>(initialProfile?.order ?? 'iced_coffee');
  const [vibe, setVibe] = useState<TasteVibe>(initialProfile?.vibe ?? 'cozy_warm');
  const [company, setCompany] = useState<TasteCompany>(initialProfile?.company ?? 'solo');

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setOrder(initialProfile?.order ?? 'iced_coffee');
    setVibe(initialProfile?.vibe ?? 'cozy_warm');
    setCompany(initialProfile?.company ?? 'solo');
  }, [open, initialProfile]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleFinish = () => {
    onSave({
      order,
      vibe,
      company,
      updatedAt: todayIsoDate(),
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#332118]/40 dark:bg-black/65 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="taste-quiz-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border-[1.5px] border-[#DFCCB8] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#2B1E17] text-[#332118] dark:text-[#F2E9DB] shadow-[0_20px_50px_rgba(30,21,16,0.28)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#EAE0D5] dark:border-[#3D2D23] flex items-center justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#A85538] dark:text-[#E08E6D]">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              Step {step} of 3
            </p>
            <h2
              id="taste-quiz-title"
              className="font-display text-xl font-semibold text-[#332118] dark:text-[#F2E9DB] mt-0.5"
            >
              Find Your Cafe Vibe
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close taste profile quiz"
            className="w-9 h-9 rounded-full border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] text-[#6E5B4F] dark:text-[#C8B6A4] hover:text-[#332118] dark:hover:text-[#F2E9DB] flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step progress bars */}
        <div className="grid grid-cols-3 gap-1.5 px-6 pt-4">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className={`h-1.5 rounded-full transition-colors ${
                idx <= step
                  ? 'bg-[#A85538] dark:bg-[#C86D4D]'
                  : 'bg-[#E9DFD1] dark:bg-[#3A2920]'
              }`}
            />
          ))}
        </div>

        {/* Body */}
        <div className="p-6 space-y-4">
          {step === 1 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#332118] dark:text-[#F2E9DB]">
                <Coffee className="w-4 h-4 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
                <span>What&apos;s your go-to order?</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {TASTE_ORDER_OPTIONS.map((opt) => {
                  const active = order === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setOrder(opt.id)}
                      className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer ${
                        active
                          ? 'bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] dark:text-[#1E1510] border-[#332118] dark:border-[#C86D4D] shadow-xs'
                          : 'bg-[#FAF5ED] dark:bg-[#221812] text-[#332118] dark:text-[#F2E9DB] border-[#DFCCB8] dark:border-[#4A372B] hover:border-[#A85538] dark:hover:border-[#C86D4D]'
                      }`}
                    >
                      <p className="text-sm font-semibold">{opt.label}</p>
                      <p
                        className={`text-xs mt-1 ${
                          active
                            ? 'text-[#FAF5ED]/85 dark:text-[#1E1510]/85'
                            : 'text-[#6E5B4F] dark:text-[#C8B6A4]'
                        }`}
                      >
                        {opt.hint}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#332118] dark:text-[#F2E9DB]">
                <Sparkles className="w-4 h-4 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
                <span>Pick your ideal cafe vibe</span>
              </div>
              <div className="space-y-2.5">
                {TASTE_VIBE_OPTIONS.map((opt) => {
                  const active = vibe === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setVibe(opt.id)}
                      className={`w-full text-left rounded-xl border p-3.5 transition-all cursor-pointer ${
                        active
                          ? 'bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] dark:text-[#1E1510] border-[#332118] dark:border-[#C86D4D] shadow-xs'
                          : 'bg-[#FAF5ED] dark:bg-[#221812] text-[#332118] dark:text-[#F2E9DB] border-[#DFCCB8] dark:border-[#4A372B] hover:border-[#A85538] dark:hover:border-[#C86D4D]'
                      }`}
                    >
                      <p className="text-sm font-semibold">{opt.label}</p>
                      <p
                        className={`text-xs mt-1 ${
                          active
                            ? 'text-[#FAF5ED]/85 dark:text-[#1E1510]/85'
                            : 'text-[#6E5B4F] dark:text-[#C8B6A4]'
                        }`}
                      >
                        {opt.hint}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#332118] dark:text-[#F2E9DB]">
                <Users className="w-4 h-4 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
                <span>Who are you usually visiting with?</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {TASTE_COMPANY_OPTIONS.map((opt) => {
                  const active = company === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setCompany(opt.id)}
                      className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer ${
                        active
                          ? 'bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] dark:text-[#1E1510] border-[#332118] dark:border-[#C86D4D] shadow-xs'
                          : 'bg-[#FAF5ED] dark:bg-[#221812] text-[#332118] dark:text-[#F2E9DB] border-[#DFCCB8] dark:border-[#4A372B] hover:border-[#A85538] dark:hover:border-[#C86D4D]'
                      }`}
                    >
                      <p className="text-sm font-semibold">{opt.label}</p>
                      <p
                        className={`text-xs mt-1 ${
                          active
                            ? 'text-[#FAF5ED]/85 dark:text-[#1E1510]/85'
                            : 'text-[#6E5B4F] dark:text-[#C8B6A4]'
                        }`}
                      >
                        {opt.hint}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="px-6 py-4 border-t border-[#EAE0D5] dark:border-[#3D2D23] bg-[#FAF5ED] dark:bg-[#221812] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="inline-flex items-center gap-1 px-3.5 py-2 min-h-[38px] rounded-full border border-[#DFCCB8] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#2B1E17] text-xs font-medium text-[#332118] dark:text-[#F2E9DB] hover:border-[#A85538] dark:hover:border-[#C86D4D] transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Back
              </button>
            ) : (
              initialProfile &&
              onClear && (
                <button
                  type="button"
                  onClick={() => {
                    onClear();
                    onClose();
                  }}
                  className="px-3 py-2 min-h-[38px] rounded-full text-xs font-medium text-[#6E5B4F] hover:text-[#A85538] dark:text-[#C8B6A4] dark:hover:text-[#E08A68] transition-colors cursor-pointer"
                >
                  Clear vibe
                </button>
              )
            )}
          </div>

          {step < 3 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
              className="inline-flex items-center gap-1.5 px-5 py-2 min-h-[38px] rounded-full bg-[#A85538] dark:bg-[#C86D4D] text-white dark:text-[#1E1510] text-xs font-semibold hover:bg-[#8F442B] dark:hover:bg-[#D57C5D] transition-colors cursor-pointer"
            >
              Next step
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              className="inline-flex items-center gap-1.5 px-5 py-2 min-h-[38px] rounded-full bg-[#A85538] dark:bg-[#C86D4D] text-white dark:text-[#1E1510] text-xs font-semibold hover:bg-[#8F442B] dark:hover:bg-[#D57C5D] transition-colors cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              Save my vibe
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
