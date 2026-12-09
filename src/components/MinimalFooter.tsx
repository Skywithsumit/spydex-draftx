// Minimal landing footer: copyright + branding text only — NO links at
// all (not even mailto). The full Footer with working links lives in the
// main-app view after Play (see AppChrome).
export default function MinimalFooter() {
  return (
    <footer className="relative z-10 border-t border-white/10 py-5 text-center">
      <p className="text-xs text-[#CFE3D6]">© 2026 SPYDEX DRAFTX · Made by Spydex</p>
      <p className="mt-1 text-[11px] text-[#9DB8A6]">Draft your legends. Dominate the multiverse.</p>
    </footer>
  );
}
