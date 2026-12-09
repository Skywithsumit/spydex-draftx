// Minimalist-overhaul "entered" state — whether this tab has completed
// Play and moved from the clean landing into the main app.
//
// sessionStorage (per-tab): a fresh tab shows the landing again, while
// navigating inside the tab keeps the full app chrome. Changes broadcast
// via the "sdx-entered-change" window event so AppChrome and the homepage
// gate stay in sync in the same tab (sessionStorage has no same-tab event).
"use client";

export const ENTERED_KEY = "sdx-entered";
/** Set once per tab when the landing auth modal auto-opens, so it never
 * pops up again in that tab (Play reopens it on demand). */
export const AUTH_SHOWN_KEY = "sdx-auth-shown";

export function isEntered(): boolean {
  try {
    return typeof window !== "undefined" && window.sessionStorage.getItem(ENTERED_KEY) === "1";
  } catch {
    return false;
  }
}

export function markEntered(): void {
  try {
    window.sessionStorage.setItem(ENTERED_KEY, "1");
  } catch {
    // Storage unavailable — the in-memory flag below still lets this
    // tab's chrome update; a reload simply shows the landing again.
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event("sdx-entered-change"));
}

export function hasAuthBeenShown(): boolean {
  try {
    return typeof window !== "undefined" && window.sessionStorage.getItem(AUTH_SHOWN_KEY) === "1";
  } catch {
    return false;
  }
}

export function markAuthShown(): void {
  try {
    window.sessionStorage.setItem(AUTH_SHOWN_KEY, "1");
  } catch {
    // Ignore — the modal just auto-opens again on the next landing load.
  }
}
