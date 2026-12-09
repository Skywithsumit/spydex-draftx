"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";

// Anime-style SPYDEX DRAFTX logo: the original AI-generated red emblem
// (public/images/logo-emblem.png — silver-haired swordsman, red moon,
// torii, "SPYDEX" brush wordmark) as the mark next to the text wordmark.
// If the emblem image fails to load, the original katana-slash SVG tile
// below renders instead. Used in the navbar and the footer.
function SakuraMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="logo-tile" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8B5CF6" />
          <stop offset="0.55" stopColor="#EC4899" />
          <stop offset="1" stopColor="#38BDF8" />
        </linearGradient>
        <linearGradient id="logo-blade" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#FBCFE8" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="44" height="44" rx="13" fill="url(#logo-tile)" />
      <rect x="2" y="2" width="44" height="44" rx="13" fill="none" stroke="#FFFFFF" strokeOpacity="0.25" />
      {/* Katana slash */}
      <path d="M10 38 L36 12" stroke="url(#logo-blade)" strokeWidth="4.5" strokeLinecap="round" />
      <path d="M33 9 L39 15" stroke="#1E1B4B" strokeWidth="4.5" strokeLinecap="round" />
      <circle cx="34.5" cy="13.5" r="2.4" fill="#FDE68A" />
      {/* Sakura blossom, top-right */}
      <g transform="translate(38 8)">
        {[0, 72, 144, 216, 288].map((deg) => (
          <ellipse key={deg} cx="0" cy="-4.6" rx="2.6" ry="5" fill="#F9A8D4" transform={`rotate(${deg})`} />
        ))}
        <circle r="1.8" fill="#FDE68A" />
      </g>
      {/* Small falling petal */}
      <ellipse cx="13" cy="12" rx="2.2" ry="3.4" fill="#FBCFE8" opacity="0.9" transform="rotate(-24 13 12)" />
    </svg>
  );
}

export default function Logo({ compact = false }: { compact?: boolean }) {
  const [imgFailed, setImgFailed] = useState(false);
  return (
    <Link href="/" className="group flex items-center gap-2.5 shrink-0" aria-label="SPYDEX DRAFTX — home">
      <span className="relative block w-10 h-10 drop-shadow-[0_0_14px_rgba(236,72,153,0.55)] transition-transform duration-300 group-hover:rotate-[-6deg] group-hover:scale-105">
        {imgFailed ? (
          <SakuraMark className="w-10 h-10" />
        ) : (
          <Image
            src="/images/logo-emblem.png"
            alt=""
            width={1600}
            height={1600}
            loading="eager"
            className="h-10 w-10 rounded-full object-cover ring-2 ring-[#FF2D2D]/70"
            onError={() => setImgFailed(true)}
          />
        )}
      </span>
      <span className="leading-none">
        <span className="block font-black tracking-tight text-[19px] italic -skew-x-3">
          SPYDEX <span className="sakura-text not-italic">DRAFTX</span>
        </span>
        {!compact && (
          <span className="mt-1 flex items-center gap-1.5 text-[9px] font-black tracking-[0.28em] text-[#F9A8D4]">
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#EC4899]" />
            DRAFT YOUR LEGENDS
          </span>
        )}
      </span>
      <span className="hidden 2xl:inline text-[10px] font-bold bg-white/10 rounded px-1.5 py-0.5 text-[#A78BFA]">SDX</span>
    </Link>
  );
}
