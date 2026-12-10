// Unified auth — SPYDEX DRAFTX Phase 10.
// One hook for both modes, so pages don't need two auth implementations:
//
//   local mode    — session comes from localStorage (store.ts). Demo-only:
//                   plaintext passwords, single browser. The UI labels it.
//   supabase mode — session comes from supabase.auth (onAuthStateChange),
//                   profile (username / avatar / is_admin) from Postgres.
//                   Passwords never touch localStorage in this mode.
//
// `useAuth()` always calls the same hooks in the same order in both modes
// (rules-of-hooks safe). During SSR it returns loading:true / user:null.
"use client";
import { useCallback, useEffect, useState } from "react";
import { getSession, logout as localLogout, useBrowserValue, createGuestSession, clearGuestSession, type User } from "./store";
import { getBackendMode, getSupabase, getSupabaseAuthUser, fetchProfile, signOutSupabase, signInAnonymouslyWithSupabase, type DbProfile } from "./supabase";
import type { BackendMode } from "./mode";

export interface AuthUser {
  id: string; username: string; email: string; avatarColor: string;
  /** Profile photo URL (Supabase Storage public URL, or local data URL in
   * local mode). Null = colour-initials avatar. */
  avatarUrl: string | null;
  isAdmin: boolean; createdAt: string; mode: BackendMode; isGuest: boolean;
}

export function localUserToAuth(u: User): AuthUser {
  return {
    id: u.id, username: u.username, email: u.email, avatarColor: u.avatarColor,
    avatarUrl: u.avatarUrl || null,
    isAdmin: Boolean(u.isAdmin), createdAt: u.createdAt, mode: "local", isGuest: Boolean(u.isGuest),
  };
}

export function profileToAuth(p: DbProfile, email: string): AuthUser {
  return {
    id: p.id, username: p.username, email, avatarColor: p.avatar_color || "#f2a0bc",
    avatarUrl: p.avatar_url || null,
    isAdmin: p.is_admin, createdAt: p.created_at, mode: "supabase", isGuest: false,
  };
}

/** Guest display name from a user id — the exact derivation the
 * handle_new_user trigger uses (migration 0007: 'Guest-' || substr(
 * replace(id, '-', ''), 1, 8)), and the same backstop
 * signInAnonymouslyWithSupabase uses. The room page's optimistic join
 * derives the name from the id with this, so the optimistic roster row
 * matches the profile row the refetch returns — if this ever drifts
 * from the trigger, a guest's name flashes wrong on join. Pure: covered
 * by scripts/test-logic.ts. */
export function guestNameForId(userId: string): string {
  return `Guest-${userId.replace(/-/g, "").slice(0, 8)}`;
}

/** "Play as Guest" — one entry point for both engines.
 * Supabase mode: an anonymous Supabase account, so the guest's rooms live
 * in the database and friends on other devices can join by code. Requires
 * "Allow anonymous sign-ins" ON in Supabase Auth settings — if it is off,
 * the call fails and the caller must show the error (never silently fall
 * back to a local-only guest, or friend play would break again).
 * Local mode: the localStorage guest session (this browser only).
 * Returns the guest's user id when one was minted (defect 12: the room
 * page's optimistic join needs it — the new guest is not in `user` yet,
 * auth has not resolved — and the Guest- display name is derived from
 * it exactly as the handle_new_user trigger does, migration 0007). */
export async function playAsGuest(): Promise<{ ok: boolean; error?: string; userId?: string }> {
  if (getBackendMode() === "supabase") {
    const res = await signInAnonymouslyWithSupabase();
    if (!res.ok) return res;
    clearGuestSession();
    if (typeof window !== "undefined") window.dispatchEvent(new Event("sdx-session"));
    return { ok: true, userId: res.userId };
  }
  const guest = createGuestSession();
  if (typeof window !== "undefined") window.dispatchEvent(new Event("sdx-session"));
  return { ok: true, userId: guest.id };
}

export function useAuth(): { user: AuthUser | null; loading: boolean; mode: BackendMode; signOut: () => Promise<void>; refresh: () => void } {
  const mode = getBackendMode();
  // Local-mode session (null in Supabase mode — localStorage holds nothing).
  const localSession: User | null = useBrowserValue("session", () => getSession(), null);
  const [sbUser, setSbUser] = useState<AuthUser | null>(null);
  const [sbLoading, setSbLoading] = useState(mode === "supabase");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (mode !== "supabase") return;
    let cancelled = false;
    const load = async () => {
      const u = await getSupabaseAuthUser();
      if (cancelled) return;
      if (!u) {
        // Drop a stale pre-anonymous local guest session (created by Play
        // as Guest before anonymous sign-in existed). If it survives, the
        // fallback below would silently run the live site in local mode.
        // The user lands on /login, where Play as Guest mints a real
        // anonymous Supabase account instead.
        if (getSession()?.isGuest) {
          clearGuestSession();
          if (typeof window !== "undefined") window.dispatchEvent(new Event("sdx-session"));
        }
        setSbUser(null); setSbLoading(false); return;
      }
      const profile = await fetchProfile(u.id);
      if (cancelled) return;
      // Anonymous Supabase users are guests: real uid (rooms/battles work),
      // but no saved levels and never on the leaderboard.
      const isGuest = Boolean((u as { is_anonymous?: boolean }).is_anonymous) || profile?.is_guest === true;
      setSbUser(profile ? { ...profileToAuth(profile, u.email || ""), isGuest } : {
        id: u.id,
        username: (u.user_metadata?.username as string) || u.email?.split("@")[0] || "Player",
        email: u.email || "", avatarColor: (u.user_metadata?.avatar_color as string) || "#f2a0bc",
        avatarUrl: null,
        isAdmin: false, createdAt: u.created_at || new Date().toISOString(), mode: "supabase", isGuest,
      });
      setSbLoading(false);
    };
    void load();
    const sb = getSupabase();
    const sub = sb?.auth.onAuthStateChange((_event, session) => {
      if (!session?.user) { setSbUser(null); setSbLoading(false); return; }
      void load();
    });
    return () => { cancelled = true; sub?.data.subscription.unsubscribe(); };
  }, [mode, tick]);

  const signOut = useCallback(async () => {
    if (mode === "supabase") {
      await signOutSupabase();
      setSbUser(null);
      // A guest session must not resurface after a real sign-out.
      if (localSession?.isGuest) localLogout();
    } else {
      localLogout();
      window.dispatchEvent(new Event("sdx-session"));
    }
  }, [mode, localSession]);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  if (mode === "supabase") {
    if (sbUser) return { user: sbUser, loading: sbLoading, mode, signOut, refresh };
    // Never fall back to a localStorage guest here. Returning mode:"local"
    // would silently downgrade the whole app — Navbar badge, Create, Join
    // and Room all switch to local-only — so a guest's rooms never reach
    // the database and friends get "No room found", with no error shown.
    // A stale local guest survives closing/reopening the tab, so the trap
    // never clears itself. Returning no user sends the user to /login,
    // where Play as Guest creates a real anonymous Supabase account.
    return { user: null, loading: sbLoading, mode, signOut, refresh };
  }
  return { user: localSession ? localUserToAuth(localSession) : null, loading: false, mode, signOut, refresh };
}
