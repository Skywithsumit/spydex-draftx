"use client";
import { useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import { z } from "zod";
import { ArrowLeft, Mail, X } from "lucide-react";
import { getUsers, saveUsers, setSession, uid, AVATAR_COLORS, clearGuestSession } from "@/lib/store";
import { playAsGuest } from "@/lib/auth";
import {
  getBackendMode, signInWithSupabase, signUpWithSupabase, signInWithOAuthProvider,
  resetPasswordWithSupabase, resendConfirmationEmail, friendlyAuthError,
} from "@/lib/supabase";

const loginSchema = z.object({ email: z.string().email("Enter a valid email"), password: z.string().min(1, "Enter your password") });
const signupSchema = z.object({
  username: z.string().min(3, "Username needs at least 3 characters").max(20),
  email: z.string().email("Enter a valid email"),
  password: z.string().min(6, "Password needs at least 6 characters"),
});

/** Google "G" mark (official four-colour version). */
function GoogleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z" />
    </svg>
  );
}

/** Apple mark. */
function AppleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.03 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.36-2.03-.266-3.235 1.091-4.61 1.091zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  );
}

function oauthErrorMessage(provider: string, raw: string): string {
  const m = raw.toLowerCase();
  if (m.includes("supabase-not-configured")) return `${provider} sign-in needs Supabase — this browser is in local demo mode.`;
  if (m.includes("not enabled") || m.includes("unsupported provider")) return `${provider} sign-in isn't switched on yet — add the ${provider} credentials in Supabase (Authentication → Providers → ${provider}), then try again.`;
  return friendlyAuthError(raw);
}

/** The sign-in card: Google / Apple / email / guest, like the reference
 * modal. Used standalone on /login and inside SignInModal from the navbar.
 *
 * onClose closes the card (in the modal: unwinds the history entry the
 * modal pushed — defect #11). onAuthComplete runs instead of onClose
 * when sign-in succeeds: the modal closes WITHOUT touching history,
 * because the router.replace("/") below replaces the modal's pushed
 * entry itself. Standalone (/login) both are undefined. */
export default function SignInCard({ onClose, onAuthComplete, defaultEmailOpen = false, prominentGuest = false }: { onClose?: () => void; onAuthComplete?: () => void; defaultEmailOpen?: boolean; prominentGuest?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const mode = getBackendMode();
  const [emailOpen, setEmailOpen] = useState(defaultEmailOpen);
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [form, setForm] = useState({ username: "", email: "", password: "" });
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState<"google" | "apple" | null>(null);
  const [showResend, setShowResend] = useState(false);

  const done = () => {
    clearGuestSession();
    window.dispatchEvent(new Event("sdx-session"));
    // Completing Play (login / sign-up) moves this tab into the main app.
    // Land on the homepage (FullHome) with all options + PLAY —
    // not the dashboard (Sumit 2026-12-09: after login, the home page
    // must show everything). Close the modal too: it lives in the
    // Navbar, which survives navigation, so without this it would stay
    // open over the new page.
    // Replace, not push (defect #11): a pushed "/" leaves /login (or
    // the modal's history entry) in the stack, so browser Back from
    // home lands on a page that bounces straight back home — Back
    // appears to do nothing. Skip the replace when already on "/":
    // the modal's close already unwound its pushed entry, and a
    // replace here would leave a duplicate "/" in the stack.
    (onAuthComplete ?? onClose)?.();
    if (pathname !== "/") router.replace("/");
  };

  const oauth = async (provider: "google" | "apple") => {
    const label = provider === "google" ? "Google" : "Apple";
    if (mode !== "supabase") { setErr(oauthErrorMessage(label, "supabase-not-configured")); return; }
    setOauthBusy(provider); setErr(""); setMsg("");
    const res = await signInWithOAuthProvider(provider);
    setOauthBusy(null);
    if (!res.ok) setErr(oauthErrorMessage(label, res.error || "Sign-in failed."));
    // On success the browser leaves for the provider and returns to /auth/callback.
  };

  const emailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authMode === "login") {
      const parsed = loginSchema.safeParse(form);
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
        done();
        return;
      }
      const user = getUsers().find((u) => u.email.toLowerCase() === form.email.toLowerCase() && u.password === form.password);
      setBusy(false);
      if (!user) { setErr("No matching account in this browser (local demo mode). Check your email/password or sign up."); return; }
      setSession(user); done();
      return;
    }
    const parsed = signupSchema.safeParse(form);
    if (!parsed.success) { setErr(parsed.error.issues[0].message); return; }
    setBusy(true); setErr(""); setMsg("");
    const avatarColor = AVATAR_COLORS[getUsers().length % AVATAR_COLORS.length];
    if (mode === "supabase") {
      const res = await signUpWithSupabase(form.email.trim(), form.password, form.username.trim(), avatarColor);
      setBusy(false);
      if (!res.ok) { setErr(friendlyAuthError(res.error || "Sign-up failed.")); return; }
      if (res.needsConfirmation) { setMsg("Account created — check your email to confirm it, then log in."); return; }
      done();
      return;
    }
    const users = getUsers();
    if (users.some((u) => u.email.toLowerCase() === form.email.toLowerCase())) { setBusy(false); setErr("An account with this email already exists (local demo mode)."); return; }
    if (users.some((u) => u.username.toLowerCase() === form.username.toLowerCase())) { setBusy(false); setErr("That username is taken."); return; }
    const user = { id: uid(), username: form.username.trim(), email: form.email.trim(), password: form.password, avatarColor, createdAt: new Date().toISOString() };
    users.push(user); saveUsers(users); setSession(user);
    setBusy(false);
    done();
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

  const guest = async () => {
    setBusy(true); setErr("");
    const res = await playAsGuest();
    setBusy(false);
    if (!res.ok) { setErr("Guest play is unavailable right now — please log in or try again."); return; }
    // Completing Play as Guest moves this tab into the main app — land
    // on the homepage (FullHome), not the dashboard, and close
    // the modal (it lives in the Navbar and would otherwise stay open
    // over the new page). Replace, not push (defect #11): see done().
    // Skip the replace when already on "/" — see done().
    (onAuthComplete ?? onClose)?.();
    if (pathname !== "/") router.replace("/");
  };

  return (
    <div className="glass-strong rounded-xl p-6 w-full max-w-md">
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Back to home" className="mb-4 inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-bold text-muted transition hover:bg-white/10 hover:text-white">
          <ArrowLeft size={16} /> Back
        </button>
      )}
      <div className="flex items-start justify-between gap-4">
        <h2 className="gaming-title text-2xl">SIGN IN OR SIGN UP</h2>
        {onClose && <button onClick={onClose} aria-label="Close sign-in" className="shrink-0 rounded-lg bg-white/10 hover:bg-white/20 p-2 transition"><X size={18} /></button>}
      </div>
      <p className="text-sm text-muted mt-2">One account keeps your XP, levels and leaderboard in sync — on every device.</p>
      {mode === "local" && (
        <p className="text-xs text-amber-300 bg-amber-400/10 border border-amber-400/30 rounded-lg px-3 py-2 mt-4">
          Local demo mode — Google and Apple sign-in need Supabase. Email accounts live only in this browser; use a throwaway password.
        </p>
      )}
      <div className="space-y-3 mt-5">
        <button type="button" onClick={() => void oauth("google")} disabled={busy || oauthBusy !== null} className="w-full flex items-center justify-center gap-3 rounded-xl bg-white text-ink py-3 font-bold hover:bg-gray-100 transition disabled:opacity-60">
          <GoogleMark /> {oauthBusy === "google" ? "Redirecting to Google…" : "Continue with Google"}
        </button>
        <button type="button" onClick={() => void oauth("apple")} disabled={busy || oauthBusy !== null} className="w-full flex items-center justify-center gap-3 rounded-xl bg-black text-white border border-white/20 py-3 font-bold hover:bg-[#1A1A1A] transition disabled:opacity-60">
          <AppleMark /> {oauthBusy === "apple" ? "Redirecting to Apple…" : "Continue with Apple"}
        </button>
        <button type="button" onClick={() => setEmailOpen(!emailOpen)} className="w-full flex items-center justify-center gap-3 rounded-xl border border-white/25 bg-transparent py-3 font-bold hover:bg-white/5 transition">
          <Mail size={18} /> Continue with email
        </button>
      </div>
      {emailOpen && (
        <form onSubmit={emailSubmit} className="mt-4 space-y-3">
          {authMode === "signup" && (
            <div><label className="text-sm font-bold">Username</label><input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} className="w-full mt-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2.5" placeholder="e.g. ShadowDrafter" /></div>
          )}
          <div><label className="text-sm font-bold">Email</label><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full mt-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2.5" placeholder="you@example.com" /></div>
          <div><label className="text-sm font-bold">Password</label><input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="w-full mt-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2.5" placeholder="Your password" /></div>
          {showResend && <button type="button" onClick={resend} disabled={busy} className="w-full text-sm font-bold bg-[#f2a0bc]/15 border border-[#f2a0bc]/40 text-pink rounded-lg py-2.5 disabled:opacity-50">Resend confirmation email</button>}
          <button disabled={busy} className="w-full gradient-bg rounded-lg py-3 font-black disabled:opacity-50">{busy ? (authMode === "login" ? "LOGGING IN…" : "CREATING…") : (authMode === "login" ? "LOG IN" : "SIGN UP")}</button>
          {authMode === "login" ? (
            <div className="flex items-center justify-between text-sm">
              <button type="button" onClick={reset} className="text-accent font-bold">Forgot password?</button>
              <button type="button" onClick={() => { setAuthMode("signup"); setErr(""); setMsg(""); }} className="text-accent font-bold">No account? Sign up</button>
            </div>
          ) : (
            <p className="text-sm text-muted text-center">Already have an account? <button type="button" onClick={() => { setAuthMode("login"); setErr(""); setMsg(""); }} className="text-accent font-bold">Log in</button></p>
          )}
        </form>
      )}
      {err && <p role="alert" className="text-sm text-danger mt-4">{err}</p>}
      {msg && <p className="text-sm text-success mt-4">{msg}</p>}
      {prominentGuest ? (
        <button type="button" onClick={guest} disabled={busy} className="gradient-bg mt-5 flex w-full items-center justify-center gap-2 rounded-xl py-3.5 font-black disabled:opacity-50">Continue as Guest</button>
      ) : (
        <button type="button" onClick={guest} disabled={busy} className="block mx-auto mt-5 text-sm font-black tracking-wide underline underline-offset-4 decoration-2 text-accent hover:text-white transition disabled:opacity-50">KEEP PLAYING AS A GUEST</button>
      )}
      <p className="text-xs text-muted text-center mt-4">By continuing you agree to the <Link href="/terms" className="underline text-lavender">Terms</Link> and <Link href="/privacy" className="underline text-lavender">Privacy Policy</Link>.</p>
    </div>
  );
}
