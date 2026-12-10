// Local-mode store (localStorage). Used until Supabase is configured — see lib/supabase.ts.
// All keys are prefixed sdx_. Nothing here is money or betting: points/XP only.
import type { Character } from "./data";
import { CHARACTERS } from "./data";
import type { DraftState } from "./draft";
import type { AuctionState } from "./auction";
import type { AuctionCustomConfig, AuctionModeId } from "./auction-modes";
import { overallRating, teamSynergy } from "./rating";

export interface User { id: string; username: string; email: string; password: string; avatarColor: string; createdAt: string; isAdmin?: boolean; favouriteAnime?: string; /** Guest player: plays locally with no account — no saved XP/levels, never on the leaderboard. */ isGuest?: boolean; /** Local-mode profile photo (resized data URL, see lib/avatar.ts). Supabase mode stores the photo in Storage and keeps only its public URL in profiles.avatar_url. */ avatarUrl?: string; }
export interface Room {
  code: string; name: string; hostId: string; hostName: string; mode: "draft" | "1v1" | "team" | "budget" | "auction";
  universe: string; teamSize: number; rounds: number; timerSec: number; playerLimit: number;
  /** $20 Draft Challenge: per-player spend cap. Absent = classic mode, no budget. */
  budget?: number | null;
  /** Character Auction: starting balance — always the fixed $20 (migration
   * 0017). Kept on the room for legacy rows that stored a chosen balance;
   * the engine ignores anything but $20. Null = $20. */
  auctionBalance?: number | null;
  /** Rematch room code (migration 0029): set on a finished auction room
   * when either player starts a rematch — the new room's code, so the
   * other player can join the fresh match session. */
  rematchCode?: string | null;
  isPublic: boolean; status: "lobby" | "drafting" | "battle" | "finished";
  players: { id: string; name: string; isBot?: boolean }[];
  draft: DraftState | null; createdAt: string;
  /** Character Auction: live auction state (local mode). Absent = no auction running. */
  auction?: AuctionState | null;
  /** Anime Auction game mode (§27: classic/chaos/speed/mega/legendary/
   * single/custom/ranked/practice). Absent = classic. */
  auctionMode?: AuctionModeId;
  /** Host-configured Custom Auction settings (§28) + the Single Anime
   * universe. Only meaningful when auctionMode is "custom" / "single". */
  auctionConfig?: AuctionCustomConfig | null;
  /** Practice Auction (§27): the opponent is a bot, clearly labelled, and
   * the match awards no XP and creates no battle record. */
  isPractice?: boolean;
}
export interface BattleRecord {
  id: string; roomCode: string; mode: string; createdAt: string;
  teamA: { name: string; playerIds: string[]; characterIds: string[] };
  teamB: { name: string; playerIds: string[]; characterIds: string[] };
  /** "D" = draw (Anime Auction §20 only — equal Power Scaling scores.
   * The shared simulator never returns a draw; other modes stay A/B.) */
  winner: "A" | "B" | "D"; aPoints: number; bPoints: number; mvp: string; seed: string;
  rounds: { round: number; text: string }[]; explanation: string; votesClosed?: boolean;
  /** Auction §20 team scores (×1 decimal) — present only on auction
   * results recorded through the auction-only result path. */
  auctionScores?: { a: number; b: number };
}
export interface Vote { battleId: string; category: "team" | "strategy" | "pick"; voterId: string; choice: "A" | "B"; }

const K = { users: "sdx_users", session: "sdx_session", rooms: "sdx_rooms", battles: "sdx_battles", votes: "sdx_votes", customChars: "sdx_custom_chars", customUniverses: "sdx_custom_universes", admin: "sdx_admin", roleDrafts: "sdx_role_drafts" };

function read<T>(key: string, fallback: T): T { try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; } }
function write(key: string, v: unknown) { try { localStorage.setItem(key, JSON.stringify(v)); if (typeof window !== "undefined") window.dispatchEvent(new Event("sdx-store")); } catch { /* storage full/blocked */ } }
import { useSyncExternalStore, useCallback } from "react";
export const isBrowser = typeof window !== "undefined";
/** Safe lazy-initialiser for state that reads localStorage: returns fallback
 * during server rendering (where localStorage does not exist). */
export function clientValue<T>(fn: () => T, fallback: T): T { try { return isBrowser ? fn() : fallback; } catch { return fallback; } }

/** The correct way to read browser-only (localStorage) data in a component:
 * useSyncExternalStore returns the server snapshot (fallback) during SSR and
 * hydration, then the real browser value afterwards — with NO hydration
 * mismatch error (React error #418), unlike a lazy useState initializer,
 * which renders different HTML on the client during hydration.
 * Every store write dispatches "sdx-store", so subscribers re-read. */
const snapshotCache = new Map<string, unknown>();
/* Server snapshots must be referentially stable per key: several call
   sites pass an inline `[]` fallback, a fresh array every render, so an
   uncached getServerSnapshot returned a new value on every call — React
   warns ("getServerSnapshot should be cached") and, in the production
   build, the shifting server snapshot surfaces as hydration error #418
   on pages that read browser values (notably /room/[code]). The fallback
   is semantically constant per key, so the first one wins. */
const serverSnapshotCache = new Map<string, unknown>();
export function refreshStore() { snapshotCache.clear(); if (isBrowser) window.dispatchEvent(new Event("sdx-store")); }
export function useBrowserValue<T>(key: string, read: () => T, fallback: T): T {
  const subscribe = useCallback((onStoreChange: () => void) => {
    const handler = () => { snapshotCache.delete(key); onStoreChange(); };
    window.addEventListener("storage", handler);
    window.addEventListener("sdx-store", handler);
    window.addEventListener("sdx-session", handler);
    return () => { window.removeEventListener("storage", handler); window.removeEventListener("sdx-store", handler); window.removeEventListener("sdx-session", handler); };
  }, [key]);
  const getSnapshot = useCallback((): T => {
    if (!snapshotCache.has(key)) snapshotCache.set(key, clientValue(read, fallback));
    return snapshotCache.get(key) as T;
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- read is keyed by `key`
  const getServerSnapshot = useCallback((): T => {
    if (!serverSnapshotCache.has(key)) serverSnapshotCache.set(key, fallback);
    return serverSnapshotCache.get(key) as T;
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- fallback is constant per key (see serverSnapshotCache)
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const AVATAR_COLORS = ["#8B5CF6", "#38BDF8", "#F97316", "#EC4899", "#22C55E", "#F59E0B", "#EF4444", "#14B8A6"];

// --- Auth ---
export function getUsers(): User[] { return read<User[]>(K.users, []); }
export function saveUsers(u: User[]) { write(K.users, u); }
export function getSession(): User | null { return read<User | null>(K.session, null); }
export function setSession(u: User | null) { write(K.session, u); }
export function logout() { setSession(null); }

/** Guest play: a no-account session that can play the full local game
 * (rooms, draft vs bots, battles, votes) in this browser only. Guests earn
 * no saved XP, no levels and no achievements, and never appear on the
 * leaderboard — those are the rewards for logging in. */
export function createGuestSession(): User {
  const n = Math.floor(1000 + Math.random() * 9000);
  const guest: User = {
    id: `guest-${uid()}`, username: `Guest-${n}`, email: "", password: "",
    avatarColor: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
    createdAt: new Date().toISOString(), isGuest: true,
  };
  const users = getUsers();
  if (!users.some((u) => u.id === guest.id)) { users.push(guest); saveUsers(users); }
  setSession(guest);
  return guest;
}
/** Drop a guest session (used when the guest logs in / signs up for real). */
export function clearGuestSession() {
  const s = getSession();
  if (s?.isGuest) setSession(null);
}

/** Level curve: 100 XP per level. Win = 100 XP, loss = 25 XP, so roughly
 * one win (or four losses) per level. Logged-in players only — guests
 * have no level. */
export function levelForXp(xp: number): { level: number; xpIntoLevel: number; xpForNext: number } {
  return { level: Math.floor(xp / 100) + 1, xpIntoLevel: xp % 100, xpForNext: 100 };
}
/** Level crossed by an XP change: the new level when the award pushed the
 * player over a 100-XP boundary, null otherwise. Pure — used by the room,
 * daily and solo-role-draft pages to decide whether to show LevelUpModal. */
export function detectLevelUp(beforeXp: number, afterXp: number): number | null {
  const before = levelForXp(beforeXp).level;
  const after = levelForXp(afterXp).level;
  return after > before ? after : null;
}
export function initials(name: string) { return name.split(/[\s_]+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase(); }

// --- Rooms ---
export function getRooms(): Room[] { return read<Room[]>(K.rooms, []); }
export function saveRooms(r: Room[]) { write(K.rooms, r); }
export function getRoom(code: string): Room | undefined { return getRooms().find((r) => r.code.toUpperCase() === code.toUpperCase()); }
export function upsertRoom(room: Room) { const rooms = getRooms(); const i = rooms.findIndex((r) => r.code === room.code); if (i >= 0) rooms[i] = room; else rooms.push(room); saveRooms(rooms); }
export function genRoomCode(): string { const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; let c = ""; for (let i = 0; i < 6; i++) c += chars[Math.floor(Math.random() * chars.length)]; return getRoom(c) ? genRoomCode() : c; }

// --- Battles / votes ---
export function getBattles(): BattleRecord[] { return read<BattleRecord[]>(K.battles, []); }
export function saveBattles(b: BattleRecord[]) { write(K.battles, b); }
export function getBattle(id: string): BattleRecord | undefined { return getBattles().find((b) => b.id === id); }
export function getVotes(): Vote[] { return read<Vote[]>(K.votes, []); }
export function saveVotes(v: Vote[]) { write(K.votes, v); }

// --- Solo Role Draft attempts (local mode) ---
// Logged-in users only — guests never record attempts and earn no XP.
// See role-draft.ts for the XP rule (+25 completion, +50 boss-win bonus).
import type { RoleDraftAttempt } from "./role-draft";
import { applyRoleDraftAward } from "./role-draft";
export function getRoleDraftAttempts(): RoleDraftAttempt[] { return read<RoleDraftAttempt[]>(K.roleDrafts, []); }
export function saveRoleDraftAttempts(a: RoleDraftAttempt[]) { write(K.roleDrafts, a); }
/** Solo Role Draft XP for one user (sum of their recorded attempts). */
export function soloXpForUser(userId: string): number {
  return getRoleDraftAttempts().filter((a) => a.userId === userId).reduce((s, a) => s + a.xp, 0);
}
/** Record a Solo Role Draft award, idempotent by draft id. Returns the XP
 * actually granted (0 when this draft was already awarded). Guests and
 * empty user ids are never recorded. */
export function recordRoleDraftAttempt(attempt: RoleDraftAttempt): number {
  const u = getUsers().find((x) => x.id === attempt.userId);
  if (!u || u.isGuest) return 0;
  const { attempts, awardedXp } = applyRoleDraftAward(getRoleDraftAttempts(), attempt);
  if (awardedXp > 0) saveRoleDraftAttempts(attempts);
  return awardedXp;
}

// --- Custom (admin-added) characters & universes ---
export function getCustomCharacters(): Character[] { return read<Character[]>(K.customChars, []); }
export function saveCustomCharacters(c: Character[]) { write(K.customChars, c); }
export function allCharacters(): Character[] { return [...CHARACTERS, ...getCustomCharacters()]; }
export function getCustomUniverses(): { id: string; name: string; color: string; tagline: string }[] { return read(K.customUniverses, []); }
export function saveCustomUniverses(u: { id: string; name: string; color: string; tagline: string }[]) { write(K.customUniverses, u); }
export function isAdmin(): boolean { return read<boolean>(K.admin, false); }
export function setAdmin(v: boolean) { write(K.admin, v); }

// --- Derived stats (computed from stored battles — the source of truth) ---
export interface PlayerStats { userId: string; username: string; battles: number; wins: number; losses: number; draws: number; xp: number; }
export const WIN_XP = 100;
export const LOSS_XP = 25;
/** Draw XP (Anime Auction §26): +50 per player on a drawn match. */
export const DRAW_XP = 50;

/** Resolve a display name: registered users win over the team name recorded on
 * the battle (a team name is shared by every player on that team, so using it
 * as a username mislabels multi-player teams and bots). */
export function playerName(userId: string, fallback: string): string {
  return getUsers().find((u) => u.id === userId)?.username || fallback;
}

/** Pure leaderboard math over a battle list. Sort: XP desc, then wins desc,
 * then battles desc, then username asc — so ties are deterministic. */
export function computeStatsForBattles(battles: BattleRecord[], names?: Map<string, string>, opts?: { excludeGuests?: boolean; guestIds?: Set<string> }): PlayerStats[] {
  const guestIds = opts?.excludeGuests ? new Set(getUsers().filter((u) => u.isGuest).map((u) => u.id)) : null;
  // Supabase-mode anonymous guests live in the DB, not localStorage — the
  // caller passes their profile ids explicitly (fetchGuestProfileIds).
  const extraGuestIds = opts?.guestIds;
  const map = new Map<string, PlayerStats>();
  const ensure = (id: string, fallbackName: string) => {
    if (!map.has(id)) map.set(id, { userId: id, username: names?.get(id) || playerName(id, fallbackName), battles: 0, wins: 0, losses: 0, draws: 0, xp: 0 });
    return map.get(id)!;
  };
  for (const b of battles) {
    if (b.winner === "D") {
      // Draw (auction §20 only): both teams played, neither won — +50 XP
      // each, one draw each. No win/loss credited to either side.
      for (const id of [...b.teamA.playerIds, ...b.teamB.playerIds]) {
        if (guestIds?.has(id) || extraGuestIds?.has(id)) continue;
        const s = ensure(id, b.teamA.playerIds.includes(id) ? b.teamA.name : b.teamB.name);
        s.battles++; s.draws++; s.xp += DRAW_XP;
      }
      continue;
    }
    const winnerIds = b.winner === "A" ? b.teamA.playerIds : b.teamB.playerIds;
    const loserIds = b.winner === "A" ? b.teamB.playerIds : b.teamA.playerIds;
    for (const id of winnerIds) { if (guestIds?.has(id) || extraGuestIds?.has(id)) continue; const s = ensure(id, b.winner === "A" ? b.teamA.name : b.teamB.name); s.battles++; s.wins++; s.xp += WIN_XP; }
    for (const id of loserIds) { if (guestIds?.has(id) || extraGuestIds?.has(id)) continue; const s = ensure(id, b.winner === "A" ? b.teamB.name : b.teamA.name); s.battles++; s.losses++; s.xp += LOSS_XP; }
  }
  return [...map.values()].sort((a, b) => b.xp - a.xp || b.wins - a.wins || b.battles - a.battles || a.username.localeCompare(b.username));
}

export function computeStats(): PlayerStats[] {
  // Guests never appear on the leaderboard — only logged-in players climb it.
  const stats = computeStatsForBattles(getBattles(), undefined, { excludeGuests: true });
  const seen = new Set(stats.map((s) => s.userId));
  for (const u of getUsers()) if (!u.isGuest && !seen.has(u.id)) stats.push({ userId: u.id, username: u.username, battles: 0, wins: 0, losses: 0, draws: 0, xp: 0 }); // include players with 0 battles
  // Solo Role Draft XP counts on the leaderboard too (battles-only math
  // stays in computeStatsForBattles — this is the only place solo XP joins).
  for (const s of stats) s.xp += soloXpForUser(s.userId);
  return stats.sort((a, b) => b.xp - a.xp || b.wins - a.wins || b.battles - a.battles || a.username.localeCompare(b.username));
}

/** One player's stats from stored battles (works for guests too — their
 * session-only numbers for the dashboard; the leaderboard uses
 * computeStats() instead, which excludes guests). */
export function statsForUser(userId: string): PlayerStats {
  const found = computeStatsForBattles(getBattles()).find((s) => s.userId === userId);
  const soloXp = soloXpForUser(userId);
  if (found) return { ...found, xp: found.xp + soloXp };
  const u = getUsers().find((x) => x.id === userId);
  return { userId, username: u?.username || playerName(userId, "Player"), battles: 0, wins: 0, losses: 0, draws: 0, xp: soloXp };
}

// --- Voting (pure validation — the same rules the Supabase cast_vote RPC enforces) ---
export type VoteError = "battle-not-found" | "not-logged-in" | "votes-closed" | "no-self-vote" | "already-voted" | null;
export function validateVote(existing: Vote[], battle: BattleRecord | undefined, voterId: string | null, category: Vote["category"], choice: "A" | "B"): VoteError {
  if (!battle) return "battle-not-found";
  if (!voterId) return "not-logged-in";
  if (battle.votesClosed) return "votes-closed";
  const myTeam = battle.teamA.playerIds.includes(voterId) ? "A" : battle.teamB.playerIds.includes(voterId) ? "B" : null;
  if (myTeam === choice) return "no-self-vote";
  if (existing.some((v) => v.battleId === battle.id && v.category === category && v.voterId === voterId)) return "already-voted";
  return null;
}
/** Append a vote if valid. Returns the error string, or null on success. */
export function castVote(battleId: string, voterId: string | null, category: Vote["category"], choice: "A" | "B"): VoteError {
  const battle = getBattle(battleId);
  const votes = getVotes();
  const err = validateVote(votes, battle, voterId, category, choice);
  if (err) return err;
  saveVotes([...votes, { battleId, category, voterId: voterId!, choice }]);
  return null;
}
/** Only a logged-in participant may close voting. Returns true if it closed. */
export function closeVoting(battleId: string, userId: string | null): boolean {
  const battles = getBattles();
  const b = battles.find((x) => x.id === battleId);
  if (!b || !userId || ![...b.teamA.playerIds, ...b.teamB.playerIds].includes(userId) || b.votesClosed) return false;
  b.votesClosed = true;
  saveBattles(battles);
  return true;
}

// --- Favourites / activity (derived from stored battles) ---
/** Pure favourite-anime over an explicit battle list (used by Supabase mode,
 * where battles come from the DB instead of localStorage). */
export function favouriteAnimeFor(battles: BattleRecord[], userId: string, characters: Character[]): string | null {
  const counts = new Map<string, number>();
  for (const b of battles) {
    const team = b.teamA.playerIds.includes(userId) ? b.teamA : b.teamB.playerIds.includes(userId) ? b.teamB : null;
    if (!team) continue;
    for (const cid of team.characterIds) { const u = characters.find((c) => c.id === cid)?.universe; if (u) counts.set(u, (counts.get(u) || 0) + 1); }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}
export function favouriteCharactersFor(battles: BattleRecord[], userId: string, n = 4): { id: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const b of battles) {
    const team = b.teamA.playerIds.includes(userId) ? b.teamA : b.teamB.playerIds.includes(userId) ? b.teamB : null;
    if (!team) continue;
    for (const cid of team.characterIds) counts.set(cid, (counts.get(cid) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([id, count]) => ({ id, count }));
}
export function favouriteAnime(userId: string): string | null {
  return favouriteAnimeFor(getBattles(), userId, allCharacters());
}
export function favouriteCharacters(userId: string, n = 4): { id: string; count: number }[] {
  return favouriteCharactersFor(getBattles(), userId, n);
}

export interface Achievement { id: string; name: string; desc: string; icon: string; }
export const ACHIEVEMENTS: Achievement[] = [
  { id: "first-draft", name: "First Draft", desc: "Complete your first draft.", icon: "draft" },
  { id: "anime-explorer", name: "Anime Explorer", desc: "Draft characters from 5 different universes.", icon: "explore" },
  { id: "team-strategist", name: "Team Strategist", desc: "Build a team with synergy 8 or higher.", icon: "strategy" },
  { id: "battle-champion", name: "Battle Champion", desc: "Win a battle.", icon: "champion" },
  { id: "perfect-draft", name: "Perfect Draft", desc: "Draft a team averaging 90+ rating.", icon: "perfect" },
  { id: "multiverse-master", name: "Multiverse Master", desc: "Win 3 battles.", icon: "master" },
  { id: "character-collector", name: "Character Collector", desc: "Draft 10 different characters.", icon: "collector" },
];

/** Pure achievement check over a battle list (testable without localStorage).
 * Achievements are DERIVED from stored records on every render — there is no
 * stored award to double-grant, and XP is only ever computed from battles. */
export function earnedAchievementsFor(battles: BattleRecord[], userId: string, characters: Character[]): string[] {
  const myBattles = battles.filter((b) => [...b.teamA.playerIds, ...b.teamB.playerIds].includes(userId));
  const myWins = myBattles.filter((b) => b.winner !== "D" && (b.winner === "A" ? b.teamA : b.teamB).playerIds.includes(userId)); // a draw is not a win for either side
  const picked = new Set<string>(); const universes = new Set<string>();
  for (const b of myBattles) { const team = b.teamA.playerIds.includes(userId) ? b.teamA : b.teamB; team.characterIds.forEach((id) => { picked.add(id); const u = characters.find((c) => c.id === id)?.universe; if (u) universes.add(u); }); }
  const out: string[] = [];
  if (myBattles.length >= 1) out.push("first-draft");
  if (universes.size >= 5) out.push("anime-explorer");
  if (myWins.length >= 1) out.push("battle-champion");
  if (myWins.length >= 3) out.push("multiverse-master");
  if (picked.size >= 10) out.push("character-collector");
  for (const b of myBattles) {
    const team = b.teamA.playerIds.includes(userId) ? b.teamA : b.teamB;
    const chars = team.characterIds.map((id) => characters.find((c) => c.id === id)).filter((c): c is Character => Boolean(c));
    if (chars.length) {
      const avgRating = chars.reduce((a, c) => a + overallRating(c.stats), 0) / chars.length;
      if (avgRating >= 90) out.push("perfect-draft");
      if (teamSynergy(chars.map((c) => c.universe), chars.map((c) => c.abilities)) >= 8) out.push("team-strategist");
    }
  }
  return [...new Set(out)];
}

export function earnedAchievements(userId: string): string[] {
  return earnedAchievementsFor(getBattles(), userId, allCharacters());
}

/** Per-achievement progress counters for the dashboard (current/target).
 * Pure — same inputs as earnedAchievementsFor. Used to render "0/5" style
 * progress next to each achievement instead of a bare locked/unlocked dot. */
export function achievementProgressFor(
  battles: BattleRecord[],
  userId: string,
  characters: Character[],
): Record<string, { current: number; target: number }> {
  const myBattles = battles.filter((b) => [...b.teamA.playerIds, ...b.teamB.playerIds].includes(userId));
  const myWins = myBattles.filter((b) => b.winner !== "D" && (b.winner === "A" ? b.teamA : b.teamB).playerIds.includes(userId)); // a draw is not a win for either side
  const picked = new Set<string>();
  const universes = new Set<string>();
  let bestSynergy = 0;
  let bestAvg = 0;
  for (const b of myBattles) {
    const team = b.teamA.playerIds.includes(userId) ? b.teamA : b.teamB;
    const chars = team.characterIds.map((id) => characters.find((c) => c.id === id)).filter((c): c is Character => Boolean(c));
    team.characterIds.forEach((id) => { picked.add(id); const u = characters.find((c) => c.id === id)?.universe; if (u) universes.add(u); });
    if (chars.length) {
      bestSynergy = Math.max(bestSynergy, teamSynergy(chars.map((c) => c.universe), chars.map((c) => c.abilities)));
      bestAvg = Math.max(bestAvg, chars.reduce((a, c) => a + overallRating(c.stats), 0) / chars.length);
    }
  }
  return {
    "first-draft": { current: Math.min(1, myBattles.length), target: 1 },
    "anime-explorer": { current: Math.min(5, universes.size), target: 5 },
    "team-strategist": { current: Math.min(8, bestSynergy), target: 8 },
    "battle-champion": { current: Math.min(1, myWins.length), target: 1 },
    "perfect-draft": { current: Math.min(90, Math.floor(bestAvg)), target: 90 },
    "multiverse-master": { current: Math.min(3, myWins.length), target: 3 },
    "character-collector": { current: Math.min(10, picked.size), target: 10 },
  };
}
