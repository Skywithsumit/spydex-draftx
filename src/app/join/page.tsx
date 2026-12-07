"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getRooms, getRoom, getSession, upsertRoom, useBrowserValue, type Room, type User } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { fetchPublicRooms, fetchRoomByCode, joinRoomInDb, type DbRoomRow } from "@/lib/supabase";
import { subscribeToRoomsList } from "@/lib/realtime";
import { universeName } from "@/lib/data";

export default function JoinPage() {
  const router = useRouter();
  const { user: authUser, mode } = useAuth();
  const localUser: User | null = useBrowserValue("session", () => getSession(), null);
  const user = mode === "supabase" ? authUser : localUser;
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const rooms: Room[] = useBrowserValue("public-rooms", () => getRooms().filter((r) => r.isPublic && r.status === "lobby"), []);
  const [sbRooms, setSbRooms] = useState<(DbRoomRow & { playerCount: number; hostName: string })[]>([]);
  const [sbLoaded, setSbLoaded] = useState(false);

  // Supabase mode: public rooms come from Postgres, refreshed live.
  useEffect(() => {
    if (mode !== "supabase") return;
    let cancelled = false;
    const load = async () => { const r = await fetchPublicRooms(); if (!cancelled) { setSbRooms(r); setSbLoaded(true); } };
    void load();
    const unsub = subscribeToRoomsList(() => void load());
    const t = setInterval(load, 15000); // fallback poll if Realtime is unavailable
    return () => { cancelled = true; unsub(); clearInterval(t); };
  }, [mode]);

  const joinRoom = async (room: Room) => {
    if (!user) { router.push("/login"); return; }
    if (mode === "supabase") {
      const found = await fetchRoomByCode(room.code);
      if (!found) { setErr(`Room ${room.code} no longer exists.`); return; }
      if (found.players.some((p) => p.user_id === user.id)) { router.push(`/room/${room.code}`); return; }
      if (found.players.length >= found.room.player_limit) { setErr(`Room ${room.code} is full (${found.room.player_limit} players).`); return; }
      const res = await joinRoomInDb(room.code, user.id);
      if (!res.ok) { setErr(res.error || "Could not join the room."); return; }
      router.push(`/room/${room.code}`);
      return;
    }
    if (room.players.some((p) => p.id === user.id)) { router.push(`/room/${room.code}`); return; }
    if (room.players.length >= room.playerLimit) { setErr(`Room ${room.code} is full (${room.playerLimit} players).`); return; }
    upsertRoom({ ...room, players: [...room.players, { id: user.id, name: user.username }] });
    router.push(`/room/${room.code}`);
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const c = code.trim().toUpperCase();
    if (mode === "supabase") {
      const found = await fetchRoomByCode(c);
      if (!found) { setErr("No room found with that code. Check the code and try again."); return; }
      await joinRoom({ code: found.room.code, name: found.room.name, hostId: found.room.host_id, hostName: "", mode: found.room.mode, universe: found.room.universe_id || "all", teamSize: found.room.team_size, rounds: found.room.team_size, timerSec: found.room.timer_sec, playerLimit: found.room.player_limit, isPublic: found.room.is_public, status: found.room.status, players: [], draft: null, createdAt: found.room.created_at });
      return;
    }
    const room = getRoom(c);
    if (!room) { setErr("No room found with that code. Check the code and try again."); return; }
    await joinRoom(room);
  };
  const list: { code: string; name: string; hostName: string; mode: Room["mode"]; universe: string; players: number; playerLimit: number; teamSize: number }[] =
    mode === "supabase"
      ? sbRooms.map((r) => ({ code: r.code, name: r.name, hostName: r.hostName, mode: r.mode, universe: r.universe_id || "all", players: r.playerCount, playerLimit: r.player_limit, teamSize: r.team_size }))
      : rooms.map((r) => ({ code: r.code, name: r.name, hostName: r.hostName, mode: r.mode, universe: r.universe, players: r.players.length, playerLimit: r.playerLimit, teamSize: r.teamSize }));
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-black">Join <span className="gradient-text">Battle Room</span></h1>
      {mode === "supabase" && <p className="text-xs text-green-300 bg-green-400/10 border border-green-400/30 rounded-lg px-3 py-2 mt-4">Supabase mode — public rooms are live from the database and update in realtime.</p>}
      <form onSubmit={submit} className="glass rounded-2xl p-6 mt-6 flex flex-col sm:flex-row gap-3">
        <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={6} className="flex-1 bg-white/5 border border-white/10 rounded-lg px-4 py-3 font-mono text-lg tracking-[0.3em] uppercase" placeholder="ROOM CODE" />
        <button className="gradient-bg rounded-lg px-8 py-3 font-black">JOIN</button>
      </form>
      {err && <p className="text-sm text-red-400 mt-3">{err}</p>}
      <h2 className="text-xl font-black mt-10">Public Rooms</h2>
      {mode === "supabase" && !sbLoaded ? (
        <p className="text-[#9CA3AF] text-sm mt-3">Loading public rooms from Supabase…</p>
      ) : list.length === 0 ? (
        <p className="text-[#9CA3AF] text-sm mt-3">No public rooms waiting right now. <Link href="/create" className="text-[#A78BFA] font-bold">Create one →</Link></p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">{list.map((r) => (
          <div key={r.code} className="glass rounded-2xl p-5">
            <div className="flex justify-between"><span className="font-bold">{r.name}</span><span className="font-mono text-xs bg-white/10 rounded px-2 py-1">{r.code}</span></div>
            <p className="text-xs text-[#9CA3AF] mt-2">Host: {r.hostName} · {r.mode === "draft" ? "Power Draft" : r.mode === "1v1" ? "1v1 Battle" : "Team vs Team"} · {r.universe === "all" ? "Multiverse" : universeName(r.universe)}</p>
            <p className="text-xs text-[#9CA3AF] mt-1">{r.players}/{r.playerLimit} players · Team size {r.teamSize}</p>
            <button onClick={() => joinRoom({ code: r.code, name: r.name, hostId: "", hostName: r.hostName, mode: r.mode, universe: r.universe, teamSize: r.teamSize, rounds: r.teamSize, timerSec: 60, playerLimit: r.playerLimit, isPublic: true, status: "lobby", players: [], draft: null, createdAt: "" })} className="mt-4 w-full gradient-bg rounded-lg py-2.5 text-sm font-bold">Join Room</button>
          </div>
        ))}</div>
      )}
    </div>
  );
}
