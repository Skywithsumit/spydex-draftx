"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { getUsers, saveUsers, setSession, uid, AVATAR_COLORS, clearGuestSession } from "@/lib/store";
import { getBackendMode, signUpWithSupabase, friendlyAuthError } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";

const schema = z.object({
  username: z.string().min(3, "Username needs at least 3 characters").max(20),
  email: z.string().email("Enter a valid email"),
  password: z.string().min(6, "Password needs at least 6 characters"),
});

export default function SignupPage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  // Already signed in? Don't leave a signed-in user sitting on the
  // sign-up form — same rule as /login (Sumit 2026-12-09: after login,
  // no login/signup option anywhere). Send them to the homepage.
  useEffect(() => {
    if (!loading && user) router.replace("/");
  }, [router, user, loading]);
  const mode = getBackendMode();
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ username: "", email: "", password: "" });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = schema.safeParse(form);
    if (!parsed.success) { setErr(parsed.error.issues[0].message); return; }
    setBusy(true); setErr(""); setMsg("");
    const avatarColor = AVATAR_COLORS[getUsers().length % AVATAR_COLORS.length];
    if (mode === "supabase") {
      const res = await signUpWithSupabase(form.email.trim(), form.password, form.username.trim(), avatarColor);
      setBusy(false);
      if (!res.ok) { setErr(friendlyAuthError(res.error || "Sign-up failed.")); return; }
      if (res.needsConfirmation) { setMsg("Account created — check your email to confirm it, then log in."); return; }
      clearGuestSession();
      window.dispatchEvent(new Event("sdx-session"));
      // New account: land on the homepage (FullHome) with all
      // options + PLAY — not the dashboard (Sumit 2026-12-09).
      // Replace, not push (defect #11): a pushed "/" leaves /signup
      // in the stack, and /signup bounces a signed-in user straight
      // back home — Back from home would appear to do nothing.
      router.replace("/");
      return;
    }
    const users = getUsers();
    if (users.some((u) => u.email.toLowerCase() === form.email.toLowerCase())) { setBusy(false); setErr("An account with this email already exists (local demo mode)."); return; }
    if (users.some((u) => u.username.toLowerCase() === form.username.toLowerCase())) { setBusy(false); setErr("That username is taken."); return; }
    const user = { id: uid(), username: form.username.trim(), email: form.email.trim(), password: form.password, avatarColor, createdAt: new Date().toISOString() };
    users.push(user); saveUsers(users); setSession(user);
    setBusy(false);
    window.dispatchEvent(new Event("sdx-session"));
    // New account: land on the homepage (FullHome) — not the
    // dashboard (Sumit 2026-12-09). Replace, not push (defect #11):
    // see the Supabase branch above.
    router.replace("/");
  };
  if (loading || user) {
    return (
      <div className="mx-auto max-w-md px-4 py-16">
        <p className="text-sm text-muted text-center">Loading…</p>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-2xl px-4 py-16">
      <Link href="/" aria-label="Back to home" className="mb-6 inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-bold text-muted transition hover:bg-white/10 hover:text-white">
        <ArrowLeft size={16} /> Back to home
      </Link>
      <h1 className="text-3xl font-black">Create your <span className="gradient-text">account</span></h1>
      <p className="text-muted mt-2 text-sm">
        {mode === "supabase"
          ? "Free forever. Your account is a real Supabase Auth account — password hashed server-side, session persists across devices."
          : "Free forever. Local demo mode stores your account in this browser until Supabase is connected."}
      </p>
      <p className="text-xs text-accent bg-[#f2a0bc]/10 border border-[#f2a0bc]/30 rounded-lg px-3 py-2 mt-4">
        An account saves your XP, levels and win stats, and puts you on the leaderboard. Guests can play too — but their progress stays in their browser only.
      </p>
      {mode === "local" && (
        <p className="text-xs text-amber-300 bg-amber-400/10 border border-amber-400/30 rounded-lg px-3 py-2 mt-4">
          Local demo mode — passwords are stored in plain text in this browser. Use a throwaway password, never a real one. Connect Supabase for real accounts.
        </p>
      )}
      <form onSubmit={submit} className="glass rounded-2xl p-6 mt-6 space-y-4">
        <div><label className="text-sm font-bold">Username</label><input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} className="w-full mt-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2.5" placeholder="e.g. ShadowDrafter" /></div>
        <div><label className="text-sm font-bold">Email</label><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full mt-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2.5" placeholder="you@example.com" /></div>
        <div><label className="text-sm font-bold">Password</label><input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="w-full mt-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2.5" placeholder="At least 6 characters" /></div>
        {err && <p className="text-sm text-[#fecaca]">{err}</p>}
        {msg && <p className="text-sm text-[#86efac]">{msg}</p>}
        <button disabled={busy} className="w-full gradient-bg rounded-lg py-3 font-black disabled:opacity-50">{busy ? "CREATING…" : "SIGN UP"}</button>
        <p className="text-sm text-muted text-center">Already have an account? <Link href="/login" className="text-accent font-bold">Log in</Link></p>
      </form>
    </div>
  );
}
