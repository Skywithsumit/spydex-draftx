"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { getSupabase } from "@/lib/supabase";

/** OAuth return page: Supabase redirects here after Google / Apple sign-in.
 * PKCE flow (see getSupabase) returns a `code` query parameter, exchanged
 * for a session below. As a safety net, if there is no code but the
 * Supabase client already holds a session (implicit-flow tokens in the
 * URL hash), we go straight to the dashboard instead of wrongly telling
 * the user the sign-in failed. */
function CallbackInner() {
  const router = useRouter();
  const params = useSearchParams();
  const errParam = params.get("error_description") || params.get("error");
  const code = params.get("code");
  const sbAvailable = getSupabase() !== null;
  const [msg, setMsg] = useState(
    errParam ? `Sign-in failed: ${errParam}`
    : !sbAvailable ? "Supabase is not configured in this browser."
    : "Signing you in…",
  );
  useEffect(() => {
    if (errParam || !sbAvailable) return;
    const sb = getSupabase();
    if (!sb) return;
    if (code) {
      sb.auth.exchangeCodeForSession(code).then(({ error }) => {
        if (error) { setMsg(`Sign-in failed: ${error.message}`); return; }
        window.dispatchEvent(new Event("sdx-session"));
        router.push("/dashboard");
      });
      return;
    }
    sb.auth.getSession().then(({ data }) => {
      if (data.session) {
        window.dispatchEvent(new Event("sdx-session"));
        router.push("/dashboard");
      } else {
        setMsg("No sign-in code was returned. Please try again from the login screen.");
      }
    });
  }, [errParam, code, sbAvailable, router]);
  return (
    <div className="mx-auto max-w-md px-4 py-20 text-center">
      <h1 className="gaming-title text-2xl">Signing you in…</h1>
      <p className="text-sm text-[#A5A5BC] mt-3">{msg}</p>
      <Link href="/login" className="inline-block mt-6 text-sm font-bold text-[#A78BFA]">Back to login →</Link>
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-md px-4 py-20 text-center"><p className="text-sm text-[#A5A5BC]">Signing you in…</p></div>}>
      <CallbackInner />
    </Suspense>
  );
}
