"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Swords, Globe, Users, Timer, Eye, Pencil, ArrowRight } from "lucide-react";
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
  const label = "text-sm font-bold flex items-center gap-1.5";
  return (
    <div className="relative overflow-hidden">
      {/* Original duel artwork as page backdrop */}
      <div className="absolute inset-0 -z-10">
        <Image src="/images/create-duel.jpg" alt="" fill priority className="object-cover object-center opacity-60" />
        <div className="absolute inset-0 bg-gradient-to-b from-[#09090F]/70 via-[#09090F]/60 to-[#09090F]" />
      </div>
      <div className="mx-auto max-w-2xl px-4 py-12">
        <h1 className="text-3xl md:text-4xl font-black text-center flex items-center justify-center gap-2"><Swords size={28} className="text-[#A78BFA]" /> Create <span className="gradient-text">Battle Room</span></h1>
        <p className="text-[#D1D5DB] mt-2 text-sm text-center">Set up your draft, share the room code, and battle. 2–8 players.</p>
        {mode === "supabase" && <p className="text-xs text-green-300 bg-green-400/10 border border-green-400/30 rounded-lg px-3 py-2 mt-4">Supabase mode — this room is created in the database and visible to other players in realtime.</p>}
        {mode === "local" && <p className="text-xs text-amber-300 bg-amber-400/10 border border-amber-400/30 rounded-lg px-3 py-2 mt-4">Local demo mode — rooms live only in this browser. Connect Supabase for cross-device rooms.</p>}
        <form onSubmit={submit} className="rounded-2xl p-6 mt-6 space-y-4 border border-[#8B5CF6]/40 bg-[#151522]/90 backdrop-blur shadow-[0_0_40px_rgba(139,92,246,0.25)]">
          <div><label className={label}><Pencil size={14} className="text-[#A78BFA]" /> Room name</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={field} placeholder={`${user.username}'s Battle`} /></div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div><label className={label}><Swords size={14} className="text-[#A78BFA]" /> Game mode</label><select value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value as Room["mode"] })} className={field}><option value="draft">Anime Power Draft</option><option value="1v1">1v1 Character Battle</option><option value="team">Team vs Team</option></select></div>
            <div><label className={label}><Globe size={14} className="text-[#38BDF8]" /> Anime universe</label><select value={form.universe} onChange={(e) => setForm({ ...form, universe: e.target.value })} className={field}><option value="all">All Universes (Multiverse)</option>{UNIVERSES.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
            <div><label className={label}><Users size={14} className="text-[#A78BFA]" /> Team size (draft rounds): {form.teamSize}</label><input type="range" min={1} max={5} value={form.teamSize} onChange={(e) => setForm({ ...form, teamSize: Number(e.target.value) })} className="w-full accent-[#8B5CF6]" /></div>
            <div><label className={label}><Users size={14} className="text-[#A78BFA]" /> Player limit: {form.playerLimit}</label><input type="range" min={2} max={8} value={form.playerLimit} onChange={(e) => setForm({ ...form, playerLimit: Number(e.target.value) })} className="w-full accent-[#8B5CF6]" /></div>
            <div><label className={label}><Timer size={14} className="text-[#A78BFA]" /> Turn timer (seconds)</label><select value={form.timerSec} onChange={(e) => setForm({ ...form, timerSec: Number(e.target.value) })} className={field}><option value={30}>30s</option><option value={60}>60s</option><option value={90}>90s</option><option value={120}>120s</option></select></div>
            <div><label className={label}><Eye size={14} className="text-[#A78BFA]" /> Visibility</label><select value={form.isPublic ? "public" : "private"} onChange={(e) => setForm({ ...form, isPublic: e.target.value === "public" })} className={field}><option value="public">Public — listed on Join</option><option value="private">Private — code only</option></select></div>
          </div>
          {err && <p className="text-sm text-red-400">{err}</p>}
          <button disabled={busy} className="w-full gradient-bg rounded-lg py-3.5 font-black text-base disabled:opacity-50 flex items-center justify-center gap-2"><Swords size={18} /> {busy ? "CREATING…" : "CREATE ROOM"} <ArrowRight size={18} /></button>
          <p className="text-xs text-[#9CA3AF] text-center">{mode === "local" ? "Local mode: rooms live in this browser. With Supabase, rooms sync in realtime across devices. " : ""}<Link href="/join" className="text-[#A78BFA] font-bold">Browse public rooms →</Link></p>
        </form>
      </div>
    </div>
  );
}
