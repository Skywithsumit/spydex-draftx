// In-match auction UX helpers (live-test defects 3–6, batch 2026-12-10).
// Pure functions only — no React, no network, no Supabase — so
// scripts/test-logic.ts can cover them. Rules live in src/lib/auction.ts
// and the server RPCs; these helpers only decide what the UI shows and
// whether a click aimed at a displayed lot may still act on it.

/** How long a lot change locks the bid controls while the "LOT N"
 * reveal is up (defect 6). Long enough to be unmissable, short enough
 * to never eat a meaningful slice of a 20 s lot. */
export const LOT_TRANSITION_MS = 1400;

/** Snapshot of the lot a bid/pass click is validated against — the
 * freshest state the client has (a just-fetched server row in Supabase
 * mode, a just-read store room in local mode). */
export type LotActionSnapshot = {
  lotIndex: number;
  turnPlayerId: string | null;
  endsAtMs: number;
  running: boolean;
};

export type LotActionGuard =
  | { ok: true }
  | { ok: false; reason: "stale-lot" | "lot-closed" | "not-your-turn" | "transition" | "auction-done" };

/** Is the lot-transition reveal still up? `untilMs` is the timestamp
 * the lot change was seen plus LOT_TRANSITION_MS (null = no reveal). */
export function isLotTransitionActive(untilMs: number | null, nowMs: number): boolean {
  return untilMs !== null && nowMs < untilMs;
}

/** Has the displayed lot already expired by the clock? The server closes
 * a lot the moment its timer ends, so a client whose poll has not yet
 * delivered the next lot must treat the displayed lot as over — a click
 * now would land on the next lot, not this one. `clockOffsetMs` is the
 * measured server-minus-client offset (0 in local mode). A missing
 * deadline (endsAtMs <= 0) means "no open lot" and is always expired. */
export function isLotExpiredForAction(nowMs: number, endsAtMs: number, clockOffsetMs: number): boolean {
  if (endsAtMs <= 0) return true;
  return nowMs + clockOffsetMs >= endsAtMs;
}

/** Guard a bid/pass click aimed at `actionLotIndex` (the lot the UI
 * showed when the player decided) against the freshest known state.
 * The opener alternates every lot, so a stale click can be perfectly
 * legal on the NEW lot (it is the clicker's turn there) and settle it —
 * that is exactly how a PASS aimed at lot 6 gave Chrollo away for $0
 * on lot 7 live. The index comparison is what stops it; the server's
 * own stale-lot validation stays the backstop. `current === null`
 * (the fresh read failed) fails OPEN — the RPC / local validator still
 * checks turn + deadline — rather than bricking bidding on a flaky read. */
export function guardLotAction(args: {
  actionLotIndex: number;
  current: LotActionSnapshot | null;
  playerId: string;
  nowMs: number;
  clockOffsetMs: number;
  transitionActive: boolean;
}): LotActionGuard {
  if (args.transitionActive) return { ok: false, reason: "transition" };
  const cur = args.current;
  if (cur === null) return { ok: true };
  if (!cur.running) return { ok: false, reason: "auction-done" };
  if (args.actionLotIndex !== cur.lotIndex) return { ok: false, reason: "stale-lot" };
  if (isLotExpiredForAction(args.nowMs, cur.endsAtMs, args.clockOffsetMs)) return { ok: false, reason: "lot-closed" };
  if (cur.turnPlayerId !== args.playerId) return { ok: false, reason: "not-your-turn" };
  return { ok: true };
}

/** Should a per-lot transient banner/toast (outbid notice, error, ...)
 * that belongs to `bannerLotIndex` still show on `currentLotIndex`?
 * Defect 5: a banner from lot 8 stayed visible through lot 9 because
 * nothing ever cleared it — the answer is "clear it" the moment the
 * lot differs. A banner with no lot attached (null) is legacy/unknown
 * and is cleared too — every transient must be lot-tagged to survive. */
export function shouldClearTransientForLot(bannerLotIndex: number | null, currentLotIndex: number): boolean {
  return bannerLotIndex === null || bannerLotIndex !== currentLotIndex;
}

export type AuctionTurnBanner =
  | { kind: "your-turn"; text: string }
  | { kind: "waiting"; text: string };

/** Defect 3: the turn banner. Null whenever there is nothing to act on
 * (no running lot) or while the lot-transition reveal is up (the reveal
 * owns the screen then). Otherwise exactly one of two unmistakable
 * states — never just "the buttons look enabled". The waiting text names
 * the ACTIVE player (Phase 2: with 4/6 players "the opponent" is
 * ambiguous — there are several), never a generic opponent. */
export function auctionTurnBanner(args: {
  running: boolean;
  isMyTurn: boolean;
  transitionActive: boolean;
  /** Name of the player whose decision it is right now. */
  activePlayerName: string;
}): AuctionTurnBanner | null {
  if (!args.running || args.transitionActive) return null;
  return args.isMyTurn
    ? { kind: "your-turn", text: "YOUR TURN — decide now! +$1 or PASS" }
    : { kind: "waiting", text: `${args.activePlayerName} is deciding…` };
}

/** Defect 6: the lot-change reveal headline ("LOT 2 OF 9"). 1-based for
 * humans; the engine's index is 0-based. */
export function lotRevealText(lotIndex: number, totalLots: number): string {
  return `LOT ${lotIndex + 1} OF ${totalLots}`;
}
