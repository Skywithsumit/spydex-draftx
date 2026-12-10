# Victory Screen — Exact-Match Requirements

Source: Sumit re-sent the Victory reference image 2026-12-10 04:01 IST with
"Acution complete hone ke baad" + "Exactly aisa he karo".
Reference file: `docs/references/auction/victory-reference-exact.jpg`
(1280×720; same image as the second reference supplied 2026-12-10 02:41 IST).
Applies to the Victory/Defeat/Draw screen after the auction completes
(`src/app/battle/[id]/page.tsx` victory panel, scoped `.sdx-victory`).

## Design — match the image EXACTLY

- Full site navbar on top (logo + DRAFT YOUR LEGENDS, HOME, GAMES, LEADERBOARD,
  GUIDE, bell, profile) with NO overlap on the VICTORY heading. The navbar
  overlap is a mandatory fix (Sumit reported it on the live build).
- "SAKURA SEASON IN THE MULTIVERSE" pill, top-left.
- Big "VICTORY" serif heading in pink/white, laurel wreaths on both sides.
- "SPYDEX WINS" pink pill with sakura flowers.
- "ANIME AUCTION — POWER SCALING" subtitle with side lines.
- Left panel: winner name + crown + WINNER laurel badge; DRAFTED list
  (portrait + name + anime + price per row); TOTAL SPENT + REMAINING CASH
  at the bottom. Winner team: subtle golden highlighting.
- Center: premium 3D golden Sakura trophy (ORIGINAL art — do NOT copy the
  supplied trophy.webp), golden glow, pink ribbon swirls, falling petals,
  rocks/flowers base.
- Right panel: OPPONENT, same structure, muted styling.
- Bottom stats strip: MVP | Best Value | XP | Match Completed.
- Buttons: REMATCH (dark green), PLAY AGAIN (green), RETURN TO LOBBY (pink),
  plus the preserved buttons (View Results & Vote, Share Result, Back to Home).
  Remove NO existing button.
- Background: Japanese Sakura garden (temple left, blossom trees, pond +
  bridge + torii right, falling petals) — SPYDEX ORIGINAL art only,
  do NOT copy the supplied garden.webp crop.

## Real data — NOT the mockup's numbers

- The image shows DRAFTED (4) + DRAFTED (4) = 8 characters, but a real match
  has 9 lots, so a real result has 9 purchased characters total across both
  teams. Match Completed 9/9 (the image itself already says 9/9).
- Use real computed totals / remaining cash per side, real MVP, real Best
  Value, real Highest Purchase, real Team Power and Synergy (§20 weights),
  and VICTORY / DEFEAT / DRAW from the ACTUAL viewing player's perspective.
- COINS: the image shows "Coins +250" — OMIT it. SPYDEX has no coins system;
  the written spec §23/§26 lists XP only. Do NOT invent a coins economy.
  If Sumit later asks for a coins system, that is a separate feature.
  Flag this omission in the final report.
- The mockup's per-row numbers (Goku $8, Gojo $5, Luffy $4, Naruto $3;
  Featherine $6, Ichigo $5, Artoria $5, Jinwoo $4; totals $20/$20;
  remaining $5/$6) are illustrative only — never hard-code them.
