import {useEffect, useState} from 'react';
import {Download, Share, X} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    if (!showIOSGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowIOSGuide(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showIOSGuide]);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        title="Install Pratyasha's Cafe Journal"
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#D8C6B0] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#2B1E17] text-xs font-medium text-[#332118] dark:text-[#F2E9DB] hover:border-[#A85538] dark:hover:border-[#C86D4D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="Add My Cafe Journal to Home Screen"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#D8C6B0] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#2B1E17] text-xs font-medium text-[#332118] dark:text-[#F2E9DB] hover:border-[#A85538] dark:hover:border-[#C86D4D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Share className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
          <span>Install App</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Install My Cafe Journal on iPhone or iPad"
            onClick={() => setShowIOSGuide(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#332118]/45 dark:bg-black/65 backdrop-blur-[2px] p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-2xl border border-[#DFCCB8] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#2B1E17] p-6 shadow-2xl space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="font-display text-lg font-semibold text-[#332118] dark:text-[#F2E9DB]">
                  Add to Home Screen
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="w-8 h-8 rounded-full border border-[#DFCCB8] dark:border-[#4A372B] flex items-center justify-center text-[#6E5B4F] dark:text-[#C8B6A4] hover:text-[#332118] dark:hover:text-[#F2E9DB] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs sm:text-sm text-[#6E5B4F] dark:text-[#C8B6A4] leading-relaxed">
                1. Tap the <strong className="text-[#332118] dark:text-[#F2E9DB]">Share</strong> icon in Safari&apos;s toolbar.<br />
                2. Scroll down and tap <strong className="text-[#332118] dark:text-[#F2E9DB]">Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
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

  return null;
}
