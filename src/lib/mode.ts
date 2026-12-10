// Backend mode + pure Supabase helpers — SPYDEX DRAFTX Phase 10.
// Pure functions only: no browser APIs, no network, no Supabase client.
// Unit-tested in scripts/test-logic.ts.
//
// Two modes, kept strictly separate:
//   "local"    — localStorage demo. Single browser. Passwords are plaintext
//                (demo-only, never sent anywhere). No server enforcement.
//   "supabase" — real Supabase Auth + Postgres + Realtime + RPCs. Server
//                (RLS + SECURITY DEFINER RPCs) is the source of truth.
//
// Mode is decided ONLY by the two NEXT_PUBLIC_SUPABASE_* env vars, and only
// when they look like real values — copying .env.example verbatim (placeholders
// "https://your-project.supabase.co" / "your-anon-key") must NOT switch the
// app into Supabase mode, or the app would try to talk to a fake project.

export type BackendMode = "local" | "supabase";

/** Strict check: a real Supabase project URL + a real anon key (a JWT). */
export function isRealSupabaseConfig(url: string | undefined, key: string | undefined): boolean {
  if (!url || !key) return false;
  if (url === "https://your-project.supabase.co" || key === "your-anon-key") return false;
  const urlOk =
    /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url) || // hosted project
    /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(url) || // custom domain
    /^http:\/\/(127\.0\.0\.1|localhost):54321\/?$/.test(url); // local `supabase start`
  // Anon keys are JWTs (eyJ...); accept any long non-placeholder key so a
  // future key format still works, but reject obvious placeholders.
  const keyOk = key.length >= 32 && !/your-|placeholder|example/i.test(key);
  return urlOk && keyOk;
}

export function resolveMode(url: string | undefined, key: string | undefined): BackendMode {
  return isRealSupabaseConfig(url, key) ? "supabase" : "local";
}

// ---------- RPC argument validation (mirrors the server-side checks) ----------
// These run client-side BEFORE calling an RPC so a bad call fails fast with a
// clear message. The RPC/RLS is still the real enforcement — a malicious
// client can skip these, the server cannot be skipped.

export type RpcError =
  | "supabase-not-configured"
  | "invalid-room-code"
  | "invalid-character"
  | "invalid-battle-id"
  | "invalid-category"
  | "invalid-choice"
  | "invalid-winner"
  | "invalid-points"
  | "invalid-mode"
  | "empty-team"
  | "invalid-mvp"
  | "invalid-rounds"
  | null;

export function validateRoomCode(code: string): boolean {
  return typeof code === "string" && /^[A-Z0-9]{6}$/.test(code);
}

export function validatePickArgs(roomCode: string, characterId: string): RpcError {
  if (!validateRoomCode(roomCode)) return "invalid-room-code";
  if (!characterId || typeof characterId !== "string") return "invalid-character";
  return null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(v: string): boolean { return UUID_RE.test(v); }

export function validateVoteArgs(battleId: string, category: string, choice: string): RpcError {
  if (!isUuid(battleId)) return "invalid-battle-id";
  if (!["team", "strategy", "pick"].includes(category)) return "invalid-category";
  if (!["A", "B"].includes(choice)) return "invalid-choice";
  return null;
}

export function validateCompleteBattleArgs(battleId: string, winner: string, aPoints: number, bPoints: number, mvp: string | null): RpcError {
  if (!isUuid(battleId)) return "invalid-battle-id";
  if (!["A", "B"].includes(winner)) return "invalid-winner";
  if (!Number.isInteger(aPoints) || !Number.isInteger(bPoints) || aPoints < 0 || bPoints < 0) return "invalid-points";
  if (mvp !== null && (typeof mvp !== "string" || mvp.length === 0)) return "invalid-mvp";
  return null;
}

/** Auction §20 result args (complete_auction_result, migration 0029).
 * Winner may be "D" (draw — equal scores); scores are the 0–100 §20 team
 * scores at 0.1 precision, so they need not be integers. */
export function validateCompleteAuctionResultArgs(battleId: string, winner: string, aScore: number, bScore: number, mvp: string | null): RpcError {
  if (!isUuid(battleId)) return "invalid-battle-id";
  if (!["A", "B", "D"].includes(winner)) return "invalid-winner";
  if (!Number.isFinite(aScore) || !Number.isFinite(bScore) || aScore < 0 || bScore < 0 || aScore > 100 || bScore > 100) return "invalid-points";
  if (mvp !== null && (typeof mvp !== "string" || mvp.length === 0)) return "invalid-mvp";
  return null;
}

export function validateCreateBattleArgs(roomCode: string, mode: string, teamA: string[], teamB: string[], charsA: string[], charsB: string[]): RpcError {
  if (!validateRoomCode(roomCode)) return "invalid-room-code";
  if (!["draft", "1v1", "team", "budget", "auction"].includes(mode)) return "invalid-mode";
  if (!teamA.length || !teamB.length) return "empty-team";
  // Auction only: a team may legitimately hold ZERO characters — one
  // player can win all 9 lots (the other scores 0 and loses). Every other
  // mode still needs a non-empty team on both sides.
  if (mode !== "auction" && (!charsA.length || !charsB.length)) return "empty-team";
  if ([...teamA, ...teamB, ...charsA, ...charsB].some((x) => typeof x !== "string" || x.length === 0)) return "invalid-character";
  return null;
}

/** Auction bid args, client-side (the place_auction_bid RPC is the real
 * enforcement — this only fails fast with a clear message). */
export function validateAuctionBidArgs(roomCode: string, amount: number): RpcError {
  if (!validateRoomCode(roomCode)) return "invalid-room-code";
  if (!Number.isInteger(amount) || amount < 1) return "invalid-points";
  return null;
}

export interface BattleRoundInput { round: number; text: string; aScore?: number; bScore?: number; }
export function validateRoundsArgs(battleId: string, rounds: BattleRoundInput[]): RpcError {
  if (!isUuid(battleId)) return "invalid-battle-id";
  if (!Array.isArray(rounds) || rounds.length === 0) return "invalid-rounds";
  if (rounds.some((r) => !Number.isInteger(r.round) || r.round < 1 || typeof r.text !== "string" || r.text.length === 0)) return "invalid-rounds";
  return null;
}

/** Team size a room mode allows. 1v1 is one character each; budget is a
 * fixed 5-pick team. Auction rooms still carry teamSize 5 as a legacy
 * room field (the rooms.team_size column requires 1–5) — but the Classic
 * auction engine itself has NO team cap: a player may win any number of
 * the 9 lots. Draft/team take the requested size (clamped 1–5). Used by
 * the create page so a "1v1" room can never draft a 5-character team
 * (audit defect, Phase 0). */
export function resolveTeamSizeForMode(mode: string, requested: number): number {
  if (mode === "budget" || mode === "auction") return BUDGET_TEAM_SIZE;
  if (mode === "1v1") return 1;
  const n = Math.floor(requested);
  if (!Number.isFinite(n)) return 1;
  return Math.min(5, Math.max(1, n));
}

// ---------- Rebuilding local DraftState from Supabase rows ----------
// The DB is the source of truth in Supabase mode. Turn order there is JOIN
// order with snake reversal per round (see make_draft_pick in migration
// 0002) — NOT the seeded shuffle local mode uses. This builder reproduces
// exactly the order the RPC enforces, so the UI can never show a different
// "active player" than the server will accept.
import type { DraftState } from "./draft";
import { BUDGET_TEAM_SIZE } from "./rating";

export interface DbRoomRow {
  code: string; status: string; paused: boolean;
  current_round: number; current_turn_index: number; team_size: number;
  budget?: number | null;
}
export interface DbPickRow { user_id: string; character_id: string; pick_order: number; }

export function buildDraftStateFromDb(
  room: DbRoomRow,
  playerIdsInJoinOrder: string[],
  picks: DbPickRow[],
  prices?: Record<string, number>,
): DraftState {
  const byPlayer: Record<string, string[]> = Object.fromEntries(playerIdsInJoinOrder.map((p) => [p, [] as string[]]));
  const sorted = [...picks].sort((a, b) => a.pick_order - b.pick_order);
  for (const p of sorted) {
    if (byPlayer[p.user_id]) byPlayer[p.user_id] = [...byPlayer[p.user_id], p.character_id];
    else byPlayer[p.user_id] = [p.character_id];
  }
  const pickedCharacterIds = sorted.map((p) => p.character_id);
  const totalPicks = pickedCharacterIds.length;
  const complete = room.status === "finished" || totalPicks >= playerIdsInJoinOrder.length * room.team_size;
  return {
    players: playerIdsInJoinOrder,
    turnOrder: [...playerIdsInJoinOrder],
    picks: byPlayer,
    pickedCharacterIds,
    currentTurnIndex: complete ? 0 : room.current_turn_index,
    round: complete ? room.team_size : Math.max(1, room.current_round),
    totalRounds: room.team_size,
    paused: room.paused,
    status: complete ? "complete" : room.status === "drafting" ? "drafting" : "lobby",
    ...(room.budget ? { budget: room.budget, prices: prices || {} } : {}),
  };
}
