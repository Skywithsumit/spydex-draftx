"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getSession, genRoomCode, upsertRoom, useBrowserValue, type Room, type User } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { createRoomInDb } from "@/lib/supabase";
import { UNIVERSES } from "@/lib/data";

export default function CreatePage() {
  const router = useRouter();
  const { user: authUser, loading, mode } = useAuth();
  const localUser: User | null = useBrowserValue("session", () => getSession(), null);
  const user = useMemo(
    () => (mode === "supabase" ? authUser : localUser ? { id: localUser.id, username: localUser.username } : null),
    [mode, authUser, localUser],
  );
  const [form, setForm] = useState({ name: "", mode: "draft" as Room["mode"], universe: "all", teamSize: 3, playerLimit: 2, timerSec: 60, isPublic: true });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  // Redirect when definitely logged out. Local mode: getSession() reads
  // localStorage directly, so this is correct on mount (useBrowserValue is
  // still null pre-hydration — do NOT redirect on `!user` alone here, or
  // a logged-in local user would be bounced to /login before hydration).
  useEffect(() => {
    if (mode === "supabase") { if (!loading && !authUser) router.push("/login"); }
    else if (typeof window !== "undefined" && !getSession()) router.push("/login");
  }, [router, mode, loading, authUser]);
  if (!user) return <p className="text-center py-20 text-[#9CA3AF]">Redirecting to login…</p>;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(""); setBusy(true);
    const code = genRoomCode();
    const name = form.name.trim() || `${user.username}'s Battle`;
    if (mode === "supabase") {
      const res = await createRoomInDb({ code, name, hostId: user.id, mode: form.mode, universe: form.universe, teamSize: form.teamSize, playerLimit: form.playerLimit, timerSec: form.timerSec, isPublic: form.isPublic });
      setBusy(false);
      if (!res.ok) { setErr(res.error || "Could not create the room in Supabase."); return; }
      router.push(`/room/${code}`);
      return;
    }
    const room: Room = { code, name, hostId: user.id, hostName: user.username, mode: form.mode, universe: form.universe, teamSize: form.teamSize, rounds: form.teamSize, timerSec: form.timerSec, playerLimit: form.playerLimit, isPublic: form.isPublic, status: "lobby", players: [{ id: user.id, name: user.username }], draft: null, createdAt: new Date().toISOString() };
    upsertRoom(room); setBusy(false); router.push(`/room/${code}`);
  };
  const field = "w-full mt-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2.5";
  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      <h1 className="text-3xl font-black">Create <span className="gradient-text">Battle Room</span></h1>
      <p className="text-[#9CA3AF] mt-2 text-sm">Set up your draft, share the room code, and battle. 2–8 players.</p>
      {mode === "supabase" && <p className="text-xs text-green-300 bg-green-400/10 border border-green-400/30 rounded-lg px-3 py-2 mt-4">Supabase mode — this room is created in the database and visible to other players in realtime.</p>}
      {mode === "local" && <p className="text-xs text-amber-300 bg-amber-400/10 border border-amber-400/30 rounded-lg px-3 py-2 mt-4">Local demo mode — rooms live only in this browser. Connect Supabase for cross-device rooms.</p>}
      <form onSubmit={submit} className="glass rounded-2xl p-6 mt-6 space-y-4">
        <div><label className="text-sm font-bold">Room name</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={field} placeholder={`${user.username}'s Battle`} /></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div><label className="text-sm font-bold">Game mode</label><select value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value as Room["mode"] })} className={field}><option value="draft">Anime Power Draft</option><option value="1v1">1v1 Character Battle</option><option value="team">Team vs Team</option></select></div>
          <div><label className="text-sm font-bold">Anime universe</label><select value={form.universe} onChange={(e) => setForm({ ...form, universe: e.target.value })} className={field}><option value="all">All Universes (Multiverse)</option>{UNIVERSES.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
          <div><label className="text-sm font-bold">Team size (draft rounds): {form.teamSize}</label><input type="range" min={1} max={5} value={form.teamSize} onChange={(e) => setForm({ ...form, teamSize: Number(e.target.value) })} className="w-full accent-[#8B5CF6]" /></div>
          <div><label className="text-sm font-bold">Player limit: {form.playerLimit}</label><input type="range" min={2} max={8} value={form.playerLimit} onChange={(e) => setForm({ ...form, playerLimit: Number(e.target.value) })} className="w-full accent-[#8B5CF6]" /></div>
          <div><label className="text-sm font-bold">Turn timer (seconds)</label><select value={form.timerSec} onChange={(e) => setForm({ ...form, timerSec: Number(e.target.value) })} className={field}><option value={30}>30s</option><option value={60}>60s</option><option value={90}>90s</option><option value={120}>120s</option></select></div>
          <div><label className="text-sm font-bold">Visibility</label><select value={form.isPublic ? "public" : "private"} onChange={(e) => setForm({ ...form, isPublic: e.target.value === "public" })} className={field}><option value="public">Public — listed on Join</option><option value="private">Private — code only</option></select></div>
        </div>
        {err && <p className="text-sm text-red-400">{err}</p>}
        <button disabled={busy} className="w-full gradient-bg rounded-lg py-3 font-black disabled:opacity-50">{busy ? "CREATING…" : "CREATE ROOM"}</button>
        <p className="text-xs text-[#9CA3AF] text-center">{mode === "local" ? "Local mode: rooms live in this browser. With Supabase, rooms sync in realtime across devices. " : ""}<Link href="/join" className="text-[#A78BFA] font-bold">Browse public rooms →</Link></p>
      </form>
    </div>
  );
}
