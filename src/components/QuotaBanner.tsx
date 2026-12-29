interface QuotaBannerProps {
  visible: boolean;
  onDismiss: () => void;
}

export function QuotaBanner({visible, onDismiss}: QuotaBannerProps) {
  if (!visible) return null;

  return (
    <div
      role="alert"
      className="bg-amber-50 dark:bg-[#3A2814] border-b border-amber-200 dark:border-[#6E4D24] text-amber-900 dark:text-[#F5DFC2] px-4 py-2.5 text-xs md:text-sm sticky top-0 z-50 flex items-center justify-between gap-4"
    >
      <span>
        OpenStreetMap rate limit reached. Please wait a moment and try again.{' '}
      </span>
      <button
        type="button"
        onClick={onDismiss}
        className="text-xs font-medium text-amber-900 dark:text-[#F5DFC2] hover:text-amber-950 dark:hover:text-white underline shrink-0 cursor-pointer"
      >
        Dismiss
      </button>
    </div>
  );
}
