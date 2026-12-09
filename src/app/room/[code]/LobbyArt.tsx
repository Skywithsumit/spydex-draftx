// Original hand-drawn lobby art for the pink/green Battle Room Lobby —
// the supplied reference's warrior/sakura/torii crops are NOT copied
// (their README says to replace them with licensed clean art). These
// SVGs are drawn from scratch in SPYDEX's own palette:
//
// - SakuraSprig: a short dark stem with twigs and 5-petal blossom
//   clusters (the same glyph pattern as the site-wide SakuraBranch art:
//   five soft-petal ellipses around a gold centre), pink/white.
// - ToriiGate: a dark torii silhouette with a hanging pink lantern.
//
// Both are decorative (aria-hidden, pointer-events none) and honour the
// supplied design's positioning classes (.sd-sakura / .sd-torii /
// .sd-panel-sakura) — the scoped CSS sizes and masks them.
export function SakuraSprig({ className = "" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 220 150" aria-hidden="true" focusable="false">
      <defs>
        <g id="lobby-blossom">
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse key={a} cx="0" cy="-5.2" rx="2.7" ry="5.4" fill="currentColor" transform={`rotate(${a})`} />
          ))}
          <circle r="1.3" fill="#FDE68A" />
        </g>
      </defs>
      {/* Stem entering from the top-left corner, sweeping down-right. */}
      <path d="M -8 -8 C 40 30, 84 62, 118 92 C 140 110, 162 124, 186 138" fill="none" stroke="#241A12" strokeWidth="5" strokeLinecap="round" />
      <path d="M -8 -8 C 40 30, 84 62, 118 92 C 140 110, 162 124, 186 138" fill="none" stroke="#4A3524" strokeWidth="1.8" strokeLinecap="round" />
      {/* Twigs. */}
      <path d="M 84 62 C 104 40, 122 24, 142 10" fill="none" stroke="#2E2118" strokeWidth="3" strokeLinecap="round" />
      <path d="M 118 92 C 132 102, 144 112, 152 126" fill="none" stroke="#2E2118" strokeWidth="2.6" strokeLinecap="round" />
      {/* Leaves. */}
      <ellipse cx="104" cy="52" rx="5" ry="2.6" fill="#7FA98C" transform="rotate(-38 104 52)" />
      <ellipse cx="138" cy="104" rx="5" ry="2.6" fill="#7FA98C" transform="rotate(28 138 104)" />
      {/* Blossom clusters. */}
      <g>
        <use href="#lobby-blossom" color="#f4afc7" transform="translate(52 30) scale(1.5) rotate(12)" />
        <use href="#lobby-blossom" color="#f2a0bc" transform="translate(78 52) scale(1.25) rotate(-20)" />
        <use href="#lobby-blossom" color="#FFF7FB" transform="translate(30 58) scale(1.1) rotate(40)" />
        <use href="#lobby-blossom" color="#f2a0bc" transform="translate(66 84) scale(1) rotate(8)" />
        <use href="#lobby-blossom" color="#F5D0FE" transform="translate(14 34) scale(0.9) rotate(-35)" />
        <use href="#lobby-blossom" color="#f4afc7" transform="translate(96 74) scale(0.9) rotate(55)" />
      </g>
      <g>
        <use href="#lobby-blossom" color="#f2a0bc" transform="translate(150 108) scale(1.2) rotate(18)" />
        <use href="#lobby-blossom" color="#FFF7FB" transform="translate(172 128) scale(1) rotate(-28)" />
        <use href="#lobby-blossom" color="#f4afc7" transform="translate(128 128) scale(0.85) rotate(48)" />
      </g>
      {/* Loose petals. */}
      <ellipse cx="120" cy="40" rx="4.5" ry="2.4" fill="#f2a0bc" opacity="0.9" transform="rotate(-30 120 40)" />
      <ellipse cx="170" cy="70" rx="4" ry="2.2" fill="#f4afc7" opacity="0.85" transform="rotate(24 170 70)" />
    </svg>
  );
}

export function ToriiGate({ className = "" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 200 230" aria-hidden="true" focusable="false">
      {/* Dark torii silhouette: curved top beam (kasagi), second beam
          (nuki), two pillars, centre plaque, base stones, and a small
          hanging paper lantern glowing pink. Filled in a mid emerald
          with a faint green edge so it reads against the dark hero. */}
      <g fill="#0b2f23" stroke="rgba(72,246,163,0.45)" strokeWidth="1.5">
        <path d="M 6 26 Q 100 8 194 26 L 190 40 Q 100 24 10 40 Z" />
        <path d="M 22 52 L 178 52 L 174 66 L 26 66 Z" />
        <path d="M 40 66 L 52 66 L 48 200 L 36 200 Z" />
        <path d="M 148 66 L 160 66 L 164 200 L 152 200 Z" />
        <rect x="88" y="66" width="24" height="34" rx="3" />
        <path d="M 28 200 L 172 200 L 178 214 L 22 214 Z" />
        <path d="M 44 214 L 156 214 L 160 224 L 40 224 Z" />
      </g>
      {/* Hanging lantern, with a soft pink glow so it reads at night. */}
      <line x1="100" y1="66" x2="100" y2="82" stroke="#0b2f23" strokeWidth="3" />
      <circle cx="100" cy="97" r="22" fill="#ff8aba" opacity="0.22" />
      <g>
        <rect x="88" y="82" width="24" height="30" rx="6" fill="#ff8aba" opacity="0.95" />
        <rect x="88" y="82" width="24" height="30" rx="6" fill="none" stroke="#04120e" strokeWidth="2" />
        <line x1="88" y1="90" x2="112" y2="90" stroke="#04120e" strokeWidth="1.5" />
        <line x1="88" y1="98" x2="112" y2="98" stroke="#04120e" strokeWidth="1.5" />
        <line x1="88" y1="106" x2="112" y2="106" stroke="#04120e" strokeWidth="1.5" />
        <rect x="94" y="78" width="12" height="5" rx="2" fill="#04120e" />
        <rect x="94" y="111" width="12" height="5" rx="2" fill="#04120e" />
      </g>
      {/* A few sakura petals drifting past the gate. */}
      <ellipse cx="30" cy="120" rx="4.5" ry="2.4" fill="#f2a0bc" opacity="0.9" transform="rotate(-30 30 120)" />
      <ellipse cx="168" cy="140" rx="4" ry="2.2" fill="#f4afc7" opacity="0.85" transform="rotate(24 168 140)" />
    </svg>
  );
}
