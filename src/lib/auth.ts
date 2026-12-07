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
import { getSession, logout as localLogout, useBrowserValue, type User } from "./store";
import { getBackendMode, getSupabase, getSupabaseAuthUser, fetchProfile, signOutSupabase, type DbProfile } from "./supabase";
import type { BackendMode } from "./mode";

export interface AuthUser {
  id: string; username: string; email: string; avatarColor: string;
  isAdmin: boolean; createdAt: string; mode: BackendMode; isGuest: boolean;
}

export function localUserToAuth(u: User): AuthUser {
  return {
    id: u.id, username: u.username, email: u.email, avatarColor: u.avatarColor,
    isAdmin: Boolean(u.isAdmin), createdAt: u.createdAt, mode: "local", isGuest: Boolean(u.isGuest),
  };
}

export function profileToAuth(p: DbProfile, email: string): AuthUser {
  return {
    id: p.id, username: p.username, email, avatarColor: p.avatar_color || "#8B5CF6",
    isAdmin: p.is_admin, createdAt: p.created_at, mode: "supabase", isGuest: false,
  };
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
      if (!u) { setSbUser(null); setSbLoading(false); return; }
      const profile = await fetchProfile(u.id);
      if (cancelled) return;
      setSbUser(profile ? profileToAuth(profile, u.email || "") : {
        id: u.id,
        username: (u.user_metadata?.username as string) || u.email?.split("@")[0] || "Player",
        email: u.email || "", avatarColor: (u.user_metadata?.avatar_color as string) || "#8B5CF6",
        isAdmin: false, createdAt: u.created_at || new Date().toISOString(), mode: "supabase", isGuest: false,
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
    // No Supabase account? A guest session (localStorage) still lets the
    // user play the full local game — the engine runs in local mode.
    if (localSession?.isGuest) return { user: localUserToAuth(localSession), loading: false, mode: "local", signOut, refresh };
    return { user: null, loading: sbLoading, mode, signOut, refresh };
  }
  return { user: localSession ? localUserToAuth(localSession) : null, loading: false, mode, signOut, refresh };
}
