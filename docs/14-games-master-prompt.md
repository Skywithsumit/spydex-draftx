# SPYDEX DRAFTX — 14 Game Modes Master Prompt

Source: Sumit, 2026-12-09 11:49 IST (Hinglish message + full English master prompt).
Reference image (6-panel collage: home, multiplayer lobby, role draft, mystery
auction, build a character, who am I):
`~/workspace/user/media_library/image/684f5dc5-ad27-40ea-8692-7dfb692937db.jpg`
Gameplay reference: draftparty.me (https://draftparty.me/) — concepts/rules only.
Do NOT copy its copyrighted assets or branding. Original branding/UI/animations.

Sumit's recommendation: build in phases. FIRST complete Role Draft, Mystery
Auction, Build a Character, Anime Imposter. THEN the remaining 10 modes.
Also: lobby + database first, then games; Supabase Realtime; real structured
character data; test each game separately; Vercel + Supabase deployment.

## Standing context (do not rebuild from scratch)
SPYDEX already exists and is live (Next.js + Supabase + Vercel, 83 chars,
22 universes, rooms, Realtime, auction, Daily Draft, Solo Role Draft, battles,
leaderboard). This master prompt is written as a greenfield spec — treat it as
an EXTENSION plan on the existing platform: reuse rooms/Realtime/characters/
rating engine/simulator. Never break existing working features.

Existing coverage (audit before building):
- Role Draft: EXISTS solo-only (/solo-role-draft, 6-round, themes, Fair/Chaos,
  Beat the Boss). Multiplayer room version does NOT exist.
- Mystery Auction: PARTIAL — Character Auction exists (2 players, $20 fixed,
  $1 lots, 10 lots, OPEN names, 5-char teams, proven live). Mystery/clue/troll/
  secret-theme layer does NOT exist.
- Daily Draft: EXISTS (/daily, Season 1, 9-card deck, 5 picks, Captain x3,
  Vice x2, one attempt/day, leaderboard). Prompt's version uses 8 roles — the
  existing implementation is the real one; do not silently replace it.
- Build a Character, Perfect Anime Draft, Who Am I, Anime Imposter, Closest
  Without Going Over, Anime Guess Who, Forehead, Keep 3, Anime Scale,
  Guess the Age, Name Chain: do NOT exist yet.
- Data gaps (honest): roster has NO ages / story periods (Guess the Age needs
  sourced age data); NO real ranking datasets (Closest needs real rankings,
  never invented); NO 1-5 Strength/Speed/Intelligence/Durability/Skill/
  Charisma/Luck fields (roster has 6 rating dimensions 0-100); NO per-anime
  per-role character stats (role stats must map honestly to existing ratings).

## Global requirements (all modes)
- Fully functional, not a visual prototype. Every button/timer/score/room/vote/
  multiplayer action actually works. No fake buttons, no fake multiplayer,
  no random scores, no placeholder screens.
- Dark futuristic gaming UI (black/deep navy, neon purple/blue/red, glassmorphism).
- Nav: Home, Play Games, Multiplayer, Daily Challenge, Leaderboard, Profile,
  Settings. Homepage: logo, animated bg, featured game of the day, all 14 modes,
  Play Now, online player count (REAL presence only, never fabricated), recent
  winners (real), daily challenge, global leaderboard, Create/Join Room.
- Multiplayer: real-time sync, server-authoritative scoring, synced timers,
  reconnect, disconnect handling, host migration, no duplicate submissions,
  no unauthorised score changes, ties handled. Pass-and-play where applicable;
  private-screen games must be online multiplayer.
- Game speeds: Fast / Normal / Relaxed (1.5x) / Chill (2x).
- Rooms: host creates private room, unique 5-char code (SPYDEX uses 6-char
  codes — keep the existing 6-char system, do not change it), host picks mode/
  anime/categories/rounds/difficulty/speed; join by code or invite link; lobby
  shows player list, Ready status, Host indicator, Invite, Start, Leave.
- Animations + sound: card pop-in/reveal, rare effects, glow/fade, VS screen,
  battle presentation, voting reveal; original synth SFX (click, select,
  reveal, bid, outbid, countdown, timer, correct/wrong, vote, victory, defeat);
  master/music/SFX volume + mute; never autoplay loud audio before interaction.
- Character DB fields: id, name, anime, portrait, description, tier S/A/B/C/D,
  Strength/Speed/Intelligence/Durability/Skill/Charisma/Luck 1-5, abilities,
  affiliation, age, story period, role compatibility, source refs. No fabricated
  stats, no duplicate IDs, corrections via admin.
- Profile: username, avatar, games played/won, win %, highest score, favourite
  game, daily streak, recent history. Leaderboards: overall/weekly/monthly/
  daily/game-specific. Every match saves players, mode, scores, winner, date,
  config.
- Admin dashboard: manage anime/characters/ratings/rules/budgets/daily
  challenges, stats, activity, reports, disable broken content, monitor errors.
  Admin-only.
- Tech: Next.js, TypeScript, Tailwind, Framer Motion, Supabase/PostgreSQL/
  Realtime. RLS everywhere. Scoring server-side; validate every action; never
  trust client scores; protect secret assignments; prevent duplicate submissions
  and unauthorised room access; reconnect/session recovery.
- Mobile: touch-friendly, no horizontal overflow, responsive grids/cards/
  auction/lobby, portrait + landscape.
- Testing: test every mode (creation, join, sync, selection, budget, voting,
  timer, scoring, win/loss, restart, reconnect, daily submission) + edge cases
  (disconnects, host disconnect, simultaneous submit, timer expiry, invalid
  character, empty answer, ties, insufficient budget, duplicate votes, refresh
  mid-match). Test widths 375 / 430 / 1280 / 1440. Fix critical bugs first.
  Never claim a feature works unless tested.

## The 14 modes (rules summary — full detail in Sumit's original message)

1. ROLE DRAFT (1-8p): blind character cards, assign to roles. Anime role sets:
   Naruto (Ninjutsu, Taijutsu, Genjutsu, Chakra, Speed, Intelligence,
   Durability, Overall Power); One Piece (Devil Fruit, Haki, Swordsmanship,
   Speed, Strength, Durability, Intelligence, Overall Power); JJK (Cursed
   Technique, Domain Expansion, Cursed Energy, Speed, Strength, Intelligence,
   Durability, Overall Power); All Anime/Custom (Captain, Vice Captain, Tank,
   Healer, Support, Duelist, Technique, Aura). Fair Mode (same tier per round)
   vs Chaos Mode (random tiers). Beat the Boss (boss excluded, team power >=
   boss benchmark = win). Solo: Captain x3, Vice Captain x2 weighting.
   Result: lineup, cards, compatibility, total power, boss comparison, winner.
2. MYSTERY AUCTION (2-8p): $20 virtual, 4-char teams, $5 min per slot
   (standard). Lots shown by CLUE not name. Open Mode (real name), Troll Mode
   (true but misleading descriptions), Mixed Clues (stats / canon group /
   two traits / story clue, random per lot). Secret Theme: hidden theme links
   all lots; correct guess +$3; revealed at end. Rules: never bid over budget
   or over team size; simultaneous bids + countdown; server tie rule. Result:
   simultaneous reveal, chars, money spent/left, team strength, theme bonus,
   winner.
3. BUILD A CHARACTER (2-6p): $15 budget, 4 trait categories (Strength,
   Speed, Intelligence, Durability), 5 choices each priced $5-$1, one per
   category, never exceed $15. Ratings: overall power, synergy, weaknesses,
   special compatibility, final score. Scenarios (8): Build Your Army, Take
   Out Your Best Friend, The Heist, Plan the Perfect Date, Break Out of
   Prison, Open a Ramen Shop, Kaiju Attack, The Road Trip — each with own
   objective, options, restrictions, scoring, voting. Voting: all builds
   shown, cannot vote for self, results + winner.
4. PERFECT ANIME DRAFT (2-6p): build an ultimate anime from components of
   different series. Budget $20. Six categories: Main Character, Power System,
   Villain, Signature Move, Opening, Ending (3-6 categories allowed, Main
   Character mandatory). Auction per component; winner can't bid further in
   that category; last player missing a category gets a free pick. Budget
   protection: reserve $1 per category still needed (e.g. $20 - 5 needed =
   max first bid $15). Curse cards (40% filler, villain plot armor,
   controversial ending, protagonist loses ability) pay bonus credits to
   accepters, reward rises until accepted. Final vote for the anime you'd
   most like to watch.
5. WHO AM I? (2-10p): secret character, 3 progressively easier clues.
   Correct on clue 1 = 3 pts, clue 2 = 2, clue 3 = 1, wrong = 0. Race Mode:
   first to identify N characters wins. Answer input, reveal animations,
   SFX, scoreboard, round history.
6. ANIME IMPOSTER (3-10p): one secret character for all normal players; one
   random Imposter gets only the anime name. Clues -> discussion -> vote.
   Group catches Imposter = group wins, but Imposter gets one final guess at
   the character; correct guess steals the win. Wrong vote = Imposter wins.
   Private role cards; never expose secret roles.
7. CLOSEST WITHOUT GOING OVER (1-10p): guess a position on a REAL ranking
   list without going past the target rank. Categories: most popular,
   highest-rated, best of 2010s, since 2020, movies, manga, most-loved
   characters. Exact = 5, closest below = 3, 2nd = 2, 3rd = 1, over target =
   Bust 0. Over/Under mode (either side, no bust). Double Down once/game
   (double points; bust/miss = -2). REAL datasets only, show source + update
   date. Never invent ranking positions.
8. ANIME GUESS WHO (2-8p, online): 24-char board (portrait, name, anime,
   gender, affiliation, abilities). Each side secretly picks one; one blind
   guess first (correct +2, wrong loses round). Per turn: one of 3 generated
   question cards or a custom question; structured answers for predefined
   questions (Yes/No/Kinda), opponent answers custom ones. Flip eliminated
   cards down. Correct final guess wins the round; wrong loses it. Teams:
   Pink/Blue for 3+ players. No mandatory timer.
9. FOREHEAD (3-10p, online only): everyone sees everyone else's character
   except their own. Turns: active player asks Yes/No questions (Yes/No/
   Kinda); majority Kinda = one extra question. Hot Seat after 5 questions:
   one-word hints. Scoring: guess in <=3 questions = 3 pts, <=6 = 2, else 1.
   Private log, question history, answer voting, turn management, reveal,
   live scores.
10. KEEP 3, THE REST HUNT YOU (solo): 10 characters one at a time from
    S/A/B tiers; Keep or Cut each (cut = gone forever, no peeking ahead);
    must keep exactly 3 (if too many cut, remaining picks assigned blindly).
    Battle: kept 3 vs strongest 3 of the 7 cut (real ratings) + daily twist
    trait. Win/survive = +2 pts; lose = defeat. Show both teams, stats, and
    which attributes decided it.
11. ANIME SCALE (1-10p): secret character; guess a name, get similarity
    0-100 (same anime, team/affiliation, power, strength, abilities, stats)
    + stronger/weaker hint. 100 = identified. Scoring: 1st lap 3 pts, 2nd 2,
    3rd 1. Search/autocomplete, guess history, similarity meter, scoreboard.
    Real character data, never random similarity.
12. GUESS THE AGE (1-10p): character + story period shown; guess the age.
    Hint Older/Younger; up to 3 attempts. Scoring: 1st try 3, 2nd 2, 3rd 1,
    none 0. Store age + story period separately; sourced info only; if age
    unknown/disputed, do NOT invent an answer; say which version/period the
    answer refers to.
13. NAME CHAIN (2-10p): chain of character names; next name starts with the
    last letter of the previous (Naruto -> Obito -> Orochimaru -> Usopp).
    Fresh 30s timer per player, resets after each valid answer. No repeats;
    validate against selected anime / All Anime DB; normalise punctuation/
    spaces and final letters. Bomb timer hits zero on your turn = you lose
    the round, everyone else scores. Modes: online, one-phone pass-and-play,
    anime-specific, All Anime. Bomb/countdown/shake/warning sound/explosion
    animations.
14. DAILY DRAFT (solo): same 9 cards for everyone every day; one submission/
    day; save progress. 8 roles (Captain, Vice Captain, Tank, Healer,
    Support, Duelist, Technique, Aura); pick 8 of 9, one unused. Captain x3,
    Vice Captain x2, other roles role-specific rating. One daily attempt,
    streak, global leaderboard, shareable result, previous-day archive,
    countdown to next challenge. Prevent multi-submit via refresh/device
    change. (Existing /daily is the real implementation — see note above.)

## Workflow (Sumit's)
Phase 1: Architecture + database. Phase 2: Homepage + design system.
Phase 3: Multiplayer lobby. Phase 4: All 14 game engines. Phase 5: Character
DB + scoring. Phase 6: Animations + audio. Phase 7: Profiles + leaderboard.
Phase 8: Admin dashboard. Phase 9: Testing + bug fixing. Phase 10: Deployment.
But per Sumit's phasing rule: lobby + DB first, then games in small phases —
Phase 1 = Role Draft + Mystery Auction + Build a Character + Anime Imposter,
then the remaining 10.
