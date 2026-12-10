// Supabase integration — SPYDEX DRAFTX Phase 10.
// Real backend when NEXT_PUBLIC_SUPABASE_URL + NEXT_PUBLIC_SUPABASE_ANON_KEY
// are set to REAL values (see lib/mode.ts). Local demo mode otherwise.
//
// SECURITY RULES (never break these):
// - The anon key is the ONLY key this frontend ever uses. There is no
//   service-role key anywhere in this repo, in .env.example, or in docs.
// - Server-side enforcement lives in RLS + the SECURITY DEFINER RPCs
//   (migrations 0001–0003). The client-side validators in lib/mode.ts only
//   fail fast with clear messages; they are not a security boundary.
// - Local-mode passwords are plaintext in localStorage (demo-only). In
//   Supabase mode passwords go ONLY to supabase.auth — never to localStorage,
//   never to our own tables.
import { createClient, type SupabaseClient, type User as SupabaseUser } from "@supabase/supabase-js";
import { isRealSupabaseConfig, resolveMode, type BackendMode, validateRoomCode, validatePickArgs, validateVoteArgs, validateCompleteBattleArgs, validateCompleteAuctionResultArgs, validateCreateBattleArgs, validateRoundsArgs, validateAuctionBidArgs, type BattleRoundInput } from "./mode";
import type { Room, BattleRecord, Vote } from "./store";
import type { Character } from "./data";
import { priceOfStats } from "./rating";
import { dbAuctionToState, type AuctionState, type DbAuctionStateRow } from "./auction";

export function isSupabaseConfigured(): boolean {
  return isRealSupabaseConfig(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

/** "supabase" only when the env vars are real values; "local" otherwise. */
export function getBackendMode(): BackendMode {
  return resolveMode(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

let client: SupabaseClient | null = null;
export function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!client) {
    // PKCE flow for OAuth: Supabase returns a `code` query parameter that
    // /auth/callback exchanges for a session. (Without this, supabase-js
    // defaults to the implicit flow — tokens in the URL hash — and the
    // callback page would wrongly report "no sign-in code was returned"
    // even on a successful Google sign-in.)
    client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { flowType: "pkce" } });
  }
  return client;
}

// ---------- Profiles ----------

export interface DbProfile {
  id: string; username: string; avatar_url: string | null; avatar_color: string;
  favourite_anime: string | null; is_admin: boolean; created_at: string; updated_at: string;
  /** Anonymous guest account — earns no levels and never appears on the leaderboard. */
  is_guest?: boolean;
}

export async function fetchProfile(userId: string): Promise<DbProfile | null> {
  const sb = getSupabase(); if (!sb) return null;
  const { data, error } = await sb.from("profiles").select("*").eq("id", userId).maybeSingle();
  if (error || !data) return null;
  return data as DbProfile;
}

/** Resolve a profile by username, case-insensitively: exact match first,
 * then a case-insensitive fallback ("sumit" finds "Sumit"). Usernames are
 * unique in the DB, but only case-sensitively (audit Phase 1.9), so when
 * two case-variants exist the fallback takes the first match. The ilike
 * pattern escapes %/_ so a username can't act as a wildcard. */
export async function fetchProfileByUsername(username: string): Promise<DbProfile | null> {
  const sb = getSupabase(); if (!sb) return null;
  const name = username.trim();
  if (!name) return null;
  const { data: exact } = await sb.from("profiles").select("*").eq("username", name).maybeSingle();
  if (exact) return exact as DbProfile;
  const pattern = name.replace(/[%_\\]/g, "\\$&");
  const { data } = await sb.from("profiles").select("*").ilike("username", pattern).limit(1);
  if (!data?.length) return null;
  return data[0] as DbProfile;
}

/** Create the profile row for a newly signed-up user. Never sets is_admin
 * (DB default false + insert policy + trigger forbid self-escalation). */
export async function ensureProfile(userId: string, username: string, avatarColor: string): Promise<DbProfile | null> {
  const sb = getSupabase(); if (!sb) return null;
  const { data, error } = await sb.from("profiles")
    .upsert({ id: userId, username, avatar_color: avatarColor, is_admin: false }, { onConflict: "id", ignoreDuplicates: true })
    .select().single();
  if (error) return fetchProfile(userId);
  return data as DbProfile;
}

export async function updateProfile(userId: string, patch: { username?: string; avatar_color?: string; avatar_url?: string | null; favourite_anime?: string | null }): Promise<boolean> {
  const sb = getSupabase(); if (!sb) return false;
  const { error } = await sb.from("profiles").update(patch).eq("id", userId);
  return !error;
}

// ---------- Auth ----------

export interface AuthResult { ok: boolean; error?: string; needsConfirmation?: boolean; userId?: string; }

export async function signUpWithSupabase(email: string, password: string, username: string, avatarColor: string): Promise<AuthResult> {
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.auth.signUp({
    email, password,
    options: { data: { username, avatar_color: avatarColor } },
  });
  if (error) return { ok: false, error: error.message };
  // With email confirmation ON (Supabase default), there is no session yet.
  if (!data.session) return { ok: true, needsConfirmation: true, userId: data.user?.id };
  if (data.user) await ensureProfile(data.user.id, username, avatarColor);
  return { ok: true, userId: data.user?.id };
}

export async function signInWithSupabase(email: string, password: string): Promise<AuthResult> {
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) return { ok: false, error: error.message };
  if (data.user) {
    const profile = await fetchProfile(data.user.id);
    if (!profile) {
      const meta = data.user.user_metadata as { username?: string; avatar_color?: string } | undefined;
      await ensureProfile(data.user.id, meta?.username || data.user.email?.split("@")[0] || "Player", meta?.avatar_color || "#f2a0bc");
    }
  }
  return { ok: true, userId: data.user?.id };
}

/** OAuth sign-in (Google / Apple). The provider must be enabled in the
 * Supabase dashboard (Authentication → Providers) with its own client
 * credentials — otherwise Supabase returns "provider not enabled" and the
 * caller shows a plain-language message. On success the browser leaves
 * for the provider and returns to /auth/callback. */
export async function signInWithOAuthProvider(provider: "google" | "apple"): Promise<AuthResult> {
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.auth.signInWithOAuth({
    provider,
    options: { redirectTo: `${window.location.origin}/auth/callback` },
  });
  if (error) return { ok: false, error: error.message };
  if (data?.url && typeof window !== "undefined") window.location.href = data.url;
  return { ok: true };
}

export async function signOutSupabase(): Promise<void> {
  const sb = getSupabase(); if (sb) await sb.auth.signOut();
}

/** Guest play with friends (Supabase mode): an anonymous Supabase account.
 * Anonymous users get a real auth.uid(), so rooms, joins, picks and battles
 * all work through the existing RLS/RPCs. The handle_new_user trigger
 * (migration 0007) creates their profile with a Guest- name and is_guest.
 * Requires "Allow anonymous sign-ins" ON in Supabase Auth settings. */
export async function signInAnonymouslyWithSupabase(): Promise<AuthResult> {
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.auth.signInAnonymously();
  if (error) return { ok: false, error: error.message };
  if (data.user) {
    // The trigger creates the profile in the same transaction, but keep a
    // backstop in case it ever lags: a uuid-derived Guest- name.
    const profile = await fetchProfile(data.user.id);
    if (!profile) await ensureProfile(data.user.id, `Guest-${data.user.id.replace(/-/g, "").slice(0, 8)}`, "#f2a0bc");
  }
  return { ok: true, userId: data.user?.id };
}

/** User ids of anonymous guest profiles, for keeping guests off the
 * leaderboard. Returns [] on any error (e.g. before migration 0007). */
export async function fetchGuestProfileIds(): Promise<string[]> {
  const sb = getSupabase(); if (!sb) return [];
  const { data, error } = await sb.from("profiles").select("id").eq("is_guest", true).limit(500);
  if (error || !data) return [];
  return (data as { id: string }[]).map((r) => r.id);
}

export async function resetPasswordWithSupabase(email: string): Promise<AuthResult> {
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const redirectTo = typeof window !== "undefined" ? `${window.location.origin}/login` : undefined;
  const { error } = await sb.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/** Re-send the signup confirmation email (for users who never confirmed). */
export async function resendConfirmationEmail(email: string): Promise<AuthResult> {
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { error } = await sb.auth.resend({ type: "signup", email });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/** Turn raw Supabase Auth errors into plain-language messages. Supabase's
 * free plan only allows a few auth emails per hour, so repeated
 * signups/resets quickly hit "email rate limit exceeded" — the user just
 * needs to wait about an hour, not a new password. */
export function friendlyAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("rate limit") || m.includes("over_email")) return "Too many emails sent — please wait about an hour, then try again. Your account is safe, nothing is broken.";
  if (m.includes("email not confirmed") || m.includes("not confirmed")) return "Please confirm your email first — check your inbox (and spam) for the confirmation link, then log in again.";
  if (m.includes("invalid login credentials")) return "Wrong email or password. If you just signed up, confirm your email first, then try again.";
  if (m.includes("already registered") || m.includes("already exists")) return "This email already has an account — try logging in instead, or use Forgot password.";
  return message;
}

export async function getSupabaseAuthUser(): Promise<SupabaseUser | null> {
  const sb = getSupabase(); if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session?.user ?? null;
}

// ---------- RPC wrappers (server-side enforcement) ----------

export interface RpcResult<T = Record<string, unknown>> { ok: boolean; error?: string; data?: T; }

function rpcError(e: unknown): string {
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return "rpc-failed";
}

/** Draft pick — validated + enforced server-side by make_draft_pick. */
export async function rpcMakeDraftPick(roomCode: string, characterId: string): Promise<RpcResult<{ pick_order?: number; round?: number }>> {
  const localErr = validatePickArgs(roomCode, characterId);
  if (localErr) return { ok: false, error: localErr };
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("make_draft_pick", { p_room: roomCode, p_character: characterId });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string; pick_order?: number; round?: number } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true, data: d };
}

/** Vote — enforced server-side by cast_vote (no self-vote, one per category). */
export async function rpcCastVote(battleId: string, category: "team" | "strategy" | "pick", choice: "A" | "B"): Promise<RpcResult> {
  const localErr = validateVoteArgs(battleId, category, choice);
  if (localErr) return { ok: false, error: localErr };
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("cast_vote", { p_battle: battleId, p_category: category, p_choice: choice });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true };
}

/** Close voting — participant-only, idempotent (migration 0003). */
export async function rpcCloseVoting(battleId: string): Promise<RpcResult> {
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("close_voting", { p_battle: battleId });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true };
}

/** Record battle rounds — participant-only, once per battle (migration 0003). */
export async function rpcRecordBattleRounds(battleId: string, rounds: BattleRoundInput[]): Promise<RpcResult> {
  const localErr = validateRoundsArgs(battleId, rounds);
  if (localErr) return { ok: false, error: localErr };
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const payload = rounds.map((r) => ({ round_no: r.round, log_text: r.text, a_score: r.aScore ?? 0, b_score: r.bScore ?? 0 }));
  const { data, error } = await sb.rpc("record_battle_rounds", { p_battle: battleId, p_rounds: payload });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true };
}

/** Create a battle + its two teams — member-only (migration 0002). */
export async function rpcCreateBattle(roomCode: string, mode: string, seed: string, teamA: string[], teamB: string[], charsA: string[], charsB: string[]): Promise<RpcResult<{ battle_id?: string }>> {
  const localErr = validateCreateBattleArgs(roomCode, mode, teamA, teamB, charsA, charsB);
  if (localErr) return { ok: false, error: localErr };
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("create_battle", {
    p_room: roomCode, p_mode: mode, p_seed: seed,
    p_team_a: teamA, p_team_b: teamB, p_chars_a: charsA, p_chars_b: charsB,
  });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string; battle_id?: string } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true, data: d };
}

/** Complete a battle — records the result + XP exactly once (idempotent). */
export async function rpcCompleteBattle(battleId: string, winner: "A" | "B", aPoints: number, bPoints: number, mvp: string | null, explanation: string): Promise<RpcResult> {
  const localErr = validateCompleteBattleArgs(battleId, winner, aPoints, bPoints, mvp);
  if (localErr) return { ok: false, error: localErr };
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("complete_battle", {
    p_battle: battleId, p_winner: winner, p_a_points: aPoints, p_b_points: bPoints, p_mvp: mvp, p_explanation: explanation,
  });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true };
}

// ---------- Daily Missions (Supabase mode, migration 0023 — LIVE) ----------

/** Claim one completed daily mission. The server RPC recomputes progress
 * from the DB and pays XP exactly once (mission_claims PK is the token);
 * the client only names the mission and the local date key. XP is never
 * awarded from the browser. Returns the XP paid on success. */
export async function rpcClaimMission(missionId: string, dateKey: string): Promise<RpcResult<{ xp?: number }>> {
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("claim_mission", { p_mission_id: missionId, p_date: dateKey });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string; xp?: number } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true, data: d };
}

/** Mission ids already claimed by the caller on one date (own rows only,
 * per the mission_claims read-own policy). Empty when nothing claimed. */
export async function fetchClaimedMissions(dateKey: string): Promise<string[]> {
  const sb = getSupabase(); if (!sb) return [];
  const { data, error } = await sb.from("mission_claims").select("mission_id").eq("claim_date", dateKey);
  if (error || !data) return [];
  return (data as { mission_id: string }[]).map((r) => r.mission_id);
}

// ---------- Character Auction (Supabase mode, migration 0009) ----------

/** Fetch the auction state row for a room (null = no auction started).
 * The row is mapped to the local AuctionState shape; `players` come from
 * the room's player list (join order) — the row itself stores no order. */
export async function fetchAuctionState(code: string, playerIds: string[]): Promise<AuctionState | null> {
  const sb = getSupabase(); if (!sb) return null;
  const { data, error } = await sb.from("auction_states").select("*").eq("room_code", code.toUpperCase()).maybeSingle();
  if (error || !data) return null;
  return dbAuctionToState(data as DbAuctionStateRow, playerIds);
}

/** Start the auction (host only) — the SERVER picks the 9-character
 * sequence (migration 0029) and stores it in auction_secrets; the client
 * never supplies or sees the pool. Creates the auction_states row + sets
 * the room to drafting, atomically. */
export async function rpcStartAuction(roomCode: string): Promise<RpcResult> {
  if (!validateRoomCode(roomCode)) return { ok: false, error: "invalid-room-code" };
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("start_auction", { p_room: roomCode });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true };
}

/** Place a bid — validated + enforced server-side by place_auction_bid
 * (exact +$1, turn, balance, lot still open, lot index + version match).
 * `idempotencyKey` is a fresh uuid per click: a retried request replays
 * the stored result instead of placing a second bid. `lotIndex` /
 * `expectedVersion` guard against acting on a lot that already moved on. */
export async function rpcPlaceAuctionBid(roomCode: string, amount: number, idempotencyKey: string, lotIndex: number, expectedVersion?: number | null): Promise<RpcResult<{ amount?: number; version?: number }>> {
  const localErr = validateAuctionBidArgs(roomCode, amount);
  if (localErr) return { ok: false, error: localErr };
  if (!idempotencyKey || idempotencyKey.length < 8) return { ok: false, error: "invalid-idempotency-key" };
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("place_auction_bid", { p_room: roomCode, p_amount: amount, p_idempotency_key: idempotencyKey, p_lot_index: lotIndex, p_expected_version: expectedVersion ?? null });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string; amount?: number; version?: number } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true, data: d };
}

/** PASS — settles the current lot at once (highest bidder wins, or the
 * opponent takes it for $0 with no bids). Same idempotency / lot-index /
 * version guards as a bid: a retried PASS replays instead of settling a
 * second lot. */
export async function rpcPassAuctionLot(roomCode: string, idempotencyKey: string, lotIndex: number, expectedVersion?: number | null): Promise<RpcResult<{ done?: boolean; winner?: string | null; amount?: number | null }>> {
  if (!validateRoomCode(roomCode)) return { ok: false, error: "invalid-room-code" };
  if (!idempotencyKey || idempotencyKey.length < 8) return { ok: false, error: "invalid-idempotency-key" };
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("pass_auction_lot", { p_room: roomCode, p_idempotency_key: idempotencyKey, p_lot_index: lotIndex, p_expected_version: expectedVersion ?? null });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string; done?: boolean; winner?: string | null; amount?: number | null } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true, data: d };
}

/** Complete an auction match with the §20 Power Scaling result
 * (migration 0029). The server RECOMPUTES both team scores from the
 * stored teams + character_ratings and rejects a submission that does
 * not match — the client proposes, the server decides. Winner "D" is a
 * draw (+50 XP each). XP is awarded exactly once (the battle_results row
 * is the token, 0022 pattern). */
export async function rpcCompleteAuctionResult(battleId: string, winner: "A" | "B" | "D", aScore: number, bScore: number, mvp: string | null, explanation: string): Promise<RpcResult<{ winner?: string; score_a?: number; score_b?: number; mvp?: string | null }>> {
  const localErr = validateCompleteAuctionResultArgs(battleId, winner, aScore, bScore, mvp);
  if (localErr) return { ok: false, error: localErr };
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("complete_auction_result", {
    p_battle: battleId, p_winner: winner, p_a_score: aScore, p_b_score: bScore, p_mvp: mvp, p_explanation: explanation,
  });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string; winner?: string; score_a?: number; score_b?: number; mvp?: string | null } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true, data: d };
}

/** Rematch — creates a FRESH room (new code = new match session) for the
 * same two players after an auction finishes, and records its code on the
 * old room so the other player can find it. Old room, auction state and
 * battle history are untouched. */
export async function rpcRematchAuction(roomCode: string): Promise<RpcResult<{ new_code?: string }>> {
  if (!validateRoomCode(roomCode)) return { ok: false, error: "invalid-room-code" };
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("rematch_auction", { p_room: roomCode });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string; new_code?: string } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true, data: d };
}

/** Close the current lot once its timer has expired — timer expiry is an
 * automatic PASS by the active player (highest bidder wins, or the
 * opponent takes it for $0 with no bids) and the next lot starts. Either
 * player's client may call it; the RPC is naturally idempotent (the second
 * caller sees the new lot still open and gets 'lot-open'). */
export async function rpcCloseAuctionLot(roomCode: string): Promise<RpcResult<{ done?: boolean; winner?: string | null; amount?: number | null }>> {
  if (!validateRoomCode(roomCode)) return { ok: false, error: "invalid-room-code" };
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("close_auction_lot", { p_room: roomCode });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string; done?: boolean; winner?: string | null; amount?: number | null } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true, data: d };
}

/** Use a special ability — server-validated by use_auction_ability
 * (migration 0030). Steal: `targetCharacterId` must be in the opponent's
 * drafted wins; ownership transfers, the original purchase stays in
 * history, no cash moves. +5 Cash: +$5, total capped at starting budget
 * + $5. Same idempotency / version guards as a bid. */
export async function rpcUseAuctionAbility(roomCode: string, ability: "steal" | "plus5", targetCharacterId: string | null, idempotencyKey: string, expectedVersion?: number | null): Promise<RpcResult<{ ability?: string; granted?: number; balance?: number; character?: string; originalPrice?: number | null; version?: number }>> {
  if (!validateRoomCode(roomCode)) return { ok: false, error: "invalid-room-code" };
  if (!idempotencyKey || idempotencyKey.length < 8) return { ok: false, error: "invalid-idempotency-key" };
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("use_auction_ability", { p_room: roomCode, p_ability: ability, p_target_character: targetCharacterId, p_idempotency_key: idempotencyKey, p_expected_version: expectedVersion ?? null });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string; ability?: string; granted?: number; balance?: number; character?: string; originalPrice?: number | null; version?: number } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true, data: d };
}

/** Log a cosmetic interaction — validated by log_auction_interaction
 * (migration 0030): 15 s cooldown per item per player, 3 uses per match,
 * 4 s effect. Cosmetic only — the RPC can never change the timer, a
 * balance, wins or the result. */
export async function rpcLogAuctionInteraction(roomCode: string, kind: "flashbang" | "tomato" | "fat-seal" | "filter", idempotencyKey: string): Promise<RpcResult<{ effect?: { id?: string; kind?: string; fromPlayerId?: string; at?: number; expiresAt?: number }; version?: number }>> {
  if (!validateRoomCode(roomCode)) return { ok: false, error: "invalid-room-code" };
  if (!idempotencyKey || idempotencyKey.length < 8) return { ok: false, error: "invalid-idempotency-key" };
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("log_auction_interaction", { p_room: roomCode, p_kind: kind, p_idempotency_key: idempotencyKey });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string; effect?: { id?: string; kind?: string; fromPlayerId?: string; at?: number; expiresAt?: number }; version?: number } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true, data: d };
}

/** Cast a Player Voting vote (§21) — one vote per player per battle. */
export async function rpcSubmitAuctionVote(battleId: string, choice: "A" | "B"): Promise<RpcResult<{ choice?: string }>> {
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("submit_auction_vote", { p_battle: battleId, p_choice: choice });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string; choice?: string } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true, data: d };
}

/** Complete an auction match with an alternative result method (§21):
 * Host Judging (host picks A/B/DRAW) or Player Voting (votes decide, a
 * split 1–1 falls back to the §20 score). The server recomputes the §20
 * scores and validates the winner against the method's rule — the client
 * proposes, the server decides. XP is the same +100/+25/+50, exactly once. */
export async function rpcCompleteAuctionResultAlternate(battleId: string, method: "host-judging" | "player-voting", winner: "A" | "B" | "D", explanation: string): Promise<RpcResult<{ winner?: string; score_a?: number; score_b?: number; mvp?: string | null; method?: string }>> {
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("complete_auction_result_alternate", {
    p_battle: battleId, p_method: method, p_winner: winner, p_explanation: explanation,
  });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string; winner?: string; score_a?: number; score_b?: number; mvp?: string | null; method?: string } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true, data: d };
}

/** Read the Player Voting votes for a battle (§21) — room members only. */
export async function rpcGetAuctionVotes(battleId: string): Promise<RpcResult<{ votes?: { voter_id?: string; choice?: string }[] }>> {
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("get_auction_votes", { p_battle: battleId });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string; votes?: { voter_id?: string; choice?: string }[] } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true, data: d };
}

/** Server clock (migration 0012) — the database server's current time in
 * ms. The room page subtracts its own Date.now() to get the server/client
 * clock offset and applies it to the auction lot countdown, so a slow
 * device clock can't make a closed lot look open. Returns null when the
 * RPC is unavailable (e.g. migration 0012 not run yet) — callers fall back
 * to offset 0, the previous behaviour. */
export async function fetchServerNowMs(): Promise<number | null> {
  const sb = getSupabase(); if (!sb) return null;
  const { data, error } = await sb.rpc("server_now");
  if (error || typeof data !== "string") return null;
  const ms = new Date(data).getTime();
  return Number.isFinite(ms) ? ms : null;
}

// ---------- Daily Draft (Supabase mode, migration 0013) ----------

export interface DailyAttemptRow {
  id: string; user_id: string; play_date: string; day_number: number; universe: string;
  deck: string[]; skipped_card: string | null; team: string[]; captain_id: string | null;
  vice_captain_id: string | null; score: number; battle_id: string | null;
  result: "win" | "loss" | null; created_at: string;
}
export interface DailyLeaderboardRow { username: string; score: number; result: string; created_at: string; }

/** The caller's own attempt for a date (null = not played yet). RLS on
 * daily_draft_attempts only ever returns the caller's own rows. */
export async function fetchDailyAttempt(playDate: string): Promise<DailyAttemptRow | null> {
  const sb = getSupabase(); if (!sb) return null;
  const { data, error } = await sb.from("daily_draft_attempts").select("*").eq("play_date", playDate).maybeSingle();
  if (error || !data) return null;
  return data as DailyAttemptRow;
}

/** Top 50 scores for a date, via the get_daily_leaderboard RPC (the
 * attempts table has no public read policy — the RPC is the only way to
 * see other players' attempts, and it excludes guests). */
export async function fetchDailyLeaderboard(playDate: string): Promise<DailyLeaderboardRow[]> {
  const sb = getSupabase(); if (!sb) return [];
  const { data, error } = await sb.rpc("get_daily_leaderboard", { p_date: playDate });
  if (error || !data) return [];
  return data as DailyLeaderboardRow[];
}

/** Same RPC as fetchDailyLeaderboard, but surfaces the failure instead of
 * swallowing it — the /daily page needs to tell a failed board apart from
 * an empty one (defect 5: the spinner stuck because failures were silent
 * and the loading flag was never cleared). */
export async function fetchDailyLeaderboardResult(playDate: string): Promise<{ rows: DailyLeaderboardRow[]; error: string | null }> {
  const sb = getSupabase(); if (!sb) return { rows: [], error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("get_daily_leaderboard", { p_date: playDate });
  if (error || !data) return { rows: [], error: error ? rpcError(error) : "rpc-failed" };
  return { rows: data as DailyLeaderboardRow[], error: null };
}

export interface DailySubmitInput {
  playDate: string; dayNumber: number; universe: string; deck: string[]; skipped: string;
  team: string[]; captain: string; vice: string; score: number;
  winner: "A" | "B"; aPoints: number; bPoints: number; mvp: string | null;
  explanation: string; rounds: BattleRoundInput[]; seed: string; rival: string[];
}

/** Submit a finished Daily Draft — the server validates the deck/team/
 * roles/score, creates the battle + awards XP, and locks the day in one
 * transaction (migration 0013). Guests must not call this: the RPC
 * rejects them with 'guest-mode' and the client records locally instead. */
export async function rpcSubmitDailyAttempt(input: DailySubmitInput): Promise<RpcResult<{ battle_id?: string }>> {
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("submit_daily_attempt", {
    p_play_date: input.playDate, p_day_number: input.dayNumber, p_universe: input.universe,
    p_deck: input.deck, p_skipped: input.skipped, p_team: input.team,
    p_captain: input.captain, p_vice: input.vice, p_score: input.score,
    p_winner: input.winner, p_a_points: input.aPoints, p_b_points: input.bPoints,
    p_mvp: input.mvp, p_explanation: input.explanation,
    p_rounds: input.rounds.map((r) => ({ round: r.round, text: r.text, aScore: r.aScore ?? 0, bScore: r.bScore ?? 0 })),
    p_seed: input.seed, p_rival: input.rival,
  });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string; battle_id?: string } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true, data: d };
}

// ---------- Rooms (Supabase mode) ----------

export interface DbRoomRow {
  code: string; name: string; host_id: string; mode: "draft" | "1v1" | "team" | "budget" | "auction";
  universe_id: string | null; team_size: number; player_limit: number; timer_sec: number;
  is_public: boolean; status: "lobby" | "drafting" | "battle" | "finished";
  paused: boolean; current_turn_index: number; current_round: number; created_at: string;
  budget: number | null;
  auction_balance: number | null;
  /** Modes (migration 0030): null on rows written before modes existed (= Classic). */
  auction_mode?: string | null;
  auction_config?: Record<string, unknown> | null;
  is_practice?: boolean | null;
}
export interface DbRoomPlayerRow { user_id: string; joined_at: string; username?: string; }
export interface DbPickRow { user_id: string; character_id: string; pick_order: number; }

export async function fetchPublicRooms(): Promise<(DbRoomRow & { playerCount: number; hostName: string })[]> {
  const sb = getSupabase(); if (!sb) return [];
  const { data: rooms, error } = await sb.from("rooms").select("*").eq("is_public", true).eq("status", "lobby").order("created_at", { ascending: false }).limit(50);
  if (error || !rooms) return [];
  const out: (DbRoomRow & { playerCount: number; hostName: string })[] = [];
  for (const r of rooms as DbRoomRow[]) {
    const { data: players } = await sb.from("room_players").select("user_id").eq("room_code", r.code);
    const host = await fetchProfile(r.host_id);
    out.push({ ...r, playerCount: players?.length ?? 0, hostName: host?.username || "Host" });
  }
  return out;
}

export async function fetchRoomByCode(code: string): Promise<{ room: DbRoomRow; players: DbRoomPlayerRow[]; picks: DbPickRow[] } | null> {
  const sb = getSupabase(); if (!sb) return null;
  // Defect 12: the room row, the player list and the picks are fetched in
  // ONE batch — players/picks only need the code, so awaiting the room
  // row first cost a whole sequential round trip on every call, and this
  // call runs every 1.5 s (room poll) + on every Realtime event + after
  // every join/start. The profiles lookup still follows (it needs the
  // player ids), so a call is 2 round trips now, not 3–4.
  const [roomRes, playersRes, picksRes] = await Promise.all([
    sb.from("rooms").select("*").eq("code", code.toUpperCase()).maybeSingle(),
    sb.from("room_players").select("user_id, joined_at").eq("room_code", code.toUpperCase()).order("joined_at", { ascending: true }),
    sb.from("draft_picks").select("user_id, character_id, pick_order").eq("room_code", code.toUpperCase()).order("pick_order", { ascending: true }),
  ]);
  let row = !roomRes.error ? roomRes.data : null;
  if (!row) {
    // Private rooms are invisible to non-members under RLS ("read rooms"),
    // so a friend could never discover one to join it. Look the room up by
    // exact code instead — the code itself is the secret (migration 0006).
    // room_players / draft_picks SELECTs are open, so only the rooms row
    // needs this fallback.
    const { data: rpcRows } = await sb.rpc("get_room_by_code", { p_code: code.toUpperCase() });
    row = ((rpcRows as DbRoomRow[] | null) || [])[0] || null;
  }
  if (!row) return null;
  const players = playersRes.data;
  const picks = picksRes.data;
  const rows = (players ?? []) as DbRoomPlayerRow[];
  if (rows.length) {
    const { data: profiles } = await sb.from("profiles").select("id, username").in("id", rows.map((p) => p.user_id));
    const names = new Map((profiles ?? []).map((p: { id: string; username: string }) => [p.id, p.username]));
    for (const p of rows) p.username = names.get(p.user_id) || "Player";
  }
  return { room: row as DbRoomRow, players: rows, picks: (picks ?? []) as DbPickRow[] };
}

/** Convert a DB room into the local Room shape the room page renders. */
export function dbRoomToRoom(db: DbRoomRow, players: DbRoomPlayerRow[], hostName: string): Room {
  return {
    code: db.code, name: db.name, hostId: db.host_id, hostName,
    mode: db.mode, universe: db.universe_id || "all", teamSize: db.team_size, rounds: db.team_size,
    timerSec: db.timer_sec, playerLimit: db.player_limit, isPublic: db.is_public,
    budget: db.budget ?? null,
    auctionBalance: db.auction_balance ?? null,
    rematchCode: (db as { rematch_code?: string | null }).rematch_code ?? null,
    auctionMode: ((db.auction_mode as Room["auctionMode"]) || "classic"),
    auctionConfig: (db.auction_config as Room["auctionConfig"]) ?? null,
    isPractice: db.is_practice ?? false,
    status: db.status, players: players.map((p) => ({ id: p.user_id, name: p.username || "Player" })),
    draft: null, auction: null, createdAt: db.created_at,
  };
}

export async function createRoomInDb(input: {
  code: string; name: string; hostId: string; mode: "draft" | "1v1" | "team" | "budget" | "auction";
  universe: string; teamSize: number; playerLimit: number; timerSec: number; isPublic: boolean;
  budget?: number | null;
  auctionBalance?: number | null;
  /** Anime Auction mode (§27) + host Custom settings (§28). */
  auctionMode?: string | null;
  auctionConfig?: Record<string, unknown> | null;
  isPractice?: boolean | null;
}): Promise<{ ok: boolean; error?: string }> {
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { error } = await sb.from("rooms").insert({
    code: input.code, name: input.name, host_id: input.hostId, mode: input.mode,
    universe_id: input.universe === "all" ? null : input.universe,
    team_size: input.teamSize, player_limit: input.playerLimit, timer_sec: input.timerSec,
    is_public: input.isPublic, status: "lobby", budget: input.budget ?? null,
    auction_balance: input.auctionBalance ?? null,
    auction_mode: input.auctionMode ?? "classic",
    auction_config: input.auctionConfig ?? {},
    is_practice: input.isPractice ?? false,
  });
  if (error) return { ok: false, error: error.message };
  const { error: joinErr } = await sb.from("room_players").insert({ room_code: input.code, user_id: input.hostId });
  if (joinErr) return { ok: false, error: joinErr.message };
  return { ok: true };
}

export async function joinRoomInDb(code: string, userId: string): Promise<{ ok: boolean; error?: string }> {
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { error } = await sb.from("room_players").insert({ room_code: code.toUpperCase(), user_id: userId });
  if (error) {
    // Unique violation = already a member (the DB is the backstop).
    if (String(error.code) === "23505" || /duplicate/i.test(error.message)) return { ok: true };
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

export async function updateRoomInDb(code: string, patch: Partial<{ status: string; paused: boolean }>): Promise<boolean> {
  const sb = getSupabase(); if (!sb) return false;
  const { error } = await sb.from("rooms").update(patch).eq("code", code);
  return !error;
}

// ---------- Battles / votes / stats (Supabase mode) ----------

export async function fetchBattleById(id: string): Promise<{ battle: BattleRecord; votes: Vote[] } | null> {
  const sb = getSupabase(); if (!sb) return null;
  const { data: battle, error } = await sb.from("battles").select("*").eq("id", id).maybeSingle();
  if (error || !battle) return null;
  const [{ data: teams }, { data: result }, { data: rounds }, { data: votes }] = await Promise.all([
    sb.from("battle_teams").select("*").eq("battle_id", id),
    sb.from("battle_results").select("*").eq("battle_id", id).maybeSingle(),
    sb.from("battle_rounds").select("*").eq("battle_id", id).order("round_no", { ascending: true }),
    sb.from("votes").select("*").eq("battle_id", id),
  ]);
  const teamA = (teams ?? []).find((t: { side: string }) => t.side === "A");
  const teamB = (teams ?? []).find((t: { side: string }) => t.side === "B");
  if (!teamA || !teamB) return null;
  const playerIds = [...(teamA.player_ids as string[]), ...(teamB.player_ids as string[])];
  const names = new Map<string, string>();
  if (playerIds.length) {
    const { data: profiles } = await sb.from("profiles").select("id, username").in("id", playerIds);
    for (const p of (profiles ?? []) as { id: string; username: string }[]) names.set(p.id, p.username);
  }
  const nameOf = (ids: string[]) => ids.map((x) => names.get(x) || "Player").join(" & ");
  const rec: BattleRecord = {
    id: battle.id, roomCode: battle.room_code || "", mode: battle.mode,
    createdAt: battle.created_at,
    teamA: { name: nameOf(teamA.player_ids), playerIds: teamA.player_ids, characterIds: teamA.character_ids },
    teamB: { name: nameOf(teamB.player_ids), playerIds: teamB.player_ids, characterIds: teamB.character_ids },
    winner: (result?.winner as "A" | "B") || "A",
    aPoints: result?.a_points ?? 0, bPoints: result?.b_points ?? 0,
    mvp: result?.mvp_character_id || "",
    seed: battle.seed,
    rounds: (rounds ?? []).map((r: { round_no: number; log_text: string }) => ({ round: r.round_no, text: r.log_text })),
    explanation: result?.explanation || "",
    votesClosed: Boolean(battle.votes_closed),
  };
  return {
    battle: rec,
    votes: (votes ?? []).map((v: { battle_id: string; category: string; voter_id: string; choice: string }) => ({
      battleId: v.battle_id, category: v.category as Vote["category"], voterId: v.voter_id, choice: v.choice as "A" | "B",
    })),
  };
}

export async function fetchAllBattles(limit = 200): Promise<BattleRecord[]> {
  const sb = getSupabase(); if (!sb) return [];
  const { data, error } = await sb.from("battles").select("id").order("created_at", { ascending: false }).limit(limit);
  if (error || !data) return [];
  const out: BattleRecord[] = [];
  for (const row of data as { id: string }[]) { const r = await fetchBattleById(row.id); if (r) out.push(r.battle); }
  return out;
}

export async function fetchBattlesForUser(userId: string): Promise<BattleRecord[]> {
  const sb = getSupabase(); if (!sb) return [];
  const { data: teams, error } = await sb.from("battle_teams").select("battle_id").contains("player_ids", [userId]).limit(100);
  if (error || !teams?.length) return [];
  const ids = [...new Set(teams.map((t: { battle_id: string }) => t.battle_id))];
  const out: BattleRecord[] = [];
  for (const id of ids) { const r = await fetchBattleById(id); if (r) out.push(r.battle); }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export interface DbLeaderboardRow { userId: string; username: string; battles: number; wins: number; losses: number; draws: number; xp: number; avatarUrl?: string | null; }

export async function fetchLeaderboard(): Promise<DbLeaderboardRow[]> {
  const sb = getSupabase(); if (!sb) return [];
  const { data, error } = await sb.from("player_statistics").select("user_id, battles, wins, losses, draws, xp").order("xp", { ascending: false }).limit(100);
  if (error || !data) return [];
  const ids = data.map((r: { user_id: string }) => r.user_id);
  const names = new Map<string, string>();
  const avatars = new Map<string, string | null>();
  if (ids.length) {
    const { data: profiles } = await sb.from("profiles").select("id, username, avatar_url").in("id", ids);
    for (const p of (profiles ?? []) as { id: string; username: string; avatar_url: string | null }[]) { names.set(p.id, p.username); avatars.set(p.id, p.avatar_url); }
  }
  return data.map((r: { user_id: string; battles: number; wins: number; losses: number; draws?: number | null; xp: number }) => ({
    userId: r.user_id, username: names.get(r.user_id) || "Player",
    battles: r.battles, wins: r.wins, losses: r.losses, draws: r.draws ?? 0, xp: r.xp,
    avatarUrl: avatars.get(r.user_id) ?? null,
  }));
}

/** One player's total XP from player_statistics (null = no row yet / not
 * configured). Used for before/after level-up detection in Supabase mode. */
export async function fetchPlayerXp(userId: string): Promise<number | null> {
  const sb = getSupabase(); if (!sb) return null;
  const { data, error } = await sb.from("player_statistics").select("xp").eq("user_id", userId).maybeSingle();
  if (error || !data) return null;
  return (data as { xp: number }).xp;
}

/** Award Solo Role Draft XP — server-side, idempotent by draft id
 * (migration 0016). Guests must never call this; the RPC rejects them.
 * Returns { ok, alreadyAwarded } — alreadyAwarded means this draft id was
 * recorded before, so no XP was added a second time. */
export async function rpcAwardRoleDraftXp(draftId: string, xp: number, won: boolean, score: number): Promise<RpcResult<{ already_awarded?: boolean }>> {
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { data, error } = await sb.rpc("award_role_draft_xp", { p_draft_id: draftId, p_xp: xp, p_won: won, p_score: score });
  if (error) return { ok: false, error: rpcError(error) };
  const d = data as { ok?: boolean; error?: string; already_awarded?: boolean } | null;
  if (!d || d.ok !== true) return { ok: false, error: d?.error || "rpc-failed" };
  return { ok: true, data: d };
}

export async function fetchAllProfiles(): Promise<DbProfile[]> {
  const sb = getSupabase(); if (!sb) return [];
  const { data, error } = await sb.from("profiles").select("*").order("created_at", { ascending: false }).limit(200);
  if (error || !data) return [];
  return data as DbProfile[];
}

export async function fetchRecentBattles(limit = 20): Promise<BattleRecord[]> {
  const sb = getSupabase(); if (!sb) return [];
  const { data, error } = await sb.from("battles").select("id").order("created_at", { ascending: false }).limit(limit);
  if (error || !data) return [];
  const out: BattleRecord[] = [];
  for (const row of data as { id: string }[]) { const r = await fetchBattleById(row.id); if (r) out.push(r.battle); }
  return out;
}

// ---------- Characters / universes (admin, Supabase mode) ----------

/** DB characters carry ratings; abilities/strengths/weaknesses lists are not
 * stored in the DB schema (see DEPLOYMENT.md) — they come back empty and the
 * UI renders the rating breakdown instead. Seed characters (data.ts) are the
 * source for the full lists. */
export async function fetchDbCharacters(): Promise<Character[]> {
  const sb = getSupabase(); if (!sb) return [];
  const { data, error } = await sb.from("characters").select("*, character_ratings (attack, speed, durability, abilities, intelligence, experience)").order("name", { ascending: true });
  if (error || !data) return [];
  return (data as { id: string; name: string; universe_id: string; form: string; description: string; price?: number | null; character_ratings: { attack: number; speed: number; durability: number; abilities: number; intelligence: number; experience: number } | null }[])
    .filter((c) => c.character_ratings)
    .map((c) => {
      const stats = { attack: c.character_ratings!.attack, speed: c.character_ratings!.speed, durability: c.character_ratings!.durability, abilities: c.character_ratings!.abilities, intelligence: c.character_ratings!.intelligence, experience: c.character_ratings!.experience };
      return {
        id: c.id, name: c.name, universe: c.universe_id, form: c.form, description: c.description || "",
        // price column exists after migration 0008; older rows fall back to the
        // same rating tiers the app uses (priceOf in rating.ts).
        price: typeof c.price === "number" ? c.price : priceOfStats(stats),
        stats,
        abilities: [], strengths: [], weaknesses: [],
      };
    });
}

export async function upsertDbCharacter(c: Character): Promise<{ ok: boolean; error?: string }> {
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { error } = await sb.from("characters").upsert({ id: c.id, name: c.name, universe_id: c.universe, form: c.form, description: c.description, price: c.price }, { onConflict: "id" });
  if (error) return { ok: false, error: error.message };
  const { error: rErr } = await sb.from("character_ratings").upsert({ character_id: c.id, ...c.stats }, { onConflict: "character_id" });
  if (rErr) return { ok: false, error: rErr.message };
  return { ok: true };
}

export async function deleteDbCharacter(id: string): Promise<boolean> {
  const sb = getSupabase(); if (!sb) return false;
  const { error } = await sb.from("characters").delete().eq("id", id);
  return !error;
}

export async function upsertDbUniverse(id: string, name: string, tagline: string): Promise<{ ok: boolean; error?: string }> {
  const sb = getSupabase(); if (!sb) return { ok: false, error: "supabase-not-configured" };
  const { error } = await sb.from("anime_universes").upsert({ id, name, tagline }, { onConflict: "id" });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function deleteDbUniverse(id: string): Promise<boolean> {
  const sb = getSupabase(); if (!sb) return false;
  const { error } = await sb.from("anime_universes").delete().eq("id", id);
  return !error;
}
