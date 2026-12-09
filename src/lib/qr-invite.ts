// Shared QR-invite helpers — SPYDEX DRAFTX.
// Invite links are real room URLs (https://spydex-draftx.vercel.app/…);
// the QR code just encodes one. Never hardcode a domain here.

/** Extract a 6-character room code from scanned QR text: either a bare
 * code or an invite link (…/games/role-draft?code=ABCDEF, …/join/ABCDEF,
 * or any URL with a ?code=). Returns null when nothing usable is found. */
export function codeFromScanned(text: string): string | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  try {
    const u = new URL(t);
    const c = (u.searchParams.get("code") ?? "").toUpperCase();
    if (/^[A-Z0-9]{6}$/.test(c)) return c;
    const pathCode = u.pathname.split("/").filter(Boolean).pop()?.toUpperCase() ?? "";
    if (/^[A-Z0-9]{6}$/.test(pathCode)) return pathCode;
  } catch { /* not a URL — fall through to the bare-code check */ }
  const bare = t.toUpperCase();
  return /^[A-Z0-9]{6}$/.test(bare) ? bare : null;
}

/** What a scanned QR means. A full invite URL (a /games/… mode page or
 * a /room/… classic room) navigates as-is — the target page's own
 * ?code= / join handling takes over, so a Role Draft QR scanned on the
 * Mystery page still lands in the right game. A bare 6-character code
 * joins through the current page's own join path. */
export type ScanTarget = { kind: "url"; url: string } | { kind: "code"; code: string };
export function scanTarget(text: string): ScanTarget | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  try {
    const u = new URL(t);
    if (u.pathname.startsWith("/games/") || u.pathname.startsWith("/room/") || u.pathname.startsWith("/join")) {
      return { kind: "url", url: t };
    }
  } catch { /* not a URL — fall through to the bare-code check */ }
  const code = codeFromScanned(t);
  return code ? { kind: "code", code } : null;
}
