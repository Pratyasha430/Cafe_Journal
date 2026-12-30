import {useEffect, useState} from 'react';
import {Download, Monitor, Share, Smartphone, X} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const {isInstallable, isInstalled, isIOS, isAndroid, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    if (!showGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGuide(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showGuide]);

  if (isInstalled) {
    return null;
  }

  const handleClick = () => {
    if (isInstallable) {
      void install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title="Install Pratyasha's Cafe Journal on your phone or PC"
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#D8C6B0] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#2B1E17] text-xs font-medium text-[#332118] dark:text-[#F2E9DB] hover:border-[#A85538] dark:hover:border-[#C86D4D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        {isIOS && !isInstallable ? (
          <Share className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
        ) : (
          <Download className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
        )}
        <span>Install App</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Install Pratyasha's Cafe Journal"
          onClick={() => setShowGuide(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#332118]/45 dark:bg-black/65 backdrop-blur-[2px] p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-[#DFCCB8] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#2B1E17] p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-0.5">
                <h3 className="font-display text-lg font-semibold text-[#332118] dark:text-[#F2E9DB]">
                  Install Cafe Journal
                </h3>
                <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4]">
                  Add it to your phone or PC — opens like a real app and works offline for saved cafes &amp; viewed spots.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="w-8 h-8 shrink-0 rounded-full border border-[#DFCCB8] dark:border-[#4A372B] flex items-center justify-center text-[#6E5B4F] dark:text-[#C8B6A4] hover:text-[#332118] dark:hover:text-[#F2E9DB] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="rounded-xl bg-[#F4ECE1] dark:bg-[#221812] border border-[#E2D5C5] dark:border-[#4A372B] p-3.5 text-xs text-[#6E5B4F] dark:text-[#C8B6A4] leading-relaxed space-y-1.5">
                <div className="font-semibold text-[#332118] dark:text-[#F2E9DB] flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D]" />
                  iPhone / iPad (Safari)
                </div>
                <p>1. Tap the <strong className="text-[#332118] dark:text-[#F2E9DB]">Share</strong> icon in Safari&apos;s toolbar.</p>
                <p>2. Scroll down and tap <strong className="text-[#332118] dark:text-[#F2E9DB]">Add to Home Screen</strong>.</p>
              </div>
            ) : isAndroid ? (
              <div className="rounded-xl bg-[#F4ECE1] dark:bg-[#221812] border border-[#E2D5C5] dark:border-[#4A372B] p-3.5 text-xs text-[#6E5B4F] dark:text-[#C8B6A4] leading-relaxed space-y-1.5">
                <div className="font-semibold text-[#332118] dark:text-[#F2E9DB] flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D]" />
                  Android (Chrome / Edge)
                </div>
                <p>1. Tap the <strong className="text-[#332118] dark:text-[#F2E9DB]">⋮ menu</strong> in the top-right corner.</p>
                <p>2. Tap <strong className="text-[#332118] dark:text-[#F2E9DB]">Install app</strong> or <strong className="text-[#332118] dark:text-[#F2E9DB]">Add to Home screen</strong>.</p>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs text-[#6E5B4F] dark:text-[#C8B6A4] leading-relaxed">
                <div className="rounded-xl bg-[#F4ECE1] dark:bg-[#221812] border border-[#E2D5C5] dark:border-[#4A372B] p-3.5 space-y-1.5">
                  <div className="font-semibold text-[#332118] dark:text-[#F2E9DB] flex items-center gap-1.5">
                    <Monitor className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D]" />
                    PC / Mac (Chrome or Edge)
                  </div>
                  <p>Click the <strong className="text-[#332118] dark:text-[#F2E9DB]">Install icon</strong> (computer with down arrow) at the right end of the address bar, or open the browser menu → <strong className="text-[#332118] dark:text-[#F2E9DB]">Save and share → Install Cafe Journal</strong>.</p>
                </div>
                <div className="rounded-xl bg-[#F4ECE1] dark:bg-[#221812] border border-[#E2D5C5] dark:border-[#4A372B] p-3.5 space-y-1.5">
                  <div className="font-semibold text-[#332118] dark:text-[#F2E9DB] flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D]" />
                    Mac (Safari)
                  </div>
                  <p>Click <strong className="text-[#332118] dark:text-[#F2E9DB]">File → Add to Dock</strong>.</p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2.5 rounded-full bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] text-xs font-semibold cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
