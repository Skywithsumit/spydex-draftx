import Link from "next/link";

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      <h1 className="gaming-title text-3xl">Privacy Policy</h1>
      <p className="text-sm text-[#A5A5BC] mt-2">Last updated: 8 December 2026</p>
      <div className="glass rounded-2xl p-6 mt-6 space-y-4 text-sm leading-relaxed text-[#D1D5DB]">
        <p><b className="text-white">What we store.</b> When you create an account we store your email address, username and game data (battles, XP, levels, achievements) in Supabase so your progress survives across devices. Guest players get an anonymous account with no email attached.</p>
        <p><b className="text-white">Google / Apple sign-in.</b> If you sign in with Google or Apple, that provider shares only the basic profile details needed to create your account (name and email). We never see your Google or Apple password.</p>
        <p><b className="text-white">What we do not do.</b> We do not sell your data, show third-party ads, or track you across other websites. There are no real-money payments on this site.</p>
        <p><b className="text-white">Your choices.</b> You can log out any time, and you can ask us to delete your account and game data by emailing <a href="mailto:spydexdraftx@gmail.com" className="text-[#A78BFA] font-bold">spydexdraftx@gmail.com</a>.</p>
        <p><b className="text-white">Contact.</b> Privacy questions: <a href="mailto:spydexdraftx@gmail.com" className="text-[#A78BFA] font-bold">spydexdraftx@gmail.com</a>.</p>
      </div>
      <Link href="/" className="inline-block mt-6 text-sm font-bold text-[#A78BFA]">← Back to home</Link>
    </div>
  );
}
