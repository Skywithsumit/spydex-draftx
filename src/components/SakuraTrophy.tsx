// Sakura Trophy + Laurel — ORIGINAL SPYDEX art, drawn as inline SVG.
// The Victory reference shows a premium 3D golden trophy with sakura
// flowers, pink ribbon swirls, and a rocks/flowers base. This is SPYDEX's
// own drawing of that composition — the supplied trophy.webp crop was
// never copied, traced, or referenced here. No image files involved, so
// it follows every theme and needs no asset pipeline.
"use client";

/** One five-petal sakura blossom, centred at (cx, cy) with radius r. */
function SakuraFlower({ cx, cy, r, fill, center = "#F7D57D" }: { cx: number; cy: number; r: number; fill: string; center?: string }) {
  const petals = [0, 72, 144, 216, 288].map((deg) => {
    const rad = (deg * Math.PI) / 180;
    const px = cx + Math.cos(rad) * r * 0.62;
    const py = cy + Math.sin(rad) * r * 0.62;
    return <ellipse key={deg} cx={px} cy={py} rx={r * 0.52} ry={r * 0.36} fill={fill} transform={`rotate(${deg} ${px} ${py})`} />;
  });
  return (
    <g>
      {petals}
      <circle cx={cx} cy={cy} r={r * 0.28} fill={center} />
      <circle cx={cx} cy={cy} r={r * 0.12} fill="#B8860B" />
    </g>
  );
}

/** Premium 3D golden Sakura trophy: gold cup with a sakura emblem,
 * ribbon swirls, glow, and a rocks/flowers base. Pure SVG + CSS. */
export function SakuraTrophy({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 320 300"
      role="img"
      aria-label="Golden Sakura trophy"
      className={`sdx-vic-trophy-art ${className}`}
    >
      <defs>
        <linearGradient id="sdx-trophy-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FBE9A8" />
          <stop offset="35%" stopColor="#F7D57D" />
          <stop offset="60%" stopColor="#D9A441" />
          <stop offset="85%" stopColor="#B8860B" />
          <stop offset="100%" stopColor="#F7D57D" />
        </linearGradient>
        <linearGradient id="sdx-trophy-gold-vert" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FBE9A8" />
          <stop offset="55%" stopColor="#E8B84B" />
          <stop offset="100%" stopColor="#A87608" />
        </linearGradient>
        <radialGradient id="sdx-trophy-glow" cx="0.5" cy="0.42" r="0.55">
          <stop offset="0%" stopColor="#F7D57D" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#F7D57D" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="sdx-ribbon" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#F472B6" />
          <stop offset="100%" stopColor="#F2A0BC" />
        </linearGradient>
      </defs>

      {/* Golden glow behind the cup */}
      <ellipse cx="160" cy="125" rx="140" ry="105" fill="url(#sdx-trophy-glow)" />

      {/* Pink ribbon swirls — left and right of the cup */}
      <path d="M38 96 C 18 78, 14 52, 34 40 C 48 30, 62 40, 58 54" fill="none" stroke="url(#sdx-ribbon)" strokeWidth="6" strokeLinecap="round" opacity="0.9" />
      <path d="M282 96 C 302 78, 306 52, 286 40 C 272 30, 258 40, 262 54" fill="none" stroke="url(#sdx-ribbon)" strokeWidth="6" strokeLinecap="round" opacity="0.9" />
      <path d="M52 150 C 34 146, 26 130, 38 120" fill="none" stroke="#F472B6" strokeWidth="4" strokeLinecap="round" opacity="0.7" />
      <path d="M268 150 C 286 146, 294 130, 282 120" fill="none" stroke="#F472B6" strokeWidth="4" strokeLinecap="round" opacity="0.7" />

      {/* Cup handles */}
      <path d="M74 62 C 34 62, 30 118, 78 126" fill="none" stroke="url(#sdx-trophy-gold)" strokeWidth="13" strokeLinecap="round" />
      <path d="M246 62 C 286 62, 290 118, 242 126" fill="none" stroke="url(#sdx-trophy-gold)" strokeWidth="13" strokeLinecap="round" />

      {/* Cup body */}
      <path d="M66 34 L 254 34 L 244 96 C 236 138, 204 158, 160 158 C 116 158, 84 138, 76 96 Z" fill="url(#sdx-trophy-gold)" />
      {/* Rim */}
      <rect x="58" y="26" width="204" height="22" rx="11" fill="url(#sdx-trophy-gold-vert)" />
      <rect x="58" y="26" width="204" height="10" rx="5" fill="#FBE9A8" opacity="0.85" />
      {/* Left highlight — the 3D sheen */}
      <path d="M84 52 C 90 84, 100 116, 122 138 C 104 128, 90 96, 86 56 Z" fill="#FFFFFF" opacity="0.35" />
      <path d="M232 52 C 228 84, 220 112, 204 132 C 220 118, 230 92, 234 56 Z" fill="#7A5200" opacity="0.28" />

      {/* Sakura emblem on the cup */}
      <SakuraFlower cx={160} cy={96} r={30} fill="#F9A8C4" />
      <SakuraFlower cx={128} cy={66} r={11} fill="#F472B6" />
      <SakuraFlower cx={194} cy={70} r={10} fill="#F472B6" />

      {/* Stem + tiered base */}
      <rect x="148" y="158" width="24" height="34" fill="url(#sdx-trophy-gold-vert)" />
      <rect x="118" y="192" width="84" height="16" rx="7" fill="url(#sdx-trophy-gold)" />
      <rect x="98" y="208" width="124" height="18" rx="8" fill="url(#sdx-trophy-gold-vert)" />
      <rect x="80" y="226" width="160" height="16" rx="7" fill="url(#sdx-trophy-gold)" />
      <rect x="80" y="226" width="160" height="6" rx="3" fill="#FBE9A8" opacity="0.7" />

      {/* Rocks / flowers base */}
      <ellipse cx="72" cy="252" rx="26" ry="12" fill="#8A8F98" />
      <ellipse cx="86" cy="256" rx="18" ry="9" fill="#6E737C" />
      <ellipse cx="248" cy="252" rx="26" ry="12" fill="#8A8F98" />
      <ellipse cx="234" cy="256" rx="18" ry="9" fill="#6E737C" />
      <ellipse cx="160" cy="258" rx="66" ry="10" fill="#5C6650" opacity="0.85" />
      <SakuraFlower cx={52} cy={244} r={12} fill="#F9A8C4" />
      <SakuraFlower cx={268} cy={244} r={12} fill="#F9A8C4" />
      <SakuraFlower cx={108} cy={252} r={9} fill="#F472B6" />
      <SakuraFlower cx={212} cy={252} r={9} fill="#F472B6" />
      {/* Falling petals around the trophy */}
      <g className="sdx-trophy-petals" fill="#F9A8C4">
        <ellipse cx="46" cy="30" rx={7} ry={4.5} transform="rotate(-24 46 30)" />
        <ellipse cx="278" cy="22" rx={7} ry={4.5} transform="rotate(20 278 22)" />
        <ellipse cx="296" cy="180" rx={6} ry={4} transform="rotate(32 296 180)" />
        <ellipse cx="24" cy="186" rx={6} ry={4} transform="rotate(-30 24 186)" />
      </g>
    </svg>
  );
}

/** Laurel branch for the VICTORY heading — one side; mirror with
 * `flip` for the other side. Gold leaves on a curved stem. */
export function Laurel({ flip = false, className = "" }: { flip?: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 64 132"
      aria-hidden="true"
      className={`sdx-vic-laurel ${className}`}
      style={flip ? { transform: "scaleX(-1)" } : undefined}
    >
      <g fill="#E8C477" stroke="#B8860B" strokeWidth="0.6">
        <path d="M46 6 C 30 34, 22 78, 34 126" fill="none" stroke="#E8C477" strokeWidth="3" strokeLinecap="round" />
        {[
          { x: 38, y: 18, r: -38 },
          { x: 30, y: 36, r: -52 },
          { x: 26, y: 56, r: -64 },
          { x: 26, y: 76, r: -76 },
          { x: 30, y: 96, r: -88 },
          { x: 38, y: 112, r: -100 },
        ].map((l, i) => (
          <ellipse key={i} cx={l.x} cy={l.y} rx={13} ry={5} transform={`rotate(${l.r} ${l.x} ${l.y})`} />
        ))}
        <ellipse cx={46} cy={8} rx={5} ry={12} transform="rotate(-8 46 8)" />
      </g>
    </svg>
  );
}
