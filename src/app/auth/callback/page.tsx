"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { getSupabase } from "@/lib/supabase";

/** OAuth return page: Supabase redirects here after Google / Apple sign-in.
 *
 * Do NOT call exchangeCodeForSession here. The Supabase client exchanges
 * the PKCE code from the URL automatically on load (detectSessionInUrl):
 * calling it again manually fails with "PKCE code verifier not found in
 * storage", because the first exchange already consumed the verifier —
 * and it shows that error even though the sign-in actually succeeded.
 * So this page only waits for the session: getSession() triggers the
 * automatic exchange, and onAuthStateChange catches the SIGNED_IN event. */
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
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.dispatchEvent(new Event("sdx-session"));
      router.push("/dashboard");
    };
    // Triggers the automatic code exchange (if a code is in the URL) and
    // returns the session once it is established.
    sb.auth.getSession().then(({ data }) => {
      if (data.session) finish();
      else if (!code) setMsg("No sign-in code was returned. Please try again from the login screen.");
      else setMsg("Sign-in failed — the login link may have expired. Please try again from the login screen.");
    });
    const { data: sub } = sb.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && session) finish();
    });
    return () => sub.subscription.unsubscribe();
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
