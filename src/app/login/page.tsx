"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import SignInCard from "@/components/SignInCard";
import { useAuth } from "@/lib/auth";

/** Login page: the same sign-in card as the navbar modal, with the email
 * form open by default so email login works immediately.
 *
 * Already signed in? Don't leave a signed-in user sitting on the sign-in
 * card — that is exactly the "login page keeps appearing on open" bug
 * (stale bookmark, browser restoring a /login tab, or a redirect race
 * landing here). Send them to the homepage with everything visible. */
export default function LoginPage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  useEffect(() => {
    if (!loading && user) router.replace("/");
  }, [router, user, loading]);
  if (loading || user) {
    return (
      <div className="mx-auto max-w-md px-4 py-16">
        <p className="text-sm text-muted text-center">Loading…</p>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <Link href="/" aria-label="Back to home" className="mb-6 inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-bold text-muted transition hover:bg-white/10 hover:text-white">
        <ArrowLeft size={16} /> Back to home
      </Link>
      <SignInCard defaultEmailOpen />
      <p className="text-xs text-muted text-center mt-4">Guests can play the full game, including rooms with friends. Log in to save XP, level up and keep win stats on the leaderboard.</p>
    </div>
  );
}
