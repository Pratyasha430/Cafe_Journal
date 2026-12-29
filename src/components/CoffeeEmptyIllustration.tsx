export function CoffeeEmptyIllustration({
  className = 'w-16 h-16',
}: {
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 80 72"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Gentle steam wisps */}
      <path
        d="M30 22 C27 16, 33 11, 29 5"
        className="stroke-[#A85538] dark:stroke-[#C86D4D]"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.7"
      />
      <path
        d="M40 20 C37 13, 43 8, 39 2"
        className="stroke-[#A85538] dark:stroke-[#C86D4D]"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.9"
      />
      <path
        d="M50 22 C47 16, 53 11, 49 5"
        className="stroke-[#A85538] dark:stroke-[#C86D4D]"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.7"
      />
      {/* Saucer */}
      <ellipse
        cx="38"
        cy="60"
        rx="26"
        ry="5.5"
        className="fill-[#EFE3D2] dark:fill-[#3A2920] stroke-[#332118] dark:stroke-[#F2E9DB]"
        strokeWidth="1.8"
      />
      {/* Cup handle */}
      <path
        d="M55 34 C66 34, 66 49, 53 50"
        className="stroke-[#332118] dark:stroke-[#F2E9DB]"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      {/* Cup body */}
      <path
        d="M19 30 H57 C57 46, 50 56, 38 56 C26 56, 19 46, 19 30 Z"
        className="fill-[#FCF8F2] dark:fill-[#2B1E17] stroke-[#332118] dark:stroke-[#F2E9DB]"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {/* Coffee surface */}
      <ellipse
        cx="38"
        cy="30"
        rx="19"
        ry="4.5"
        className="fill-[#A85538]/85 dark:fill-[#C86D4D]/85 stroke-[#332118] dark:stroke-[#F2E9DB]"
        strokeWidth="1.6"
      />
      {/* Subtle latte leaf */}
      <path
        d="M34 30 C36 28.5, 40 28.5, 42 30 C40 31.5, 36 31.5, 34 30 Z"
        className="fill-[#FAF5ED] dark:fill-[#F2E9DB]"
        opacity="0.9"
      />
    </svg>
  );
}
