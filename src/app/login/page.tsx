"use client";
import SignInCard from "@/components/SignInCard";

/** Login page: the same sign-in card as the navbar modal, with the email
 * form open by default so email login works immediately. */
export default function LoginPage() {
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <SignInCard defaultEmailOpen />
      <p className="text-xs text-[#A5A5BC] text-center mt-4">Guests can play the full game, including rooms with friends. Log in to save XP, level up and keep win stats on the leaderboard.</p>
    </div>
  );
}
