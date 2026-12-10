# Anime Auction — Reference Video Analysis

Source video: `~/workspace/user/media_library/video/c9/c95665594fb05628759a8866d776ebfe63b2bc9cf5ac3744febfd11cc25eccec.mp4`
Received from Sumit 2026-12-10 02:47 IST. 67.3 s, 1248×576, 60 fps, H.264/AAC.
Frames: `docs/references/auction/video-frames/f-001.jpg` … `f-022.jpg` (1 frame / 3 s).

## What the video is

A screen recording of the ORIGINAL auction game running in Roblox
(blocky avatars, green studded baseplate, Roblox UI top-left). Players:
"Spydex" (YOU, local) vs "kinon_118" (opponent). It covers lots 1–6 of 9
and ends mid-match — lots 7–9 and the final result screen are NOT in the video.
The victory screen comes only from the reference image.

The SPYDEX web version must match the video's MECHANICS and the two reference
images' UI (sakura garden, sage-green panels, cream text) — NOT the Roblox 3D scene.

## Lot-by-lot transcript

- LOT 1/9 — Sinbad (Magi). Timer 20. Bidding climbs; Spydex "leading $8" while
  his budget still shows $20 (money is NOT deducted per bid). Opponent passes.
  "You bought it for $10". Spydex $20 → $10. DRAFTED (1): Sinbad $10.
- LOT 2/9 — Ichibe Hyosube (Bleach). Spydex bid $1, kinon $2, Spydex "leading $5"
  (YOUR BID $5), kinon bid $4. "You bought it for $5". Spydex $10 → $5.
  DRAFTED (2): Sinbad $10, Ichibe $5.
- LOT 3/9 — Chrollo Lucilfer (Hunter x Hunter). "UP FOR AUCTION / NO BIDS".
  kinon deciding → "You bought it for $0". DRAFTED (3): Chrollo $0.
  → $0 rule VERIFIED on video.
- LOT 4/9 — Featherine Augustus Aurora (Umineko: When They Cry).
  "Opening bid — your call". Spydex $3, kinon $4, Spydex $5, kinon $6.
  Spydex has $5, next bid would be $7 → "Not enough cash to raise — you can
  only pass." in red, +$1 button GREY/DISABLED, Pass still available.
  → Insufficient-budget behaviour VERIFIED on video (exact warning text).
  Spydex passes → "kinon_118 bought it for $6". kinon $20 → $14. DRAFTED (1).
- LOT 5/9 — Ichigo Kurosaki (Bleach). kinon $1, Spydex $2, kinon $3, Spydex $4,
  kinon $5 → "Not enough cash to raise — you can only pass." again → Spydex
  passes → "kinon_118 bought it for $5". kinon $14 → $9. DRAFTED (2).
- LOT 6/9 — Artoria Pendragon (Fate/stay night). "UP FOR AUCTION / NO BIDS",
  gold starburst reveal animation over the card, status "Raising...",
  Spydex bid $1, kinon $2 → "kinon_118 bought it for $2". kinon $9 → $7.
  DRAFTED (3): Featherine $6, Ichigo $5, Saber $2. Video ends here.

## Mechanics verified on video (match the written spec §4–§11)

- $20 starting budget per player; 9 lots; 20-second timer, reset after every bid
  (timer shows 20 again at each new turn/bid).
- Bids increase by exactly +$1; turns alternate; only the active player can act
  ("kinon_118 is deciding..." / "Price is $N — your call" / "Opening bid — your call").
- Settlement-only deduction: budget display does not move while leading a bid;
  only the winner's budget drops, by the final price, at settlement.
  Losing bidders lose nothing.
- $0 rule: opening pass with NO BIDS awards the character to the opponent for $0.
- Insufficient budget: +$1 grey/disabled + exact red warning
  "Not enough cash to raise — you can only pass."; Pass stays available.
- Pass settles the lot: character goes to the highest bidder, then the next lot
  reveals automatically.
- Purchase messages: "You bought it for $X!" / "kinon_118 bought it for $X".
- Drafted lists on both sides with thumbnail + name + price paid, count,
  budget, latest bid ("bid $N" / "leading $N").
- Character card shows image, name, anime series, lot number, timer above the card.
- Card border changes: gold at reveal, red/pink while the opponent leads.
- Status texts observed: "kinon_118 is deciding...", "Price is $N — your call",
  "Opening bid — your call", "Raising...", "UP FOR AUCTION / NO BIDS".
- "HA" big red laugh/taunt text appears near the opponent after they win lots
  (cosmetic taunt effect).
- Chat badge increments 1→5 during the match (chat exists in the Roblox original;
  SPYDEX has no chat — do not fake one).
- Item buttons (Flashbang / Tomato / Fat Seal / Filter) show 0/9 quantity the
  whole video and are NEVER used. Steal and +5 Draft Cash buttons are visible
  the whole video and are NEVER used. Per the spec these stay disabled in
  Classic/Ranked and are enabled only in Chaos/custom matches.

## NOT shown in the video (do not invent; use spec + victory image)

- Lots 7–9, final team comparison, Victory/Defeat/Draw screens, XP/coins.
- Steal / +5 Draft Cash usage, any item usage, timer expiry, reconnect, rematch.
- The video's character art is copyrighted anime art from the Roblox original;
  SPYDEX uses its own original portraits (per standing rule).
