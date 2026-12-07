"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { getSession, getUsers, saveUsers, setSession, isAdmin, setAdmin, AVATAR_COLORS, useBrowserValue, type User } from "@/lib/store";
import { isSupabaseConfigured, getSupabase, updateProfile } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";

export default function SettingsPage() {
  const router = useRouter();
  const { user: authUser, loading, mode, signOut } = useAuth();
  const sessionUser: User | null = useBrowserValue("session", () => getSession(), null);
  const [name, setName] = useState("");
  const [color, setColor] = useState(AVATAR_COLORS[0]);
  const [admin, setAdminFlag] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  // Sync the form once the session arrives (adjusting state during render).
  const [prevSessionId, setPrevSessionId] = useState<string | null>(null);
  const user = mode === "supabase" ? authUser : sessionUser;
  if (user && prevSessionId !== user.id) {
    setPrevSessionId(user.id);
    setName(user.username);
    setColor(user.avatarColor);
    if (mode === "local") setAdminFlag(isAdmin());
  }
  if (!loading && !user) return <p className="text-center py-20 text-[#9CA3AF]">Redirecting to login… <a href="/login" className="text-[#A78BFA] font-bold">Log in →</a></p>;
  if (!user) return <p className="text-center py-20 text-[#9CA3AF]">Loading…</p>;

  const save = async () => {
    setErr(""); setMsg("");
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

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-3xl font-black">Settings</h1>
      <div className="glass rounded-2xl p-6 mt-6 space-y-5">
        <div><label className="text-sm font-bold">Username</label><input value={name} onChange={(e) => setName(e.target.value)} className="w-full mt-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2.5" /></div>
        <div><label className="text-sm font-bold">Avatar colour</label><div className="flex gap-2 mt-2">{AVATAR_COLORS.map((c) => <button key={c} onClick={() => setColor(c)} className={`w-9 h-9 rounded-full ${color === c ? "ring-2 ring-white" : ""}`} style={{ background: c }} aria-label={c} />)}</div></div>
        {mode === "supabase" ? (
          <div>
            <label className="text-sm font-bold">New password (optional)</label>
            <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full mt-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2.5" placeholder="Leave blank to keep your current password" />
            <p className="text-xs text-[#9CA3AF] mt-1">Changed via Supabase Auth — hashed server-side, never stored in this app.</p>
          </div>
        ) : (
          <>
            <div><label className="text-sm font-bold">Favourite anime</label><input value={(sessionUser as User | null)?.favouriteAnime || ""} onChange={(e) => { const u = { ...(sessionUser as User), favouriteAnime: e.target.value }; setSession(u); }} className="w-full mt-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2.5" placeholder="e.g. Naruto" /></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={admin} onChange={(e) => setAdminFlag(e.target.checked)} className="accent-[#8B5CF6]" /> Enable local admin (demo only — real admin roles need Supabase RLS)</label>
          </>
        )}
        {mode === "supabase" && user.isAdmin && <p className="text-sm text-green-400">Admin — your role comes from profiles.is_admin in the database.</p>}
        {err && <p className="text-sm text-red-400">{err}</p>}
        {msg && <p className="text-sm text-green-400">{msg}</p>}
        <div className="flex gap-3">
          <button onClick={save} className="gradient-bg rounded-lg px-6 py-2.5 font-bold">Save settings</button>
          <button onClick={async () => { await signOut(); router.push("/"); }} className="glass rounded-lg px-6 py-2.5 font-bold">Log out</button>
        </div>
      </div>
      <div className="glass rounded-2xl p-6 mt-4 text-sm">
        <h2 className="font-black">Connection status</h2>
        <p className="text-[#9CA3AF] mt-2">Mode: <b className={mode === "supabase" ? "text-green-400" : "text-amber-300"}>{mode === "supabase" ? "Supabase — real accounts, realtime multiplayer" : "Local demo mode"}</b>. Supabase: <b className={isSupabaseConfigured() ? "text-green-400" : "text-amber-300"}>{isSupabaseConfigured() ? "Configured (env vars present)" : "Not configured — running in local mode"}</b>. {isSupabaseConfigured() ? "" : "Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local after running the migrations in supabase/migrations/ (see README). Password reset and cross-device realtime multiplayer need Supabase."}</p>
      </div>
    </div>
  );
}
