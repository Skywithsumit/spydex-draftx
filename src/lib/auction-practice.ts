// Practice Auction — spec §27.
// Play against an AI opponent. The opponent is CLEARLY identified as a bot
// everywhere it appears: the lobby player list ("AI" badge), the auction
// screen ("BOT OPPONENT" panel + "Practice — bot opponent" banner), and the
// result ("Practice result — no XP"). The bot is the same local-mode bot
// the room page already uses for auction rooms (botNextBid / botShouldPass
// in src/lib/auction.ts) — Practice only changes WHO the opponent is and
// what the match counts for, never the auction rules (Classic config:
// $20 / 9 lots / 20 s / Power Scaling).
//
// XP / RANKING RULE (documented choice): practice matches award NO XP and
// create NO battle record — no ranked XP, no leaderboard effect, no match
// history row, no win/loss/draw accounting. The alternative ("existing
// solo/practice XP treatment") would still move profile XP via derived
// local stats, which would let a player farm XP against a bot; no-XP is
// the only treatment that guarantees "never count as ranked multiplayer
// matches". The result is shown in-room (Practice result panel) instead of
// navigating to a battle page, so there is nothing to record or award.
// Practice is LOCAL-MODE ONLY: Supabase rooms have no bot player, and no
// fake opponent is ever created server-side (spec §29: never create fake
// multiplayer opponents). A Practice room created while in Supabase mode
// is created as a local room with the bot already added.

export const PRACTICE_BOT_LABEL = "BOT";
export const PRACTICE_BOT_BADGE = "🤖 BOT — Practice opponent";

/** True when this room/match is a Practice match (bot opponent, no XP). */
export function isPracticeMatch(isPractice: boolean | undefined | null): boolean {
  return isPractice === true;
}

/** The result text shown for a practice match (never a ranked result). */
export function practiceResultText(
  winner: "A" | "B" | "DRAW",
  scoreA: number,
  scoreB: number,
  playerIsTeamA: boolean,
): string {
  if (winner === "DRAW") {
    return `Practice result — DRAW (${scoreA} vs ${scoreB}). No XP awarded: practice matches never count as ranked matches.`;
  }
  const playerWon = (winner === "A") === playerIsTeamA;
  return playerWon
    ? `Practice result — YOU WIN (${scoreA} vs ${scoreB}) against the bot. No XP awarded: practice matches never count as ranked matches.`
    : `Practice result — the BOT WINS (${scoreA} vs ${scoreB}). No XP awarded: practice matches never count as ranked matches.`;
}
