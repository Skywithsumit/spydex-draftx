"use client";
export const dynamic = "force-dynamic";
import { useEffect, useMemo, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Copy, Check, Play, Pause, Swords, Bot, Search, Users } from "lucide-react";
import { getRoom, getSession, upsertRoom, saveBattles, getBattles, allCharacters, useBrowserValue, refreshStore, type Room, type User } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { fetchRoomByCode, dbRoomToRoom, updateRoomInDb, joinRoomInDb, rpcMakeDraftPick, rpcCreateBattle, rpcRecordBattleRounds, rpcCompleteBattle, type DbRoomRow, type DbRoomPlayerRow, type DbPickRow } from "@/lib/supabase";
import { subscribeToRoom, trackRoomPresence } from "@/lib/realtime";
import { buildDraftStateFromDb } from "@/lib/mode";
import { startDraft, activePlayer, applyPick, roundOrder } from "@/lib/draft";
import { simulateBattle, type SimFighter } from "@/lib/simulator";
import { overallRating, teamAverage, teamSynergy } from "@/lib/rating";
import { getCharacter, universeName } from "@/lib/data";
import CharacterCard, { StatBar } from "@/components/CharacterCard";

const BOT_NAMES = ["KiraBot", "NovaAI", "RinBot", "ZedAI", "MikaBot", "LeoAI", "AyaBot"];

export default function RoomPage() {
  const params = useParams(); const code = String(params.code || "");
  const router = useRouter();
  const { user: authUser, mode } = useAuth();
  const localUser: User | null = useBrowserValue("session", () => getSession(), null);
  const user = mode === "supabase" ? authUser : localUser;
  const localRoom: Room | null = useBrowserValue(`room-${code}`, () => getRoom(code) || null, null);
  // Supabase mode: room state comes from Postgres (Realtime + fallback poll).
  const [sbData, setSbData] = useState<{ room: DbRoomRow; players: DbRoomPlayerRow[]; picks: DbPickRow[] } | null>(null);
  const [sbOnline, setSbOnline] = useState<{ userId: string; username: string }[]>([]);
  const [sbLoaded, setSbLoaded] = useState(false);
  const [copied, setCopied] = useState(false);
  const [search, setSearch] = useState("");
  const [universe, setUniverse] = useState("all");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);

  const loadSbRoom = useCallback(async () => {
    const data = await fetchRoomByCode(code);
    if (data) setSbData(data);
    setSbLoaded(true);
  }, [code]);

  useEffect(() => {
    if (mode !== "supabase") return;
    let cancelled = false;
    // Initial load inline (async) so the effect body itself sets no state.
    (async () => { const data = await fetchRoomByCode(code); if (!cancelled) { if (data) setSbData(data); setSbLoaded(true); } })();
    const unsub = subscribeToRoom(code, (e) => {
      if (e.type === "presence" && e.online) setSbOnline(e.online);
      else void loadSbRoom();
    });
    if (authUser) void trackRoomPresence(code, authUser.id, authUser.username);
    const t = setInterval(loadSbRoom, 5000); // fallback poll if Realtime is unavailable
    return () => { cancelled = true; unsub(); clearInterval(t); };
  }, [mode, code, loadSbRoom, authUser]);

  // Derive the room + draft the page renders. In Supabase mode the DB rows
  // are converted to the local shapes (draft rebuilt from picks, using the
  // exact turn order the make_draft_pick RPC enforces).
  const room: Room | null = useMemo(() => {
    if (mode === "supabase") {
      if (!sbData) return null;
      const hostName = sbData.players.find((p) => p.user_id === sbData.room.host_id)?.username || "Host";
      const r = dbRoomToRoom(sbData.room, sbData.players, hostName);
      const playerIds = sbData.players.map((p) => p.user_id);
      r.draft = buildDraftStateFromDb(sbData.room, playerIds, sbData.picks);
      return r;
    }
    return localRoom;
  }, [mode, sbData, localRoom]);

  // Store writes already re-render subscribers; the poll only covers the
  // (local-mode) case of another tab changing the same room.
  const refresh = useCallback(() => { if (mode === "supabase") void loadSbRoom(); else refreshStore(); }, [mode, loadSbRoom]);
  useEffect(() => { const t = setInterval(refresh, 1500); return () => clearInterval(t); }, [refresh]);

  const draft = room?.draft;
  const activeId = draft ? activePlayer(draft) : null;
  const isHost = user && room?.hostId === user.id;
  const isMyTurn = activeId === user?.id;

  // Reset the turn timer whenever the turn changes (adjusting state during
  // render — the React-recommended pattern for derived state).
  const turnKey = draft ? `${draft.round}-${draft.currentTurnIndex}-${draft.status}-${draft.paused}` : "none";
  const [prevTurnKey, setPrevTurnKey] = useState("");
  if (prevTurnKey !== turnKey) { setPrevTurnKey(turnKey); setSecondsLeft(room?.timerSec || 0); }
  // Stable primitives derived from the draft, so effects do not re-fire when
  // the 1.5s poll re-reads the room (which creates a new draft object).
  const drafting = draft?.status === "drafting" && !draft?.paused;
  useEffect(() => {
    if (!drafting) return;
    const t = setInterval(() => setSecondsLeft((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [turnKey, drafting]);
  // Turn timer is real: on expiry the active player auto-picks the
  // highest-rated available character (so a stalled turn never blocks a draft).
  // In Supabase mode only the ACTIVE player's own browser may auto-pick —
  // the RPC authenticates as the caller, so nobody can pick for someone else.
  useEffect(() => {
    if (!room?.draft || room.draft.status !== "drafting" || room.draft.paused || secondsLeft > 0) return;
    const ap = activePlayer(room.draft); if (!ap) return;
    const timer = setTimeout(async () => {
      if (mode === "supabase") {
        if (ap !== user?.id) return; // only my own client may auto-pick for me
        const pool = allCharacters().filter((c) => (room.universe === "all" || c.universe === room.universe) && !room.draft!.pickedCharacterIds.includes(c.id));
        pool.sort((a, b) => overallRating(b.stats) - overallRating(a.stats));
        const pick = pool[0]; if (!pick) return;
        const res = await rpcMakeDraftPick(room.code, pick.id);
        if (res.ok) { setError(`Time ran out — you auto-picked ${pick.name}.`); void loadSbRoom(); }
        return;
      }
      const r = getRoom(code); if (!r?.draft) return;
      const pool = allCharacters().filter((c) => (r.universe === "all" || c.universe === r.universe) && !r.draft!.pickedCharacterIds.includes(c.id));
      pool.sort((a, b) => overallRating(b.stats) - overallRating(a.stats));
      const pick = pool[0]; if (!pick) return;
      const next = applyPick(r.draft, ap, pick.id);
      if (!("error" in next)) { upsertRoom({ ...r, draft: next, status: next.status === "complete" ? "lobby" : "drafting" }); setError(`Time ran out — ${r.players.find((x) => x.id === ap)?.name || "player"} auto-picked ${pick.name}.`); }
      refresh();
    }, 300);
    return () => clearTimeout(timer);
  }, [secondsLeft, room?.draft, room?.universe, room?.code, code, refresh, mode, user?.id, loadSbRoom]);

  // Bot auto-pick (local mode only — bots don't exist in Supabase rooms).
  const draftKey = draft ? `${draft.round}-${draft.currentTurnIndex}-${draft.status}-${draft.paused}` : "";
  useEffect(() => {
    if (mode !== "local" || !draftKey) return;
    const r0 = getRoom(code);
    if (!r0?.draft || r0.draft.status !== "drafting" || r0.draft.paused) return;
    const ap = activePlayer(r0.draft);
    if (!r0.players.some((p) => p.id === ap && p.isBot)) return;
    const timer = setTimeout(() => {
      const r = getRoom(code); if (!r?.draft) return;
      const bot = r.players.find((x) => x.id === activePlayer(r.draft!) && x.isBot); if (!bot) return;
      const pool = allCharacters().filter((c) => (r.universe === "all" || c.universe === r.universe) && !r.draft!.pickedCharacterIds.includes(c.id));
      pool.sort((a, b) => overallRating(b.stats) - overallRating(a.stats));
      const pick = pool[0]; if (!pick) return;
      const next = applyPick(r.draft, bot.id, pick.id);
      if (!("error" in next)) upsertRoom({ ...r, draft: next, status: next.status === "complete" ? "lobby" : "drafting" });
      refresh();
    }, 1200);
    return () => clearTimeout(timer);
  }, [draftKey, code, refresh, mode]);

  const roomUniverse = room?.universe;
  const pool = useMemo(() => allCharacters().filter((c) => (roomUniverse === undefined || roomUniverse === "all" || c.universe === roomUniverse) && (universe === "all" || c.universe === universe) && c.name.toLowerCase().includes(search.toLowerCase())), [roomUniverse, universe, search]);
  if (mode === "supabase" && !sbLoaded) return <p className="text-center py-20 text-[#9CA3AF]">Loading room from Supabase…</p>;
  if (!room) return <div className="mx-auto max-w-3xl px-4 py-20 text-center"><h1 className="text-2xl font-black">Room not found</h1><p className="text-[#9CA3AF] mt-2">{mode === "supabase" ? "Check the code — the room may not exist in the database." : "Check the code — rooms only exist in this browser in local mode."}</p><Link href="/join" className="text-[#A78BFA] font-bold">Back to Join →</Link></div>;
  const myPicks = draft?.picks[user?.id || ""] || [];
  // In local mode draft is null in the lobby; in Supabase mode the draft
  // object exists from the start with status "lobby" (rebuilt from DB rows).
  const inLobby = !draft || draft.status === "lobby";

  const addBot = () => {
    if (room.players.length >= room.playerLimit) { setError("Room is full."); return; }
    const name = BOT_NAMES.find((n) => !room.players.some((p) => p.name === n)) || `Bot-${room.players.length}`;
    upsertRoom({ ...room, players: [...room.players, { id: `bot-${Date.now()}`, name, isBot: true }] }); refresh();
  };
  // A friend opening a shared invite link lands here as a non-member.
  // Joining inserts them into room_players (RLS "join room" allows it for
  // their own uid) — without this button the lobby was a dead end for them.
  const isMember = user ? room.players.some((p) => p.id === user.id) : false;
  const joinSbRoom = async () => {
    if (!user) { router.push("/login"); return; }
    setBusy(true);
    const res = await joinRoomInDb(code, user.id);
    setBusy(false);
    if (!res.ok) { setError(`Could not join the room: ${res.error || "unknown error"}`); return; }
    setError("");
    void loadSbRoom();
  };
  const start = async () => {
    if (room.players.length < 2) { setError("Need at least 2 players — add an AI opponent or invite a friend."); return; }
    if (mode === "supabase") {
      const ok = await updateRoomInDb(room.code, { status: "drafting" });
      if (!ok) { setError("Could not start the draft in Supabase."); return; }
      void loadSbRoom();
      return;
    }
    const d = startDraft(room.players.map((p) => p.id), room.teamSize, room.code);
    upsertRoom({ ...room, draft: d, status: "drafting" }); refresh();
  };
  const pick = async (charId: string) => {
    if (!user || !room.draft) return;
    if (mode === "supabase") {
      setBusy(true);
      const res = await rpcMakeDraftPick(room.code, charId);
      setBusy(false);
      if (!res.ok) {
        setError(res.error === "not-your-turn" ? "It's not your turn yet (server enforced)." : res.error === "already-picked" ? "That character is already picked." : res.error === "draft-paused" ? "The draft is paused." : res.error === "team-full" ? "Your team is full." : res.error === "not-a-member" ? "You are not a member of this room." : `Pick rejected by the server: ${res.error}`);
        return;
      }
      setError("");
      void loadSbRoom();
      return;
    }
    const next = applyPick(room.draft, user.id, charId);
    if ("error" in next) { setError(next.error === "not-your-turn" ? "It's not your turn yet." : next.error === "already-picked" ? "That character is already picked." : next.error === "draft-paused" ? "The draft is paused." : next.error === "not-a-player" ? "You are not a player in this room." : next.error === "invalid-character" ? "Invalid character." : "Draft is not active."); return; }
    setError("");
    upsertRoom({ ...room, draft: next, status: next.status === "complete" ? "lobby" : "drafting" }); refresh();
  };
  const togglePause = async () => {
    if (!room.draft) return;
    if (mode === "supabase") { await updateRoomInDb(room.code, { paused: !room.draft.paused }); void loadSbRoom(); return; }
    upsertRoom({ ...room, draft: { ...room.draft, paused: !room.draft.paused } }); refresh();
  };

  const runBattle = async () => {
    if (!room.draft || room.draft.status !== "complete") return;
    const players = room.players;
    const half = Math.ceil(players.length / 2);
    const teamAPlayers = players.slice(0, half), teamBPlayers = players.slice(half);
    const toFighters = (ps: typeof players): SimFighter[] => ps.flatMap((p) => (room.draft!.picks[p.id] || []).map((id) => { const c = getCharacter(id) || allCharacters().find((x) => x.id === id)!; return { id: c.id, name: c.name, universe: c.universe, stats: c.stats, abilities: c.abilities }; }));
    const teamA = toFighters(teamAPlayers), teamB = toFighters(teamBPlayers);
    if (!teamA.length || !teamB.length) { setError("Both teams need at least one character."); return; }
    const result = simulateBattle(teamA, teamB);
    const mvpId = [...teamA, ...teamB].find((f) => f.name === result.mvp.name)?.id || null;
    if (mode === "supabase") {
      setBusy(true);
      const created = await rpcCreateBattle(room.code, room.mode, result.seed, teamAPlayers.map((p) => p.id), teamBPlayers.map((p) => p.id), teamA.map((f) => f.id), teamB.map((f) => f.id));
      if (!created.ok || !created.data?.battle_id) { setBusy(false); setError(`Could not create the battle in Supabase: ${created.error || "unknown error"}`); return; }
      const battleId = created.data.battle_id;
      const recorded = await rpcRecordBattleRounds(battleId, result.rounds.map((r) => ({ round: r.round, text: r.text, aScore: r.aScore, bScore: r.bScore })));
      if (!recorded.ok) { setBusy(false); setError(`Battle created but rounds could not be stored: ${recorded.error}`); return; }
      const done = await rpcCompleteBattle(battleId, result.winner, result.aPoints, result.bPoints, mvpId, result.explanation);
      setBusy(false);
      if (!done.ok) { setError(`Battle result could not be recorded: ${done.error}`); return; }
      await updateRoomInDb(room.code, { status: "finished" });
      router.push(`/battle/${battleId}`);
      return;
    }
    const battle = { id: `battle-${Date.now().toString(36)}`, roomCode: room.code, mode: room.mode, createdAt: new Date().toISOString(), teamA: { name: teamAPlayers.map((p) => p.name).join(" & "), playerIds: teamAPlayers.map((p) => p.id), characterIds: teamA.map((f) => f.id) }, teamB: { name: teamBPlayers.map((p) => p.name).join(" & "), playerIds: teamBPlayers.map((p) => p.id), characterIds: teamB.map((f) => f.id) }, winner: result.winner, aPoints: result.aPoints, bPoints: result.bPoints, mvp: result.mvp.name, seed: result.seed, rounds: result.rounds.map((r) => ({ round: r.round, text: r.text })), explanation: result.explanation };
    saveBattles([battle, ...getBattles()]);
    upsertRoom({ ...room, status: "finished" });
    router.push(`/battle/${battle.id}`);
  };

  const teamStats = (playerIds: string[]) => {
    const chars = playerIds.flatMap((id) => (draft?.picks[id] || []).map((cid) => allCharacters().find((c) => c.id === cid)!).filter(Boolean));
    return { chars, avg: teamAverage(chars.map((c) => c.stats)), power: Math.round(chars.reduce((a, c) => a + overallRating(c.stats), 0) * 10) / 10, synergy: teamSynergy(chars.map((c) => c.universe), chars.map((c) => c.abilities)) };
  };

  const copyLink = async () => { try { await navigator.clipboard.writeText(`${window.location.origin}/room/${room.code}`); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); } };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black">{room.name}</h1>
          <p className="text-[#9CA3AF] text-sm mt-1">Room code <span className="font-mono font-bold text-white tracking-widest">{room.code}</span> · {room.mode === "draft" ? "Anime Power Draft" : room.mode === "1v1" ? "1v1 Character Battle" : "Team vs Team"} · {room.universe === "all" ? "Multiverse" : universeName(room.universe)} · Team size {room.teamSize} · {room.timerSec}s turns</p>
          {mode === "supabase" && <p className="text-xs text-green-300 mt-1">● Live room — picks and turns sync in realtime via Supabase{sbOnline.length > 0 ? ` · ${sbOnline.length} online` : ""}</p>}
          {mode === "local" && <p className="text-xs text-amber-300 mt-1">Local demo room — visible only in this browser.</p>}
        </div>
        <button onClick={copyLink} className="glass rounded-lg px-4 py-2.5 text-sm font-bold flex items-center gap-2">{copied ? <Check size={16} className="text-green-400" /> : <Copy size={16} />} {copied ? "Copied!" : "Copy invite link"}</button>
      </div>

      {/* Players */}
      <div className="glass rounded-2xl p-5 mt-6">
        <div className="flex flex-wrap justify-between gap-3 items-center">
          <h2 className="font-black">Players ({room.players.length}/{room.playerLimit})</h2>
          {room.status === "lobby" && inLobby && isHost && mode === "local" && <button onClick={addBot} className="text-sm font-bold bg-white/10 rounded-lg px-3 py-2 flex items-center gap-1.5"><Bot size={16} /> Add AI opponent</button>}
          {room.status === "lobby" && inLobby && isHost && mode === "supabase" && <p className="text-xs text-[#9CA3AF]">AI opponents are local-mode only — invite real players with the code above.</p>}
        </div>
        <div className="flex flex-wrap gap-2 mt-3">
          {room.players.map((p) => (
            <span key={p.id} className={`rounded-full px-3 py-1.5 text-sm font-bold ${activeId === p.id ? "gradient-bg" : "bg-white/10"}`}>{p.name}{p.id === room.hostId ? " (Host)" : ""}{p.isBot ? " · AI" : ""}{activeId === p.id ? " · drafting…" : ""}{mode === "supabase" && sbOnline.some((o) => o.userId === p.id) ? " · online" : ""}</span>
          ))}
        </div>
        {room.status === "lobby" && inLobby && (
          <div className="mt-4 flex flex-wrap gap-3 items-center">
            {isHost ? <button onClick={start} disabled={busy} className="gradient-bg rounded-lg px-6 py-2.5 font-black flex items-center gap-2 disabled:opacity-50"><Play size={16} /> START DRAFT</button> : mode === "supabase" && !isMember ? (
              user ? <button onClick={joinSbRoom} disabled={busy} className="gradient-bg rounded-lg px-6 py-2.5 font-black flex items-center gap-2 disabled:opacity-50"><Users size={16} /> JOIN THIS ROOM</button>
              : <Link href="/login" className="gradient-bg rounded-lg px-6 py-2.5 font-black">Log in to join this room</Link>
            ) : <p className="text-sm text-[#9CA3AF]">Waiting for the host to start the draft…</p>}
            {error && <p className="text-sm text-red-400 w-full">{error}</p>}
          </div>
        )}
      </div>

      {/* Draft */}
      {draft && draft.status === "drafting" && (
        <div className="mt-6">
          <div className="glass rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-black text-lg">{draft.paused ? "Draft paused" : isMyTurn ? "Your turn — pick a character!" : `${room.players.find((p) => p.id === activeId)?.name || ""}'s turn`}</div>
              <p className="text-sm text-[#9CA3AF]">Round {draft.round}/{draft.totalRounds} · Snake order: {roundOrder(draft.turnOrder, draft.round).map((id) => room.players.find((p) => p.id === id)?.name).join(" → ")}</p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono font-bold text-xl">{Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}</span>
              {isHost && <button onClick={togglePause} className="bg-white/10 rounded-lg px-3 py-2 text-sm font-bold flex items-center gap-1.5">{draft.paused ? <Play size={15} /> : <Pause size={15} />} {draft.paused ? "Resume" : "Pause"}</button>}
            </div>
          </div>
          {error && <p className="text-sm text-red-400 mt-3">{error}</p>}
          <div className="flex flex-col sm:flex-row gap-3 mt-4">
            <div className="relative flex-1"><Search size={16} className="absolute left-3 top-3 text-[#9CA3AF]" /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search characters…" className="w-full bg-white/5 border border-white/10 rounded-lg pl-9 pr-3 py-2.5" /></div>
            <select value={universe} onChange={(e) => setUniverse(e.target.value)} className="bg-white/5 border border-white/10 rounded-lg px-3 py-2.5"><option value="all">All universes</option>{[...new Set(allCharacters().map((c) => c.universe))].map((u) => <option key={u} value={u}>{universeName(u)}</option>)}</select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-4">
            {pool.map((c) => <CharacterCard key={c.id} c={c} picked={draft.pickedCharacterIds.includes(c.id)} disabled={!isMyTurn || draft.paused || busy} onPick={() => pick(c.id)} />)}
          </div>
          {pool.length === 0 && <p className="text-[#9CA3AF] text-sm mt-4">No characters match that search.</p>}
          <div className="glass rounded-2xl p-5 mt-6">
            <h3 className="font-black">Your team ({myPicks.length}/{room.teamSize})</h3>
            <div className="flex flex-wrap gap-2 mt-3">{myPicks.length === 0 ? <span className="text-sm text-[#9CA3AF]">No picks yet.</span> : myPicks.map((id) => { const c = allCharacters().find((x) => x.id === id)!; return <span key={id} className="bg-[#8B5CF6]/20 text-[#A78BFA] rounded-full px-3 py-1.5 text-sm font-bold">{c.name} ({overallRating(c.stats)})</span>; })}</div>
          </div>
        </div>
      )}

      {/* Draft complete → team analysis */}
      {draft && draft.status === "complete" && (
        <div className="mt-6">
          <h2 className="text-2xl font-black">Draft Complete — Team Power Analysis</h2>
          <div className="grid md:grid-cols-2 gap-4 mt-4">
            {[room.players.slice(0, Math.ceil(room.players.length / 2)), room.players.slice(Math.ceil(room.players.length / 2))].map((group, gi) => {
              const s = teamStats(group.map((p) => p.id));
              return (
                <div key={gi} className="glass rounded-2xl p-5">
                  <h3 className="font-black">Team {gi === 0 ? "A" : "B"} — {group.map((p) => p.name).join(" & ")}</h3>
                  <div className="flex gap-6 mt-3 text-sm"><span>Total power <b className="text-lg">{s.power}</b></span><span>Avg rating <b className="text-lg">{s.avg}</b></span><span>Synergy <b className="text-lg">{s.synergy}/10</b></span></div>
                  <div className="space-y-2 mt-4">
                    <StatBar label="Attack" value={Math.round(s.chars.reduce((a, c) => a + c.stats.attack, 0) / Math.max(1, s.chars.length))} color="#EF4444" />
                    <StatBar label="Speed" value={Math.round(s.chars.reduce((a, c) => a + c.stats.speed, 0) / Math.max(1, s.chars.length))} color="#38BDF8" />
                    <StatBar label="Durability" value={Math.round(s.chars.reduce((a, c) => a + c.stats.durability, 0) / Math.max(1, s.chars.length))} color="#22C55E" />
                    <StatBar label="Abilities" value={Math.round(s.chars.reduce((a, c) => a + c.stats.abilities, 0) / Math.max(1, s.chars.length))} />
                  </div>
                  <div className="flex flex-wrap gap-2 mt-4">{s.chars.map((c) => <span key={c.id} className="bg-white/10 rounded-full px-3 py-1 text-xs font-bold">{c.name} · {overallRating(c.stats)}</span>)}</div>
                </div>
              );
            })}
          </div>
          {error && <p className="text-sm text-red-400 mt-4">{error}</p>}
          <button onClick={runBattle} disabled={busy} className="mt-6 gradient-bg glow rounded-xl px-8 py-3.5 font-black flex items-center gap-2 disabled:opacity-50"><Swords size={18} /> {busy ? "RECORDING BATTLE…" : "RUN BATTLE SIMULATION"}</button>
          <p className="text-xs text-[#9CA3AF] mt-3">The simulator uses seeded rounds, speed edges, ability counters and synergy — the higher-rated team does not automatically win.{mode === "supabase" ? " The result is recorded in Supabase (create_battle → record_battle_rounds → complete_battle) and XP is awarded server-side, exactly once." : ""}</p>
        </div>
      )}
    </div>
  );
}
