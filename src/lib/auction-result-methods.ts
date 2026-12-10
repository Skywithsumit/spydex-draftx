// Anime Auction alternative result methods — spec §21.
// Power Scaling (src/lib/auction-result.ts) is the default and stays the
// only method in Classic/Ranked. These are the CONFIGURED alternatives a
// Custom/Chaos room may select instead:
//
// HOST JUDGING (§21): the host manually selects the winner in a casual
//   room. Implemented end-to-end: the host picks "A", "B" or "DRAW" after
//   the auction is done; the choice is recorded with the host's id, and the
//   same XP awards apply (win +100 / loss +25 / draw +50 each, exactly
//   once — the SQL mirror in migration 0030 enforces the same via the
//   battle_results row). The host may NOT judge before the auction is done,
//   and a non-host may not judge at all.
//
// PLAYER VOTING (§21): both players vote for the stronger team, with fair
//   rules + tie-resolution:
//   - Each player votes once, for "A" or "B" (their own team or the
//     opponent's — voting for your own team is allowed but pointless alone:
//     see the tie rule). A vote cannot be changed.
//   - Both votes for the same side → that side wins.
//   - Split votes (one each way) → TIE: the §20 Power Scaling score
//     decides (higher score wins; equal scores are a DRAW). This is the
//     documented tie-resolution — a 1v1 vote can never deadlock, and the
//     score fallback is the same authoritative computation as the default
//     method, so the outcome is never arbitrary.
//   - Only one vote cast (the other player never votes) → the single vote
//     decides (the absent player abstains). The room page closes voting
//     when the result is recorded; a match left half-voted resolves when
//     the host records it or the players finish voting.
//   Votes are stored per battle (migration 0030: auction_votes) and the
//   server validates voter membership + one-vote-per-player.
//
// SPECTATOR VOTING (§21): DEFERRED — documented, not silently faked.
//   Rooms are 2-player with no spectator role: nobody can join as a
//   spectator, so there is no eligible electorate. The value exists in the
//   config type (resolveAuctionConfig accepts it as a configured value) so
//   a future spectator role can wire it in, but starting a match with it
//   throws 'spectator-voting-unavailable' (modes lib) and the SQL mirror
//   rejects it the same way. No voting UI is shown for it, and no fake
//   spectator votes are ever generated.

import type { AuctionWinner } from "./auction-result";

export type VotingChoice = "A" | "B";

export interface PlayerVotes {
  /** voter player id -> choice. At most one vote per player. */
  votes: Record<string, VotingChoice>;
}

/** The winner a voting round produces, plus how it was reached. */
export interface VotingOutcome {
  winner: AuctionWinner;
  /** "unanimous" | "single-vote" | "tie-power-scaling" | "tie-draw" */
  decidedBy: string;
  /** Human-readable explanation for the result screen. */
  explanation: string;
}

/**
 * Resolve a completed player vote. `powerScalingWinner` is the §20 winner
 * ("A" | "B" | "DRAW") used ONLY as the tie-break for split votes.
 * Returns null while the vote is still open (no votes yet).
 */
export function resolvePlayerVoting(
  votes: PlayerVotes,
  powerScalingWinner: AuctionWinner,
  scoreA: number,
  scoreB: number,
): VotingOutcome | null {
  const entries = Object.entries(votes.votes);
  if (entries.length === 0) return null;
  const forA = entries.filter(([, c]) => c === "A").length;
  const forB = entries.filter(([, c]) => c === "B").length;
  // A single vote decides first: with only one vote cast, "unanimous"
  // would be technically true but misleading — the other player abstained.
  if (entries.length === 1) {
    const winner = entries[0][1];
    return {
      winner,
      decidedBy: "single-vote",
      explanation: `Player Voting — only one vote was cast, for Team ${winner} (the other player abstained). Power Scaling was Team A ${scoreA} vs Team B ${scoreB}.`,
    };
  }
  if (forA > 0 && forB === 0) {
    return {
      winner: "A",
      decidedBy: "unanimous",
      explanation: `Player Voting — both players voted Team A (Power Scaling was Team A ${scoreA} vs Team B ${scoreB}).`,
    };
  }
  if (forB > 0 && forA === 0) {
    return {
      winner: "B",
      decidedBy: "unanimous",
      explanation: `Player Voting — both players voted Team B (Power Scaling was Team A ${scoreA} vs Team B ${scoreB}).`,
    };
  }
  // Split vote (1–1): the §20 Power Scaling score decides.
  if (powerScalingWinner === "DRAW") {
    return {
      winner: "DRAW",
      decidedBy: "tie-draw",
      explanation: `Player Voting — split 1–1, and Power Scaling is tied at ${scoreA} each, so the match is a DRAW.`,
    };
  }
  return {
    winner: powerScalingWinner,
    decidedBy: "tie-power-scaling",
    explanation: `Player Voting — split 1–1, so Power Scaling decides: Team ${powerScalingWinner} wins (${scoreA} vs ${scoreB}).`,
  };
}

/** A player may vote once; a second vote from the same player is rejected. */
export function validatePlayerVote(
  votes: PlayerVotes,
  voterId: string,
  choice: VotingChoice,
  playerIds: string[],
): "not-a-player" | "already-voted" | "invalid-choice" | null {
  if (!playerIds.includes(voterId)) return "not-a-player";
  if (choice !== "A" && choice !== "B") return "invalid-choice";
  if (votes.votes[voterId]) return "already-voted";
  return null;
}

export function castPlayerVote(
  votes: PlayerVotes,
  voterId: string,
  choice: VotingChoice,
  playerIds: string[],
): { votes: PlayerVotes } | { error: "not-a-player" | "already-voted" | "invalid-choice" } {
  const err = validatePlayerVote(votes, voterId, choice, playerIds);
  if (err) return { error: err };
  return { votes: { votes: { ...votes.votes, [voterId]: choice } } };
}

/**
 * Host Judging validation: only the room host may judge, only after the
 * auction is done, and the choice must be A, B or DRAW.
 */
export function validateHostJudgement(
  judgeId: string,
  hostId: string,
  auctionDone: boolean,
  choice: AuctionWinner,
): "not-host" | "auction-not-done" | "invalid-choice" | null {
  if (judgeId !== hostId) return "not-host";
  if (!auctionDone) return "auction-not-done";
  if (choice !== "A" && choice !== "B" && choice !== "DRAW") return "invalid-choice";
  return null;
}

export function hostJudgementExplanation(choice: AuctionWinner, scoreA: number, scoreB: number): string {
  return choice === "DRAW"
    ? `Host Judging — the host declared a DRAW (Power Scaling was Team A ${scoreA} vs Team B ${scoreB}).`
    : `Host Judging — the host declared Team ${choice} the winner (Power Scaling was Team A ${scoreA} vs Team B ${scoreB}).`;
}
