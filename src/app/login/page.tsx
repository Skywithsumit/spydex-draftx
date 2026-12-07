"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { z } from "zod";
import { getUsers, setSession, clearGuestSession } from "@/lib/store";
import { playAsGuest } from "@/lib/auth";
import { getBackendMode, signInWithSupabase, resetPasswordWithSupabase, resendConfirmationEmail, friendlyAuthError } from "@/lib/supabase";

const schema = z.object({ email: z.string().email("Enter a valid email"), password: z.string().min(1, "Enter your password") });

export default function LoginPage() {
  const router = useRouter();
  const mode = getBackendMode();
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [showResend, setShowResend] = useState(false);
  const [form, setForm] = useState({ email: "", password: "" });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = schema.safeParse(form);
    if (!parsed.success) { setErr(parsed.error.issues[0].message); return; }
    setBusy(true); setErr(""); setMsg(""); setShowResend(false);
    if (mode === "supabase") {
      const res = await signInWithSupabase(form.email.trim(), form.password);
      setBusy(false);
      if (!res.ok) {
        const friendly = friendlyAuthError(res.error || "Login failed.");
        setErr(friendly);
        if (friendly.startsWith("Please confirm your email")) setShowResend(true);
        return;
      }
      window.dispatchEvent(new Event("sdx-session"));
      clearGuestSession();
      router.push("/dashboard");
      return;
    }
    const user = getUsers().find((u) => u.email.toLowerCase() === form.email.toLowerCase() && u.password === form.password);
    setBusy(false);
    if (!user) { setErr("No matching account in this browser (local demo mode). Check your email/password or sign up."); return; }
    setSession(user); window.dispatchEvent(new Event("sdx-session")); router.push("/dashboard");
  };
  const reset = async () => {
    if (mode !== "supabase") { setErr("Password reset needs Supabase Auth — connect Supabase first (see README)."); return; }
    if (!form.email.includes("@")) { setErr("Enter your email above first, then reset your password."); return; }
    const res = await resetPasswordWithSupabase(form.email.trim());
    if (!res.ok) setErr(friendlyAuthError(res.error || "Could not send the reset email."));
    else setMsg("Reset email sent — check your inbox (and spam).");
  };
  const resend = async () => {
    if (!form.email.includes("@")) { setErr("Enter your email above first, then resend the confirmation."); return; }
    setBusy(true); setErr(""); setMsg("");
    const res = await resendConfirmationEmail(form.email.trim());
    setBusy(false);
    if (!res.ok) setErr(friendlyAuthError(res.error || "Could not re-send the confirmation email."));
    else { setMsg("Confirmation email re-sent — check your inbox (and spam), click the link, then log in."); setShowResend(false); }
  };
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <h1 className="text-3xl font-black">Welcome <span className="gradient-text">back</span></h1>
      <p className="text-[#9CA3AF] mt-2 text-sm">
        {mode === "supabase" ? "Log in to your real SPYDEX DRAFTX account (Supabase Auth)." : "Log in to your local SPYDEX DRAFTX account."}
      </p>
      {mode === "local" && (
        <p className="text-xs text-amber-300 bg-amber-400/10 border border-amber-400/30 rounded-lg px-3 py-2 mt-4">
          Local demo mode — accounts live only in this browser and passwords are stored in plain text here. Use a throwaway password. Connect Supabase for real accounts.
        </p>
      )}
      <form onSubmit={submit} className="glass rounded-2xl p-6 mt-6 space-y-4">
        <div><label className="text-sm font-bold">Email</label><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full mt-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2.5" placeholder="you@example.com" /></div>
        <div><label className="text-sm font-bold">Password</label><input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="w-full mt-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2.5" placeholder="Your password" /></div>
        {err && <p className="text-sm text-red-400">{err}</p>}
        {msg && <p className="text-sm text-green-400">{msg}</p>}
        {showResend && <button type="button" onClick={resend} disabled={busy} className="w-full text-sm font-bold bg-[#EC4899]/15 border border-[#EC4899]/40 text-[#F9A8D4] rounded-lg py-2.5 disabled:opacity-50">Resend confirmation email</button>}
        <button disabled={busy} className="w-full gradient-bg rounded-lg py-3 font-black disabled:opacity-50">{busy ? "LOGGING IN…" : "LOG IN"}</button>
        <button type="button" onClick={reset} className="w-full text-sm text-[#A78BFA] font-bold">Forgot password?</button>
        <p className="text-sm text-[#9CA3AF] text-center">No account yet? <Link href="/signup" className="text-[#A78BFA] font-bold">Sign up</Link></p>
        <div className="flex items-center gap-3 pt-1"><span className="flex-1 h-px bg-white/10" /><span className="text-xs text-[#9CA3AF]">or</span><span className="flex-1 h-px bg-white/10" /></div>
        <button type="button" onClick={async () => { const res = await playAsGuest(); if (!res.ok) setErr("Guest play is unavailable right now — please log in or try again."); else router.push("/dashboard"); }} className="w-full rounded-lg py-3 font-bold bg-white/10 border border-white/15 hover:bg-white/15">Play as Guest — no account needed</button>
        <p className="text-xs text-[#9CA3AF] text-center">Guests can play the full game, including rooms with friends. Log in to save XP, level up and keep win stats on the leaderboard.</p>
      </form>
    </div>
  );
}
