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

/** Bot names for Practice rooms, in seat-fill order (shared with the
 * room page's Add-AI list so names never collide across the two paths).
 * The human always takes seat 1 (Team A); bots fill seats 2..N in this
 * order, so seats 3 and 5 are bot TEAMMATES and seats 2, 4, 6 are bot
 * opponents — the same interleaved assignment as multiplayer. */
export const PRACTICE_BOT_NAMES = ["KiraBot", "NovaAI", "RinBot", "ZedAI", "MikaBot", "LeoAI"];

/** Build a Practice room's player list: the human in seat 1, then bots
 * filling seats 2..playerLimit (playerLimit is 2, 4 or 6 — anything else
 * throws, exactly like startAuction). Pure, so the logic tests can cover
 * the seat/team assignment without rendering the create page. */
export function buildPracticePlayers(
  humanId: string,
  humanName: string,
  playerLimit: number,
  nowMs: number = Date.now(),
): { id: string; name: string; isBot?: boolean }[] {
  if (playerLimit !== 2 && playerLimit !== 4 && playerLimit !== 6) {
    throw new Error(`Practice auction needs 2, 4 or 6 players (got ${playerLimit})`);
  }
  const players: { id: string; name: string; isBot?: boolean }[] = [{ id: humanId, name: humanName }];
  for (let seat = 1; seat < playerLimit; seat++) {
    const name =
      PRACTICE_BOT_NAMES.find((n) => n !== humanName && !players.some((p) => p.name === n)) ||
      `Bot-${seat}`;
    players.push({ id: `bot-${nowMs}-${seat}`, name, isBot: true });
  }
  return players;
}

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
