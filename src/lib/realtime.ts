// Supabase Realtime — SPYDEX DRAFTX Phase 10.
// Channels for live multiplayer rooms, draft turns, player presence and
// battle updates. The DATABASE is the source of truth: every Realtime event
// only tells the UI to re-fetch from Postgres (or from the RPC result).
// If Realtime is unavailable (no env vars, network blocked, channel error),
// callers fall back to polling / local state — see the room page.
//
// Presence: each client tracks itself with its user id + username so the
// room page can show who is currently online in the room.
import { getSupabase } from "./supabase";
import type { RealtimeChannel } from "@supabase/supabase-js";

export type RoomEventType = "room" | "players" | "picks" | "presence" | "auction";
export interface RoomEvent { type: RoomEventType; online?: { userId: string; username: string }[]; }

/** Subscribe to a room. Returns an unsubscribe function. No-op if Supabase
 * is not configured (caller must fall back to polling). */
export function subscribeToRoom(
  code: string,
  onEvent: (e: RoomEvent) => void,
): () => void {
  const sb = getSupabase();
  if (!sb) return () => undefined;
  const channel: RealtimeChannel = sb.channel(`sdx-room-${code.toUpperCase()}`);
  channel
    .on("postgres_changes", { event: "*", schema: "public", table: "rooms", filter: `code=eq.${code.toUpperCase()}` }, () => onEvent({ type: "room" }))
    .on("postgres_changes", { event: "*", schema: "public", table: "room_players", filter: `room_code=eq.${code.toUpperCase()}` }, () => onEvent({ type: "players" }))
    .on("postgres_changes", { event: "*", schema: "public", table: "draft_picks", filter: `room_code=eq.${code.toUpperCase()}` }, () => onEvent({ type: "picks" }))
    .on("postgres_changes", { event: "*", schema: "public", table: "auction_states", filter: `room_code=eq.${code.toUpperCase()}` }, () => onEvent({ type: "auction" }))
    .on("presence", { event: "sync" }, () => {
      const state = channel.presenceState() as Record<string, { user_id?: string; username?: string }[]>;
      // One entry per user: the same client can be tracked twice (two tabs,
      // or a re-track after the session changes), which would inflate the
      // "N online" count. The count is people, not sockets.
      const byId = new Map<string, { userId: string; username: string }>();
      for (const p of Object.values(state).flat()) {
        const userId = String(p.user_id || "");
        if (userId && !byId.has(userId)) byId.set(userId, { userId, username: String(p.username || "Player") });
      }
      onEvent({ type: "presence", online: [...byId.values()] });
    })
    .subscribe();
  return () => { void sb.removeChannel(channel); };
}

/** Track this client's presence in a room channel. Call after subscribe. */
export async function trackRoomPresence(code: string, userId: string, username: string): Promise<void> {
  const sb = getSupabase(); if (!sb) return;
  const channel = sb.getChannels().find((c) => c.topic === `realtime:sdx-room-${code.toUpperCase()}`);
  if (channel) await channel.track({ user_id: userId, username, online_at: new Date().toISOString() });
}

/** Subscribe to a battle: result, rounds and votes. */
export function subscribeToBattle(
  battleId: string,
  onEvent: () => void,
): () => void {
  const sb = getSupabase();
  if (!sb) return () => undefined;
  const channel: RealtimeChannel = sb.channel(`sdx-battle-${battleId}`);
  channel
    .on("postgres_changes", { event: "*", schema: "public", table: "battles", filter: `id=eq.${battleId}` }, onEvent)
    .on("postgres_changes", { event: "*", schema: "public", table: "battle_results", filter: `battle_id=eq.${battleId}` }, onEvent)
    .on("postgres_changes", { event: "*", schema: "public", table: "votes", filter: `battle_id=eq.${battleId}` }, onEvent)
    .subscribe();
  return () => { void sb.removeChannel(channel); };
}

/** Subscribe to the public-rooms list (join page). */
export function subscribeToRoomsList(onEvent: () => void): () => void {
  const sb = getSupabase();
  if (!sb) return () => undefined;
  const channel: RealtimeChannel = sb.channel("sdx-rooms-list");
  channel
    .on("postgres_changes", { event: "*", schema: "public", table: "rooms" }, onEvent)
    .on("postgres_changes", { event: "*", schema: "public", table: "room_players" }, onEvent)
    .subscribe();
  return () => { void sb.removeChannel(channel); };
}
