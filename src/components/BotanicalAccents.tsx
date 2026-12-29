/**
 * Hand-drawn sepia botanical coffee-leaf, bean, and teacup line-art accents
 * clearly visible along the outer left, right, top, and bottom margins (#9E7E63 at opacity 0.4).
 */
export function BotanicalAccents() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none fixed inset-0 overflow-hidden z-0"
    >
      {/* Top-left delicate leafy twig peeking above search card */}
      <svg
        viewBox="0 0 180 120"
        fill="none"
        className="absolute top-14 left-[7%] w-32 sm:w-40 text-[#9E7E63] opacity-40 dark:text-[#A48166] dark:opacity-20"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M18 106 C 48 80, 74 58, 128 24" />
        <path d="M52 78 C 46 58, 52 40, 68 34 C 74 52, 68 70, 52 78 Z" />
        <path d="M74 62 C 92 64, 108 72, 114 86 C 96 86, 82 76, 74 62 Z" />
        <path d="M96 46 C 92 28, 100 14, 114 10 C 118 26, 110 40, 96 46 Z" />
        <path d="M40 88 C 24 84, 14 74, 14 60 C 28 64, 38 76, 40 88 Z" />
      </svg>

      {/* Mid-upper left coffee branch curving beside Search Card */}
      <svg
        viewBox="0 0 220 300"
        fill="none"
        className="absolute top-24 -left-8 w-44 sm:w-52 xl:w-56 text-[#9E7E63] opacity-40 dark:text-[#A48166] dark:opacity-20"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M8 260 C 32 192, 56 130, 122 24" />
        <path d="M38 198 C 10 182, 2 146, 18 122 C 44 132, 56 164, 38 198 Z" />
        <path d="M38 198 C 26 168, 22 146, 18 122" />
        <path d="M56 156 C 86 146, 118 158, 130 186 C 102 196, 72 182, 56 156 Z" />
        <path d="M56 156 C 86 168, 108 176, 130 186" />
        <path d="M74 114 C 46 96, 38 64, 54 42 C 80 50, 92 84, 74 114 Z" />
        <path d="M74 114 C 64 84, 58 64, 54 42" />
        <path d="M98 76 C 126 66, 152 78, 162 102 C 138 112, 112 98, 98 76 Z" />
        <path d="M98 76 C 124 86, 142 94, 162 102" />
        <circle cx="64" cy="134" r="5.5" />
        <circle cx="77" cy="128" r="5" />
        <circle cx="88" cy="96" r="5" />
        <circle cx="101" cy="91" r="4" />
        <ellipse cx="116" cy="248" rx="10" ry="14" transform="rotate(-18 116 248)" />
        <path d="M112 236 C 118 245, 112 252, 119 260" />
      </svg>

      {/* Bottom-left botanical coffee branch framing Route Card */}
      <svg
        viewBox="0 0 240 280"
        fill="none"
        className="absolute -bottom-6 -left-6 w-44 sm:w-56 xl:w-64 text-[#9E7E63] opacity-40 dark:text-[#A48166] dark:opacity-20"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M22 272 C 42 204, 62 146, 116 42" />
        <path d="M46 210 C 18 190, 12 154, 28 130 C 56 142, 66 178, 46 210 Z" />
        <path d="M46 210 C 36 178, 32 154, 28 130" />
        <path d="M68 164 C 98 156, 130 168, 144 196 C 114 206, 82 192, 68 164 Z" />
        <path d="M68 164 C 98 176, 122 186, 144 196" />
        <path d="M84 120 C 58 98, 50 64, 68 42 C 94 54, 102 88, 84 120 Z" />
        <path d="M104 82 C 134 74, 162 86, 174 112 C 146 122, 120 108, 104 82 Z" />
        <path d="M124 268 C 146 238, 176 214, 214 198" />
        <path d="M158 242 C 154 216, 168 198, 188 196 C 190 218, 178 236, 158 242 Z" />
        <circle cx="76" cy="142" r="5" />
        <circle cx="90" cy="138" r="4.5" />
        <ellipse cx="44" cy="240" rx="10" ry="14" transform="rotate(24 44 240)" />
        <path d="M47 228 C 41 237, 48 243, 41 251" />
      </svg>

      {/* Top-right coffee branch curling beside Search Card */}
      <svg
        viewBox="0 0 240 280"
        fill="none"
        className="absolute top-14 -right-6 w-44 sm:w-56 xl:w-64 text-[#9E7E63] opacity-40 dark:text-[#A48166] dark:opacity-20"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M226 236 C 194 176, 166 118, 108 26" />
        <path d="M196 184 C 166 172, 138 182, 128 208 C 158 220, 184 208, 196 184 Z" />
        <path d="M196 184 C 168 192, 148 200, 128 208" />
        <path d="M168 134 C 180 100, 204 82, 232 82 C 232 110, 204 134, 168 134 Z" />
        <path d="M168 134 C 194 114, 214 98, 232 82" />
        <path d="M142 92 C 114 82, 92 92, 82 116 C 108 126, 132 114, 142 92 Z" />
        <circle cx="156" cy="112" r="5" />
        <circle cx="169" cy="108" r="4.5" />
        <circle cx="182" cy="158" r="5" />
        <ellipse cx="78" cy="58" rx="9" ry="13" transform="rotate(-34 78 58)" />
        <path d="M74 47 C 81 55, 74 61, 82 69" />
      </svg>

      {/* Mid-right steaming teacup & saucer beside Search / Route gap */}
      <svg
        viewBox="0 0 180 180"
        fill="none"
        className="hidden sm:block absolute top-[40%] -right-6 w-32 sm:w-40 text-[#9E7E63] opacity-40 dark:text-[#A48166] dark:opacity-20"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M74 52 C 68 40, 78 32, 72 20" />
        <path d="M92 48 C 86 36, 96 28, 90 14" />
        <path d="M110 54 C 104 42, 114 34, 108 22" />
        <path d="M46 72 H134 C134 112, 118 136, 90 136 C62 136, 46 112, 46 72 Z" />
        <path d="M133 82 C158 82, 160 112, 128 116" />
        <path d="M32 144 H148 C138 156, 116 162, 90 162 C64 162, 42 156, 32 144 Z" />
        <ellipse cx="90" cy="72" rx="44" ry="8" />
        <path d="M62 72 C 74 66, 106 66, 118 72" opacity="0.65" />
      </svg>

      {/* Bottom-right steaming teacup & saucer with loose bean */}
      <svg
        viewBox="0 0 220 200"
        fill="none"
        className="absolute -bottom-6 -right-4 w-40 sm:w-52 text-[#9E7E63] opacity-40 dark:text-[#A48166] dark:opacity-20"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M96 58 C 90 44, 102 34, 94 20" />
        <path d="M116 54 C 110 40, 122 30, 114 14" />
        <path d="M136 60 C 130 46, 142 36, 134 22" />
        <path d="M64 80 H164 C164 126, 144 152, 114 152 C84 152, 64 126, 64 80 Z" />
        <path d="M163 90 C190 90, 192 122, 158 128" />
        <path d="M46 160 H182 C170 176, 144 184, 114 184 C84 184, 58 176, 46 160 Z" />
        <ellipse cx="114" cy="80" rx="50" ry="9" />
        <path d="M78 106 C 94 96, 110 112, 128 102 C 140 96, 148 100, 154 104" opacity="0.6" />
        <ellipse cx="32" cy="128" rx="9" ry="13" transform="rotate(-28 32 128)" />
        <path d="M28 117 C 35 126, 28 132, 36 140" />
      </svg>
    </div>
  );
}
