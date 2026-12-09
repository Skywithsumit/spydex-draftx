"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Users, ArrowRight, Plus, Radio, ScanLine } from "lucide-react";
import { getRooms, getRoom, getSession, upsertRoom, useBrowserValue, type Room, type User } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { fetchPublicRooms, fetchRoomByCode, getSupabase, type DbRoomRow } from "@/lib/supabase";
import { subscribeToRoomsList } from "@/lib/realtime";
import { universeName } from "@/lib/data";
import QrScanner from "@/components/qr/QrScanner";
import { scanTarget } from "@/lib/qr-invite";

export default function JoinPage() {
  const router = useRouter();
  const { user: authUser, mode } = useAuth();
  const localUser: User | null = useBrowserValue("session", () => getSession(), null);
  const user = mode === "supabase" ? authUser : localUser;
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [showScanner, setShowScanner] = useState(false);
  // Hero party-code form links here as /join?code=XXXXXX — prefill the box
  // once mounted (deferred so it is not a synchronous setState-in-effect).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("code");
    if (q) queueMicrotask(() => setCode(q.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6)));
  }, []);
  const rooms: Room[] = useBrowserValue("public-rooms", () => getRooms().filter((r) => r.isPublic && r.status === "lobby"), []);
  const [sbRooms, setSbRooms] = useState<(DbRoomRow & { playerCount: number; hostName: string })[]>([]);
  const [sbLoaded, setSbLoaded] = useState(false);
  // Defect 12: which room (by code) is mid-join — its button shows
  // "Joining…" and all join buttons disable until it resolves, so a
  // few-second join is never a dead click.
  const [joiningCode, setJoiningCode] = useState<string | null>(null);

  /** Plain-language join_room errors (0021). already_member is success. */
  const joinErrorText = (err: string | null | undefined, code: string): string => {
    switch (err) {
      case "room-full": return `Room ${code} is full.`;
      case "room-not-lobby": return "This room already started — join a lobby room.";
      case "room-not-found": return "No room found with that code. Check the code and try again.";
      case "not-signed-in":
      case "profile-not-found": return "Sign in (or play as a guest) to join this room.";
      default: return err || "Could not join the room.";
    }
  };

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
    setJoiningCode(room.code);
    setErr("");
    // Yield one frame so the Joining… state paints before navigation.
    await new Promise((r) => setTimeout(r, 0));
    if (mode === "supabase") {
      // Fast pre-check only — the server enforces the limit (defect 2:
      // the /join UI check alone could be raced or bypassed, and the room
      // page's own join had no check at all, so ZA5GGE went 4/2).
      const found = await fetchRoomByCode(room.code);
      if (!found) { setJoiningCode(null); setErr(`Room ${room.code} no longer exists.`); return; }
      if (found.players.some((p) => p.user_id === user.id)) { router.push(`/room/${room.code}`); return; }
      if (found.players.length >= found.room.player_limit) { setJoiningCode(null); setErr(`Room ${room.code} is full (${found.room.player_limit} players).`); return; }
      // join_room (0021) called inline with the existing client — it locks
      // the room row and enforces the limit atomically. NOTE: joinRoomInDb
      // in src/lib/supabase.ts is now dead code for joins (only its
      // host-insert use inside createRoomInDb is still live) — remove it
      // once the supabase.ts owner lands that cleanup.
      const sb = getSupabase();
      if (!sb) { setJoiningCode(null); setErr("Supabase is not configured in this build."); return; }
      const { data, error } = await sb.rpc("join_room", { p_code: room.code });
      const d = data as { ok?: boolean; error?: string } | null;
      if (error || !d || d.ok !== true) { setJoiningCode(null); setErr(joinErrorText(d?.error || error?.message || null, room.code)); return; }
      router.push(`/room/${room.code}`);
      return;
    }
    // Local mode: the public-rooms list button passes a synthetic room
    // with players: [] — resolve the real room from the store first, or
    // the limit check below reads an empty player list and never fires
    // (defect 2: a 3rd player could join a full 2-player room from /join).
    const realRoom = getRoom(room.code) || room;
    if (realRoom.players.some((p) => p.id === user.id)) { router.push(`/room/${room.code}`); return; }
    if (realRoom.players.length >= realRoom.playerLimit) { setJoiningCode(null); setErr(`Room ${room.code} is full (${realRoom.playerLimit} players).`); return; }
    upsertRoom({ ...realRoom, players: [...realRoom.players, { id: user.id, name: user.username }] });
    router.push(`/room/${room.code}`);
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await joinByCode(code.trim().toUpperCase());
  };
  // Join by an explicit code — shared by the form and the QR scanner, so
  // a scanned code never depends on the (async) input state.
  const joinByCode = async (c: string) => {
    if (mode === "supabase") {
      const found = await fetchRoomByCode(c);
      if (!found) { setErr("No room found with that code. Check the code and try again."); return; }
      await joinRoom({ code: found.room.code, name: found.room.name, hostId: found.room.host_id, hostName: "", mode: found.room.mode, universe: found.room.universe_id || "all", teamSize: found.room.team_size, rounds: found.room.team_size, timerSec: found.room.timer_sec, playerLimit: found.room.player_limit, isPublic: found.room.is_public, status: found.room.status, players: [], draft: null, auction: null, createdAt: found.room.created_at });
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
    <div className="relative overflow-hidden">
      {/* Original sorcerer artwork as page backdrop */}
      <div className="absolute inset-0 -z-10">
        <Image src="/images/join-sorcerer.jpg" alt="" fill priority className="object-cover object-center opacity-60" />
        <div className="absolute inset-0 bg-gradient-to-b from-[#09090F]/70 via-[#09090F]/60 to-[#09090F]" />
      </div>
      <div className="mx-auto max-w-3xl px-4 py-12">
        <h1 className="text-3xl md:text-4xl font-black text-center flex items-center justify-center gap-2"><Users size={28} className="text-accent" /> Join <span className="gradient-text">Battle Room</span></h1>
        <p className="text-silver mt-2 text-sm text-center">Enter a room code to join a private battle, or browse public rooms below.</p>
        {mode === "supabase" && <p className="text-xs text-green-300 bg-green-400/10 border border-green-400/30 rounded-lg px-3 py-2 mt-4">Supabase mode — public rooms are live from the database and update in realtime.</p>}
        <form onSubmit={submit} className="rounded-2xl p-6 mt-6 flex flex-col sm:flex-row gap-3 border border-[#8B5CF6]/40 bg-[#151522]/90 backdrop-blur shadow-[0_0_40px_rgba(139,92,246,0.25)]">
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={6} className="flex-1 bg-white/5 border border-white/10 rounded-lg px-4 py-3 font-mono text-lg tracking-[0.3em] uppercase" placeholder="ROOM CODE" />
          <button disabled={joiningCode !== null} className="gradient-bg rounded-lg px-8 py-3 font-black flex items-center justify-center gap-2 disabled:opacity-50">{joiningCode ? "JOINING…" : <>JOIN <ArrowRight size={18} /></>}</button>
        </form>
        <button type="button" onClick={() => setShowScanner(true)} disabled={joiningCode !== null} className="mt-3 w-full rounded-2xl border border-[#A855F7]/40 bg-[#151522]/90 backdrop-blur px-6 py-3 font-black flex items-center justify-center gap-2 hover:border-[#A855F7] disabled:opacity-50">
          <ScanLine size={18} className="text-accent" /> Scan QR to Join
        </button>
        {showScanner && (
          <QrScanner
            onScan={(text) => {
              const target = scanTarget(text);
              if (!target) { setErr("That QR code is not a SPYDEX room invite — it should link to a 6-character room code."); return; }
              setShowScanner(false);
              if (target.kind === "url") { window.location.assign(target.url); return; }
              setCode(target.code);
              void joinByCode(target.code);
            }}
            onClose={() => setShowScanner(false)}
            onError={(msg) => setErr(msg)}
          />
        )}
        {err && <p className="text-sm text-red-400 mt-3 text-center">{err}</p>}
        <h2 className="text-xl font-black mt-10 flex items-center gap-2"><Radio size={20} className="text-accent" /> Public Rooms</h2>
        <p className="text-sm text-muted mt-1">Join an open room and start drafting with other players.</p>
        {mode === "supabase" && !sbLoaded ? (
          <p className="text-muted text-sm mt-3">Loading public rooms from Supabase…</p>
        ) : list.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#151522]/90 backdrop-blur p-8 mt-4 text-center">
            <Users size={36} className="mx-auto text-accent" />
            <p className="font-bold mt-3">No public rooms waiting right now.</p>
            <p className="text-sm text-muted mt-1">Be the first to create one and start a battle!</p>
            <Link href="/create" className="inline-flex items-center gap-2 gradient-bg rounded-lg px-6 py-2.5 font-bold mt-4"><Plus size={16} /> Create One</Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">{list.map((r) => (
            <div key={r.code} className="glass rounded-2xl p-5">
              <div className="flex justify-between"><span className="font-bold">{r.name}</span><span className="font-mono text-xs bg-white/10 rounded px-2 py-1">{r.code}</span></div>
              <p className="text-xs text-muted mt-2">Host: {r.hostName} · {r.mode === "draft" ? "Power Draft" : r.mode === "budget" ? "$20 Draft" : r.mode === "auction" ? "Auction" : r.mode === "1v1" ? "1v1 Battle" : "Team vs Team"} · {r.universe === "all" ? "Multiverse" : universeName(r.universe)}</p>
              <p className="text-xs text-muted mt-1">{r.players}/{r.playerLimit} players · Team size {r.teamSize}</p>
              <button onClick={() => joinRoom({ code: r.code, name: r.name, hostId: "", hostName: r.hostName, mode: r.mode, universe: r.universe, teamSize: r.teamSize, rounds: r.teamSize, timerSec: 60, playerLimit: r.playerLimit, isPublic: true, status: "lobby", players: [], draft: null, auction: null, createdAt: "" })} disabled={joiningCode !== null} className="mt-4 w-full gradient-bg rounded-lg py-2.5 text-sm font-bold disabled:opacity-50">{joiningCode === r.code ? "Joining…" : "Join Room"}</button>
            </div>
          ))}</div>
        )}
      </div>
    </div>
  );
}
