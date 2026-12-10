# SPYDEXDRAFTX — ANIME AUCTION: COMPLETE GAME RULES

Spec received from Sumit 2026-12-10 02:45 IST (chat message; saved verbatim for implementation).
Reference: supplied zip `spydex-auction-source.zip` (demo), auction + victory reference images.
Note: no reference video was supplied — only the two images + the demo in the zip.
§38: special abilities, timeout handling, winner calculation, XP rewards and cosmetic
interactions are "configurable implementation defaults rather than verified original
game mechanics". Keep the original auction experience as close to the reference as possible.

## 1. Default Game Configuration

- Game Name: Anime Auction
- Category: Power Scaling
- Game Type: Real-Time Multiplayer
- Players: 2 Players (1 VS 1)
- Starting Budget: $20 per player
- Total Auction Lots: 9
- Decision Timer: 20 seconds per turn
- Bid Increment: +$1
- Starting Auction Price: $0
- Minimum Purchase Price: $0
- Maximum Purchase Price: Available budget
- Team Size: No fixed limit
- Character Selection: Random
- Currency: Virtual Draft Cash
- Character Pool: All Anime
- Game Objective: Build the strongest anime team within the available budget.

## 2. Game Starting Process

1. Player creates or joins a Battle Room.
2. Invite a friend using Room Code, QR Code or invitation link.
3. Both players enter the lobby.
4. Both players confirm their ready status.
5. Host starts the match.
6. Both players receive $20 Draft Cash.
7. The server randomly selects 9 unique anime characters.
8. Reveal one character at a time.
9. Start the first auction.
10. Continue until all 9 auction lots are completed.
11. Compare both teams.
12. Calculate the final battle result.
13. Display Victory, Defeat or Draw.

## 3. Character Auction Rules

Every auction character must start with no fixed purchase price.
The starting auction price must be $0.
Players must determine the final character price through competitive bidding.
Only one character should appear at a time.
Both players must see the same character simultaneously.
Upcoming characters must remain hidden.
No duplicate characters should appear within the same match by default.

Each character card should display:
- Character image
- Character name
- Anime series name
- Animated character border
- Character-specific aura
- Current auction price
- Highest bidder
- Active player status
- Auction lot number
- Decision timer

Do not use a traditional fixed-price character selection grid.

## 4. Bidding System

Players must bid alternately.
Each successful bid must increase the current price by exactly $1.

Example: Character: Goku. Starting Price: $0. Player A bids $1. Player B bids $2.
Player A bids $3. Player B bids $4. Player A bids $5. Player B presses Pass.
Player A purchases Goku for $5. Player A's remaining budget: $15.
Player B's remaining budget: $20.

Important rules:
- Do not deduct money after every individual bid.
- Only deduct the final winning amount after auction settlement.
- Losing bidders must not lose money.
- The highest bidder receives the character.
- Every valid bid transfers the turn to the opponent.
- Both players cannot bid simultaneously.
- The server must validate every bid.
- Players cannot increase their bids beyond their available budget.

## 5. +$1 Button

When the player presses +$1:
- Check whether it is their turn.
- Check whether the auction is active.
- Check whether they have sufficient cash.
- Increase the current highest bid by $1.
- Set the player as the highest bidder.
- Transfer the turn to the opponent.
- Reset the decision timer to 20 seconds.
- Update both player screens instantly.

Button design: green background, rounded corners, bold cream or white text,
theme-compatible border, smooth click animation, disabled grey appearance when unavailable.
Prevent duplicate clicks and duplicate bid requests.

## 6. Pass Button

When a player presses Pass:
- End their participation in the current auction.
- Award the character to the highest bidder.
- Deduct the winning price from the winner's budget.
- Add the character to the winner's drafted team.
- Update both player screens.
- Display the purchase result.
- Automatically advance to the next auction character.

The passing player must not lose any money.
Button design: sakura pink or red background, rounded corners, bold white text,
smooth click animation.

## 7. Zero-Dollar Character Rule

Players must be able to purchase characters for $0.
Recommended default rule: If the opening player passes without placing any bid,
the opponent receives the character for $0.

Example: Character: Chrollo Lucilfer. Current Bid: $0. Player A passes.
Player B receives Chrollo for $0. Player B's cash remains unchanged.
Display: "You bought it for $0!"
Add the character to the player's drafted team.
Players with $0 remaining cash must not be eliminated from the match.
They can still receive eligible free characters.

## 8. Insufficient Budget Rules

Players cannot bid more money than their available budget.

Example: Your remaining cash: $5. Opponent's current bid: $6. Next required bid: $7.
In this situation:
- Disable the +$1 button.
- Change its appearance to grey.
- Highlight insufficient cash.
- Keep the Pass button available.
- Display the following warning: "Not enough cash to raise — you can only pass."

Never allow negative cash balances.
Never allow frontend manipulation to bypass budget validation.

## 9. Decision Timer

Every player receives 20 seconds to make their decision.
Timer behavior:
- Start the timer when the player's turn begins.
- Reset the timer after every successful bid.
- Transfer the timer to the opponent.
- Display a countdown above the current character.
- Highlight the timer when only 5 seconds remain.
- Play an optional warning sound.
- Automatically process a Pass when the timer reaches zero.

Use a server-authoritative timer.
Refreshing the website must not reset the timer.
Alternate the opening player between auction lots.

## 10. Player Information

Display the local player's information on the left side.
Include: profile picture, username, remaining cash, latest bid, leading status,
drafted character count, character thumbnails, character names, character anime names,
character purchase prices.
Display the opponent's information on the right side using the same structure.
Update all information in real time.
Do not use a fixed team size.
Players can collect any number of eligible characters within the total 9 auction lots.

## 11. Character Purchase Animation

When the local player wins a character, display: "You bought it for $10!"
When the opponent wins a character, display: "OpponentUsername bought it for $6!"

Purchase animation sequence:
1. Disable auction controls.
2. Highlight the winning player.
3. Display the purchase message.
4. Animate the winning character card.
5. Deduct the winning amount.
6. Move the character into the winner's drafted team.
7. Update the drafted character count.
8. Play the purchase sound.
9. Display the result for approximately 2–3 seconds.
10. Automatically reveal the next character.

## 12. Steal Special Ability

Add a Steal button.
Proposed rules:
- Each player receives one Steal ability per match when enabled.
- A player can select one eligible character from the opponent's drafted team.
- Show the selected character before confirmation.
- Transfer character ownership after successful validation.
- Update both teams instantly.
- Play a special steal animation.
- Consume the ability after successful use.
- Do not deduct additional cash unless the room rules specify a cost.
- The original purchase transaction must remain recorded.
- Prevent duplicate character ownership.
- Prevent repeated stealing through unauthorized requests.

Keep Steal disabled in Classic and Ranked matches by default.
Enable Steal in Chaos Auction or custom matches.

## 13. +5 Draft Cash Ability

Add a +5 Draft Cash button.
Proposed rules:
- Each player receives one use per match when enabled.
- Successfully activating the ability adds exactly $5 to the player's virtual budget.
- Update the cash display instantly.
- Recalculate bidding eligibility.
- Play a green cash animation.
- Synchronize the updated balance with the opponent.
- Disable the button after use.

The maximum total available draft cash becomes $25 when the ability is used.
Do not introduce real-money payments without explicit approval.
Keep this ability disabled in Classic and Ranked matches by default.

## 14. Flashbang Interaction

Add a Flashbang interaction item.
Proposed functionality:
- Apply a brief, soft visual overlay to the opponent's screen.
- Use a safe non-strobing animation.
- Display a usage animation.
- Apply a cooldown.
- Deduct one available item after successful use.

Players must be able to disable visual effects.
Flashbang must not affect auction timers, money, character ownership or results.

## 15. Tomato Interaction

Add a Tomato interaction item.
Proposed functionality:
- Throw an animated tomato toward the opponent's avatar.
- Display a small tomato splatter effect.
- Play a funny impact sound.
- Automatically remove the effect.
- Apply a cooldown and usage limit.

Tomato is a cosmetic interaction only.

## 16. Fat Seal Interaction

Add a Fat Seal interaction item.
Proposed functionality:
- Spawn a funny animated seal near the opponent's avatar.
- Display a humorous reaction.
- Play an optional funny sound.
- Automatically remove the seal after a short duration.
- Apply a cooldown and usage limit.

The effect must not interrupt bidding or hide important gameplay controls.

## 17. Filter Interaction

Add a Filter interaction item.
Proposed functionality:
- Apply a temporary funny visual filter to the opponent's game avatar or environment.
- Display a temporary effect indicator.
- Restore the normal appearance automatically.
- Apply a cooldown and usage limit.

Do not access the player's real camera.
All four interaction items must remain cosmetic and must not influence the final winner.

## 18. Anime Character Database

Reuse and expand the existing anime character database.
Include characters from: Dragon Ball, Naruto, Boruto, One Piece, Bleach,
Jujutsu Kaisen, Solo Leveling, One Punch Man, Hunter x Hunter, Demon Slayer,
Black Clover, Fate Series, Magi, Umineko, Attack on Titan, My Hero Academia,
JoJo's Bizarre Adventure, Chainsaw Man, Fairy Tail, Mob Psycho 100, Tokyo Ghoul,
Re:Zero, Overlord, Other anime series.

Use original or appropriately licensed character artwork.

Every character should have:
- Unique character ID
- Character name
- Anime series
- Character portrait
- Character thumbnail
- Character version
- Transformation
- Power tier
- Rarity
- Attack rating
- Defense rating
- Speed rating
- Durability rating
- Intelligence rating
- Ability rating
- Hax rating
- Team synergy attributes
- Overall gameplay rating
- Character-specific animation
- Character-specific card border

Character ratings must be configurable game-balancing values.
Do not assign fixed auction purchase prices.

## 19. Character Randomization

At the start of a match:
- Randomly select 9 unique characters.
- Store the character sequence securely on the server.
- Reveal characters one by one.
- Prevent players from seeing future characters.
- Ensure both players receive the same character sequence.
- Use a balanced mixture of character power tiers where appropriate.

Rematches should generate a fresh character sequence.

## 20. Power Scaling Winner System

After completing all 9 auction lots, calculate the final strength of both teams.
Do not decide the winner based only on: total money spent, remaining money,
number of characters, highest purchase price, character popularity.

Use a configurable power-scaling scoring system.
Recommended scoring weights:
- Attack Power: 25%
- Abilities and Hax: 25%
- Defense and Durability: 15%
- Speed: 15%
- Intelligence: 10%
- Team Synergy: 10%
Total: 100%

Normalize attributes using a consistent scale.
Calculate character effectiveness and team synergy using a documented scoring algorithm.
Balance the effect of team size.
Consider character strengths, weaknesses, abilities and team composition.
The team with the highest final score wins.
If both teams receive the same final score, declare a Draw.
These ratings and weights are proposed game mechanics, not definitive anime canon rankings.

## 21. Alternative Winner Systems

Support the following configurable result systems:
- Power Scaling: The backend calculates the winner using character stats and team synergy.
- Spectator Voting: Eligible spectators vote for the strongest team.
- Player Voting: Players vote using predefined fair voting rules and a tie-resolution system.
- Host Judging: The host manually selects the winner in a casual room.
Use Power Scaling as the default result method.

## 22. Final Team Comparison

After all 9 characters have been auctioned, display both players' complete teams.
Show: player usernames, player avatars, all drafted characters, character thumbnails,
character anime names, individual purchase prices, total characters drafted,
total money spent, remaining cash, team power, team abilities, team synergy,
team score, final winner.
Add a cinematic Team VS Team transition.
Both players must receive the same authoritative match result.

## 23. Victory Screen

Create the Victory screen exactly according to the supplied reference design.
Display: VICTORY heading, winner username, winner badge, golden Sakura trophy,
winning team, opponent team, character thumbnails, character names, purchase prices,
total money spent, remaining cash, final team score, MVP character,
best value character, highest purchase, XP earned, Match completed: 9/9.
Buttons: Rematch, Play Again, Return to Lobby, View Match Details, Share Result, Back to Home.
Use the existing website's sage-green and Sakura-pink theme.
Add falling Sakura petals, golden trophy glow and subtle victory animations.

## 24. Defeat Screen

The losing player should see a dedicated Defeat screen.
Display: DEFEAT heading, opponent wins message, winning opponent team,
local player's team, final scores, match statistics, character purchase history,
XP earned, best character.
Buttons: Rematch, Play Again, Return to Lobby, View Match Details.
Use a softer muted theme while preserving the existing Sakura design.
Do not display Victory to both players.

## 25. Draw Screen

If both teams receive equal final scores:
- Display DRAW.
- Show both teams equally.
- Display both final scores.
- Award the configured draw rewards.
- Provide Rematch and Return to Lobby buttons.

## 26. Match Rewards

Recommended reward configuration:
- Winner: +100 XP
- Defeated Player: +25 XP
- Draw: +50 XP per player
- Abandoned Match: 0 XP

Connect rewards to the existing website XP system.
Respect existing reward configuration if already implemented.
Every eligible match must award XP only once.
Do not allow users to receive duplicate rewards by refreshing, reconnecting or repeating requests.
Update: total matches, total wins, total losses, total draws, win rate,
current win streak, best win streak, XP, player level, leaderboard ranking, match history.

## 27. Available Game Modes

- CLASSIC ANIME AUCTION: $20 starting budget, 9 characters, 20-second timer,
  +$1 bidding, no special abilities, fair Power Scaling results.
- CHAOS AUCTION: $20 starting budget, 9 characters, Steal enabled,
  +5 Draft Cash enabled, funny player interactions enabled.
- SPEED AUCTION: $20 starting budget, 9 characters, 5-second decision timer.
- MEGA AUCTION: $50 starting budget, 15 auction characters, larger character teams.
- LEGENDARY AUCTION: high power-tier anime characters only, random legendary character pool.
- SINGLE ANIME AUCTION: characters from one selected anime series only.
- CUSTOM AUCTION: host-configured budget, host-configured character count,
  host-configured timer, custom anime character pool, optional special abilities,
  custom result system.
- RANKED AUCTION: standardized competitive rules, no special abilities,
  server-validated results, ranking progression, anti-cheat protection.
- PRACTICE AUCTION: play against an AI opponent, clearly identify the opponent as a bot,
  do not treat practice matches as real ranked multiplayer matches.

## 28. Custom Room Settings

Allow the host to configure:
- Starting Budget: $10, $20, $30, $50, $100 or Custom.
- Auction Lots: 5, 9, 12, 15 or 20.
- Decision Timer: 5, 10, 15, 20, 30 or 60 seconds.
- Anime Pool: All Anime, Single Anime or Custom Selection.
- Character Pool: Random, Balanced, Legendary or Custom.
- Special Abilities: Enabled or Disabled.
- Cosmetic Interactions: Enabled or Disabled.
- Result Method: Power Scaling, Voting or Host Judging.
The default configuration must remain $20, 9 lots and 20 seconds.

## 29. Real-Time Multiplayer Rules

Both players must connect to the same real-time match.
Synchronize: current character, auction lot number, remaining time, active player,
current bid, highest bidder, remaining cash, drafted teams, purchase results,
special abilities, interaction effects, final battle results.
Do not use local-only JavaScript variables as the production multiplayer system.
The backend must remain the single source of truth.
Never create fake online players or fake multiplayer opponents.

## 30. Reconnect Rules

If a player refreshes or temporarily disconnects:
- Restore the same match.
- Restore the current auction lot.
- Restore their remaining budget.
- Restore their drafted team.
- Restore the latest bid.
- Restore the synchronized timer.
- Restore the correct turn.
Refreshing must not provide additional money, reset the timer or change character ownership.
Provide a configurable reconnection grace period.
If the player fails to return, apply the configured timeout, forfeit or abandonment rule.

## 31. Rematch Rules

When both players accept a Rematch:
- Create a new match session.
- Reset both budgets.
- Reset both teams.
- Reset all auction lots.
- Reset timers.
- Generate a fresh character sequence.
- Reset special ability usage.
- Reset cosmetic interaction usage.
- Preserve previous match history.
Do not reuse completed match IDs.

## 32. Anti-Cheat and Security Rules

Prevent: negative cash balances, unauthorized cash changes, bidding beyond available
budget, bidding during the opponent's turn, duplicate bid requests, duplicate
character purchases, duplicate character ownership, manipulated timers, unauthorized
special abilities, fake match results, unauthorized room joining, duplicate XP
rewards, duplicate leaderboard updates, client-side winner manipulation.
Use authenticated server actions, database transactions, state version validation,
idempotency keys and rate limiting.

## 33. UI and Website Theme Rules

Use the existing SPYDEXDRAFTX website design.
Default Sakura theme:
- Main Background: #3B5541
- Game Panels: #344E3B
- Sakura Pink: #F09CBA
- Primary Text: #F6F0DF
- Light Pink Border: #FFD0DF
- Bid Button Green: #4B9556
- Pass Button Pink: #CA5A78
- Victory Gold: #F7D57D
Include: Japanese Sakura garden background, falling cherry blossom petals,
translucent sage-green panels, thin pink glowing borders, cream typography,
rounded buttons, premium anime character cards, smooth transitions,
animated character reveals, responsive layouts, matching Victory and Defeat screens.
Connect the game to the existing website theme system.
Changing the website theme must update the gameplay appearance without changing game rules.

## 34. Responsive Gameplay Rules

Desktop: local player panel on the left, current character in the center,
opponent panel on the right, auction controls below the character,
interaction items at the top-right.
Mobile Landscape: preserve the three-section gameplay structure.
Keep budgets, timer and controls visible. Use touch-friendly buttons.
Mobile Portrait: compact player information at the top, large character card
in the center, expandable drafted character lists, sticky bidding controls,
accessible interaction buttons.
Do not remove functionality on smaller screens.

## 35. Complete Game Flow

Create Room → Invite Friend → Ready → Start Match → Receive $20 → Reveal Character
→ Bid or Pass → Award Character → Deduct Winning Amount → Reveal Next Character
→ Complete 9 Lots → Compare Teams → Calculate Winner → Victory/Defeat/Draw
→ Award XP → Rematch or Return to Lobby.

## 36. Mandatory Testing

Test the game using two separate authenticated browser sessions.
Verify: both players start with $20; all 9 auction characters appear correctly;
both players see the same character; every bid increases by exactly $1;
player turns alternate correctly; timer resets correctly; timer expiration
processes a Pass; zero-dollar purchases work; only the winning player pays;
players cannot exceed their budget; pass correctly settles the auction;
character ownership updates instantly; special abilities respect usage limits;
cosmetic interactions do not influence results; page refresh restores match state;
reconnect works correctly; Victory and Defeat screens display correctly;
draw handling works; match history is saved once; XP is awarded once;
rematch resets the correct data; mobile and desktop layouts work;
existing website features continue working.

## 37. Strict Development Instructions

Do not remove, replace or break any existing SPYDEXDRAFTX functionality.
Preserve: existing homepage, existing website logo, existing navigation,
Learn button, Play button, existing game modes, battle rooms, user accounts,
authentication, user profiles, XP system, leaderboards, match history,
database records, existing themes, mobile responsive design.
Do not redesign the entire website.
Only integrate the new Anime Auction mode and associated result screens.
Use the supplied UI reference images for appearance and the supplied gameplay
video for the core auction mechanics.
Do not create static placeholders or non-functional buttons.
All gameplay buttons, controls, timers, room settings and multiplayer interactions
must actually work.
Do not perform destructive database migrations without approval.
Do not deploy incomplete or untested changes.
The final result must be a fully functional multiplayer browser-based Anime Auction
game matching my supplied references and existing SPYDEXDRAFTX website.

## 38. Reference Verification

The supplied gameplay reference demonstrates the $20 starting budget,
9 auction lots, live bidding, passing, zero-dollar purchases, drafted teams
and insufficient-budget behavior.
The exact internal rules for special abilities, automatic timeout handling,
final winner calculation, XP rewards and cosmetic interactions are not fully
demonstrated.
Treat the corresponding rules in this specification as configurable
implementation defaults rather than verified original game mechanics.
Keep the original auction experience as close to the reference as possible.
