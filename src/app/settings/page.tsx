"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Dices, LogOut, Palette, Settings as SettingsIcon, Shield, UserRound } from "lucide-react";
import { getSession, getUsers, saveUsers, setSession, isAdmin, setAdmin, AVATAR_COLORS, useBrowserValue, type User } from "@/lib/store";
import { isSupabaseConfigured, getSupabase, updateProfile } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { THEMES, usePreferences, setTheme, resetTheme, setPetals, setReduceEffects, setSound, setAnimQuality, setSfxVolume, setMusicVolume, setMusic, type AnimQuality } from "@/lib/preferences";
import { getTheme, themeMatchesFilter, type ThemeFilter } from "@/lib/themes";
import { applySoundVolumes } from "@/lib/sound";
import UserAvatar from "@/components/UserAvatar";
import AvatarUploader from "@/components/AvatarUploader";

// SPYDEX's own display-name word lists (adjective + noun), in the spirit of
// "Sleepy Hunter" — generated locally, saved through the normal save flow.
const NAME_ADJ = ["Sleepy", "Brave", "Cosmic", "Silent", "Golden", "Lucky", "Shadow", "Stormy", "Mystic", "Rapid", "Fierce", "Happy", "Iron", "Neon", "Clever", "Wild", "Calm", "Thunder", "Crystal", "Ember"];
const NAME_NOUN = ["Hunter", "Ronin", "Sage", "Titan", "Fox", "Wolf", "Dragon", "Samurai", "Ninja", "Legend", "Knight", "Phoenix", "Falcon", "Warden", "Blader", "Sorcerer", "Ranger", "Guardian", "Striker", "Monarch"];
function randomName(except = ""): string {
  let n = "";
  do {
    n = `${NAME_ADJ[Math.floor(Math.random() * NAME_ADJ.length)]} ${NAME_NOUN[Math.floor(Math.random() * NAME_NOUN.length)]}`;
  } while (n === except);
  return n;
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <h2 className="text-xs font-black tracking-[0.3em] text-muted mt-8 mb-3">{children}</h2>;
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-7 w-12 shrink-0 rounded-full transition ${checked ? "bg-primary" : "bg-white/15"}`}
    >
      <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`} />
    </button>
  );
}

export default function SettingsPage() {
  const router = useRouter();
  const { user: authUser, loading, mode, signOut } = useAuth();
  const sessionUser: User | null = useBrowserValue("session", () => getSession(), null);
  const prefs = usePreferences();
  const [name, setName] = useState("");
  const [color, setColor] = useState(AVATAR_COLORS[0]);
  const [admin, setAdminFlag] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [themeFilter, setThemeFilter] = useState<ThemeFilter>("all");
  // Sync the form once the session arrives (adjusting state during render).
  const [prevSessionId, setPrevSessionId] = useState<string | null>(null);
  const user = mode === "supabase" ? authUser : sessionUser;
  if (user && prevSessionId !== user.id) {
    setPrevSessionId(user.id);
    setName(user.username);
    setColor(user.avatarColor);
    if (mode === "local") setAdminFlag(isAdmin());
  }
  if (loading) return <p className="text-center py-20 text-muted">Loading…</p>;

  const save = async () => {
    setErr(""); setMsg("");
    if (!user) return;
    if (mode === "supabase") {
      const ok = await updateProfile(user.id, { username: name.trim() || user.username, avatar_color: color });
      if (!ok) { setErr("Could not save settings — check your connection and try again."); return; }
      if (newPassword) {
        const sb = getSupabase();
        if (newPassword.length < 6) { setErr("New password needs at least 6 characters."); return; }
        const { error } = await (sb?.auth.updateUser({ password: newPassword }) ?? { error: new Error("not configured") });
        if (error) { setErr(error.message); return; }
        setNewPassword("");
      }
      setMsg("Settings saved to your Supabase profile.");
      return;
    }
    // Local demo mode: profile lives in localStorage.
    const local = sessionUser!;
    const users = getUsers(); const i = users.findIndex((u) => u.id === local.id);
    const updated: User = { ...local, username: name.trim() || local.username, avatarColor: color };
    if (i >= 0) { users[i] = updated; saveUsers(users); }
    setSession(updated); setAdmin(admin); setMsg("Settings saved (local demo mode)."); window.dispatchEvent(new Event("sdx-session"));
  };

  const lookSection = (
    <>
      <SectionLabel>LOOK</SectionLabel>
      <p className="text-sm text-muted -mt-1 mb-3">Pick a theme — it applies instantly across the whole site and is saved on this device.</p>
      <div className="flex flex-wrap gap-2 mb-3" role="group" aria-label="Theme filters">
        {(["all", "light", "dark", "animated"] as ThemeFilter[]).map((f) => (
          <button key={f} type="button" onClick={() => setThemeFilter(f)} aria-pressed={themeFilter === f}
            className={`rounded-full px-3.5 py-1.5 text-sm font-bold capitalize ${themeFilter === f ? "gradient-bg" : "bg-white/10 hover:bg-white/15"}`}>
            {f}
          </button>
        ))}
        <button type="button" onClick={resetTheme} className="rounded-full px-3.5 py-1.5 text-sm font-bold bg-white/10 hover:bg-white/15 ml-auto">
          Reset to default
        </button>
      </div>
      {/* Theme cards: 2 columns on mobile, 3 on desktop. Each card IS its
          miniature preview — rendered in the theme's own background, text
          and border colours, with the 3 spec swatches (background /
          accent / secondary), name and description, as in the reference.
          Selected: accent border + checkmark. */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3" role="listbox" aria-label="Themes">
        {THEMES.filter((t) => themeMatchesFilter(t, themeFilter)).map((t) => {
          const selected = prefs.theme === t.id;
          return (
            <button key={t.id} type="button" role="option" aria-selected={selected} data-theme-id={t.id}
              onClick={() => setTheme(t.id)}
              className="relative rounded-3xl p-4 text-left transition hover:-translate-y-0.5"
              style={{ background: t.tokens.bg, color: t.tokens.text, border: `2px solid ${selected ? t.tokens.primary : t.tokens.border}` }}>
              <span className="flex gap-1.5">
                {t.dots.map((d) => <span key={d} className="w-6 h-6 rounded-full ring-1 ring-black/10" style={{ background: d }} />)}
              </span>
              <span className="block font-black text-lg leading-tight mt-3">
                {t.name}
                {t.id === "draftparty" && <span className="ml-2 align-middle text-[10px] font-black tracking-wider rounded-full px-2 py-0.5" style={{ background: t.tokens.primary, color: t.tokens.onPrimary }}>DEFAULT</span>}
              </span>
              <span className="block text-xs mt-1.5 leading-snug" style={{ color: t.tokens.muted }}>{t.desc}</span>
              {selected && (
                <span className="absolute top-3 right-3 w-6 h-6 rounded-full grid place-items-center" style={{ background: t.tokens.primary, color: t.tokens.onPrimary }} aria-label="Selected theme">
                  <Check size={15} strokeWidth={3.5} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      <p className="text-xs text-muted mt-2">Current theme: <b>{getTheme(prefs.theme).name}</b> — the look is the same across the whole site.</p>
    </>
  );

  const effectsSection = (
    <>
      <SectionLabel>EFFECTS</SectionLabel>
      <div className="glass rounded-2xl divide-y divide-white/5">
        <div className="flex items-center gap-4 p-5">
          <div className="flex-1">
            <p className="font-bold">Sound effects</p>
            <p className="text-sm text-muted">Synthesised pops, bids, win fanfares and battle sounds in auctions and battles. On by default — no audio files, nothing auto-plays.</p>
          </div>
          <Toggle checked={prefs.sound} onChange={setSound} label="Sound effects" />
        </div>
        <div className="flex items-center gap-4 p-5">
          <div className="flex-1">
            <label className="font-bold" htmlFor="settings-sfx-vol">Effects volume — {prefs.sfxVol}%</label>
            <p className="text-sm text-muted">How loud the sound effects play. Applies immediately.</p>
          </div>
          <input id="settings-sfx-vol" aria-label="Effects volume" type="range" min={0} max={100} value={prefs.sfxVol}
            onChange={(e) => { setSfxVolume(Number(e.target.value)); applySoundVolumes(); }} className="w-32 accent-primary" />
        </div>
        <div className="flex items-center gap-4 p-5">
          <div className="flex-1">
            <p className="font-bold">Battle music</p>
            <p className="text-sm text-muted">A quiet synthesised ambient pad that plays only on the battle page, only after you tap or press a key. Off by default.</p>
          </div>
          <Toggle checked={prefs.music} onChange={setMusic} label="Battle music" />
        </div>
        <div className="flex items-center gap-4 p-5">
          <div className="flex-1">
            <label className="font-bold" htmlFor="settings-music-vol">Music volume — {prefs.musicVol}%</label>
            <p className="text-sm text-muted">How loud the battle music pad plays. Applies immediately.</p>
          </div>
          <input id="settings-music-vol" aria-label="Music volume" type="range" min={0} max={100} value={prefs.musicVol}
            onChange={(e) => { setMusicVolume(Number(e.target.value)); applySoundVolumes(); }} className="w-32 accent-primary" />
        </div>
        <div className="flex items-center gap-4 p-5">
          <div className="flex-1">
            <p className="font-bold">Battle animation quality</p>
            <p className="text-sm text-muted">High: particles, shake, streaks and lightning. Medium: fewer particles, no shake. Low: static pops only, shorter transitions.</p>
          </div>
          <div className="flex gap-1.5 shrink-0" role="group" aria-label="Battle animation quality">
            {(["low", "medium", "high"] as AnimQuality[]).map((q) => (
              <button key={q} type="button" onClick={() => setAnimQuality(q)} aria-pressed={prefs.quality === q}
                className={`rounded-lg px-3 py-2 text-sm font-bold capitalize ${prefs.quality === q ? "gradient-bg" : "bg-white/10 hover:bg-white/15"}`}>
                {q}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-4 p-5">
          <div className="flex-1">
            <p className="font-bold">Sakura petals</p>
            <p className="text-sm text-muted">Falling petals and animated theme backgrounds across the site.</p>
            {prefs.reduce && <p className="text-xs text-amber-300 mt-1">Paused while Reduce effects is on.</p>}
          </div>
          <Toggle checked={prefs.petals} onChange={setPetals} label="Sakura petals" />
        </div>
        <div className="flex items-center gap-4 p-5">
          <div className="flex-1">
            <p className="font-bold">Reduce effects</p>
            <p className="text-sm text-muted">Calmer motion, no petals or flashing animations. Follows your device setting until you change it here.</p>
          </div>
          <Toggle checked={prefs.reduce} onChange={setReduceEffects} label="Reduce effects" />
        </div>
      </div>
    </>
  );

  // Logged out: look + effects still work (they are device settings), and
  // Account points at the real sign-in. Name / security need an account.
  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-10">
        <h1 className="text-3xl font-black flex items-center gap-2"><SettingsIcon className="text-pink-deep" /> Settings</h1>
        <SectionLabel>ACCOUNT</SectionLabel>
        <div className="glass rounded-2xl p-6">
          <p className="font-bold">Sign in to keep your progress on every device.</p>
          <p className="text-sm text-muted mt-1">Your XP, levels and achievements are saved to your account. Guests can still play — but guest progress is not saved.</p>
          <Link href="/login" className="gradient-bg rounded-lg px-6 py-2.5 font-bold inline-block mt-4">Log in / Sign up</Link>
          <p className="text-xs text-muted mt-3">Email, Google, or play as a guest — no birth year needed. <Link href="/privacy" className="underline">Privacy</Link> · <Link href="/terms" className="underline">Terms</Link></p>
        </div>
        {lookSection}
        {effectsSection}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-3xl font-black flex items-center gap-2"><SettingsIcon className="text-pink-deep" /> Settings</h1>

      <SectionLabel>ACCOUNT</SectionLabel>
      <div className="glass rounded-2xl p-6">
        <div className="flex items-center gap-3">
          <UserAvatar name={user.username} color={user.avatarColor} avatarUrl={user.avatarUrl} size={48} />
          <div className="min-w-0">
            <p className="font-bold truncate">{user.username}</p>
            <p className="text-sm text-muted truncate">
              {mode === "supabase" ? (user.isGuest ? "Guest — anonymous Supabase account" : `Supabase account${user.email ? ` · ${user.email}` : ""}`) : "Local demo account"}
              {user.isGuest && <span className="ml-2 text-caption font-black bg-amber-400/15 text-amber-300 rounded-full px-2 py-0.5">GUEST</span>}
              {user.isAdmin && <span className="ml-2 text-caption font-black bg-green-400/15 text-green-300 rounded-full px-2 py-0.5">ADMIN</span>}
            </p>
          </div>
        </div>
        {!user.isGuest && <AvatarUploader />}
        <div className="flex flex-wrap gap-3 mt-4">
          <Link href="/dashboard" className="glass rounded-lg px-4 py-2 text-sm font-bold">Go to dashboard</Link>
          <button onClick={async () => { await signOut(); router.push("/"); }} className="glass rounded-lg px-4 py-2 text-sm font-bold flex items-center gap-2"><LogOut size={15} /> Log out</button>
        </div>
        {mode === "supabase" && user.isAdmin && <p className="text-sm text-success mt-3">Admin — your role comes from profiles.is_admin in the database.</p>}
      </div>

      <SectionLabel>YOUR NAME</SectionLabel>
      <div className="glass rounded-2xl p-6">
        <label className="text-sm font-bold flex items-center gap-2"><UserRound size={15} className="text-accent" /> Display name</label>
        <div className="flex gap-3 mt-2">
          <input value={name} onChange={(e) => setName(e.target.value)} className="min-w-0 flex-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2.5" placeholder="Your display name" />
          <button onClick={() => setName(randomName(name))} className="glass rounded-lg px-4 py-2.5 font-bold flex items-center gap-2 shrink-0" title="Generate a random name" aria-label="Shuffle name"><Dices size={18} /> Shuffle</button>
        </div>
        <p className="text-xs text-muted mt-2">Shown on the leaderboard and in rooms. Press Save settings below to keep it.</p>
        <div className="mt-4">
          <label className="text-sm font-bold flex items-center gap-2"><Palette size={15} className="text-pink-deep" /> Avatar colour</label>
          <div className="flex gap-2 mt-2">{AVATAR_COLORS.map((c) => <button key={c} onClick={() => setColor(c)} className={`w-9 h-9 rounded-full ${color === c ? "ring-2 ring-white" : ""}`} style={{ background: c }} aria-label={c} />)}</div>
        </div>
      </div>

      {lookSection}
      {effectsSection}

      <SectionLabel>SECURITY</SectionLabel>
      <div className="glass rounded-2xl p-6 space-y-5">
        {mode === "supabase" ? (
          <div>
            <label className="text-sm font-bold flex items-center gap-2"><Shield size={15} className="text-secondary" /> New password (optional)</label>
            <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full mt-2 bg-white/5 border border-white/10 rounded-lg px-3 py-2.5" placeholder="Leave blank to keep your current password" />
            <p className="text-xs text-muted mt-1">Changed via Supabase Auth — hashed server-side, never stored in this app.</p>
          </div>
        ) : (
          <>
            <div><label className="text-sm font-bold">Favourite anime</label><input value={(sessionUser as User | null)?.favouriteAnime || ""} onChange={(e) => { const u = { ...(sessionUser as User), favouriteAnime: e.target.value }; setSession(u); }} className="w-full mt-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2.5" placeholder="e.g. Naruto" /></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={admin} onChange={(e) => setAdminFlag(e.target.checked)} className="accent-primary" /> Enable local admin (demo only — real admin roles need Supabase RLS)</label>
          </>
        )}
        {err && <p className="text-sm text-danger" role="alert">{err}</p>}
        {msg && <p className="text-sm text-success">{msg}</p>}
        <div className="flex gap-3">
          <button onClick={save} className="gradient-bg rounded-lg px-6 py-2.5 font-bold">Save settings</button>
          <button onClick={async () => { await signOut(); router.push("/"); }} className="glass rounded-lg px-6 py-2.5 font-bold">Log out</button>
        </div>
      </div>

      <div className="glass rounded-2xl p-6 mt-4 text-sm">
        <h2 className="font-black">Connection status</h2>
        <p className="text-muted mt-2">Mode: <b className={mode === "supabase" ? "text-success" : "text-amber-300"}>{mode === "supabase" ? "Supabase — real accounts, realtime multiplayer" : "Local demo mode"}</b>. Supabase: <b className={isSupabaseConfigured() ? "text-success" : "text-amber-300"}>{isSupabaseConfigured() ? "Configured (env vars present)" : "Not configured — running in local mode"}</b>. {isSupabaseConfigured() ? "" : "Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local after running the migrations in supabase/migrations/ (see README). Password reset and cross-device realtime multiplayer need Supabase."}</p>
      </div>
    </div>
  );
}
