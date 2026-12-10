# SPYDEXDRAFTX — Anime Auction / Sakura

## Run
Open index.html after extracting the zip. No packages or network requests are needed for practice. For a local HTTP server: `python -m http.server 8080` from this folder, then visit `http://localhost:8080`. The standalone HTML includes all assets inline.

## Included
- Auction screen and Victory/Defeat screen reconstructed as responsive HTML, CSS and JavaScript from the two supplied Sakura mockups.
- Reference auction preview opens on lot 4. Use New match for a fresh 9-lot bot match, or Victory reference for the result-screen preview.
- Sage green / cream / sakura pink design tokens in `style.css` under `:root`. Match your actual app theme tokens when integrating. Main artwork, logo and scenery are local mockup crops; replace with approved high-res assets. Background is a blended scenic approximation rather than the original layered illustration. Images are placeholders for production licensing review.
- Working local bid/pass, 20-second turn timer, bot, $0 awards, settlement-only cash deductions, insufficient-cash disable, sample one-use special abilities, result scoring, rematch, local chat. Flashbang/Tomato/Fat Seal/Filter show zero quantity and are disabled. No real XP or coins are credited. Return to Lobby is a local guide/reset placeholder, not an existing lobby route. Home links to the supplied site URL.
- Reference mockup numbers are inconsistent: 8+5+4 leaves $3, not $5; the result mockup shows eight drafted cards despite 9 lots. The previews use consistent balances and nine total characters. Demo power ratings, no-bid allocation, timeout and special rules are proposed, not verified final game rules. A steal moves roster ownership without refunding the original purchase. Result spent label is roster value, not net cash paid.

## Files
`index.html`: shared brand header, auction HUD, result screen, chat and guide.
`style.css`: theme tokens, three-column auction, result panels, animations, phone layout.
`game.js`: local state, rendering, turn actions, bot, settlement and result preview.
`assets/`: local WebP images.

## Integrate safely with the existing website
1. Inspect the existing repo, route conventions, auth, battle-room and theme provider. Do not overwrite the existing homepage, navigation, login or XP code.
2. Port the markup into the existing component system. Scope CSS to an auction root or CSS module to avoid global style collisions. Bind colors to the existing theme provider. Replace demo navigation with actual routes, user identity and room context. Remove local preview controls and bot from ranked online play.
3. Reuse existing character IDs and approved art. Implement a server-owned match state with matchId, version, phase, lotIndex, activePlayerId, deadlineAt, currentBid, highestBidderId, budgets and acquired characters. Keep unrevealed character sequence private. Use an authenticated realtime channel to send snapshots to both participants.
4. Suggested contracts (adapt to existing backend): `POST /auction/rooms`, `POST /auction/rooms/:id/start`, `GET /auction/matches/:id`, `POST /auction/matches/:id/actions` with `{action:'BID'|'PASS', lotId, expectedVersion, requestId}`. Do not accept balances or price from the client. Server derives next price as current+1, validates player/turn/deadline/available funds, changes turn and deadline atomically. On pass or timeout, settle once, deduct only winning price and record unique lot ownership. For no-bid pass use approved free-character rule. Broadcast after commit; ignore stale snapshots. On reconnect fetch authoritative state; use server deadline to display timer. Schedule server timeouts independently of clients. Add an idempotency constraint on action request ID and unique settlement per lot.
5. Wire the HUD to snapshots, disable action buttons when a request is pending or action is invalid. Settle all nine lots before computing results. Use explicitly approved scoring/voting rules. Store final result once and award XP once via existing idempotent reward logic; no demo rewards in production. Rematch creates a new match in the same room. Validate and rate-limit ability actions, chat and effects; use real inventory and consent settings; keep intense flashing disabled. Replace local guide/reset with actual lobby navigation.
6. Test on two separate authenticated browsers: alternating turns, insufficient funds, pass, zero price, timeout, double taps, stale versions, network loss/reconnect, duplicate settlement, nine-lot completion, rewards once, rematch, mobile and all existing routes. This source has not been tested against the existing live backend or actual website code; do not deploy directly over production.
