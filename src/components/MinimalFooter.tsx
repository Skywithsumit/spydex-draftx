// Minimal landing footer (reference look, 2026-12-09): a SPYDEX DRAFTX
// divider line + the copyright line — text only, NO links at all (not
// even mailto). The full Footer with working links lives in the main-app
// view after Play (see AppChrome).
export default function MinimalFooter() {
  return (
    <footer className="relative z-10 border-t border-white/10 py-5 text-center">
      <p className="flex items-center justify-center gap-3 text-[11px] font-black tracking-[0.3em] text-[#E9D5FF]/80">
        <span aria-hidden="true" className="h-px w-10 bg-gradient-to-r from-transparent to-[#A855F7]/70" />
        <span><span aria-hidden="true">✦ </span>SPYDEX DRAFTX<span aria-hidden="true"> ✦</span></span>
        <span aria-hidden="true" className="h-px w-10 bg-gradient-to-l from-transparent to-[#A855F7]/70" />
      </p>
      <p className="mt-2 text-xs text-[#EDE9FE]">© 2026 SPYDEX DRAFTX. Made for Anime Fans.</p>
    </footer>
  );
}
