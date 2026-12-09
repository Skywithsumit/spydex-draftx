# SPYDEX DRAFTX — Sakura Eclipse Premium Dashboard brief

Reference image (Sumit's screenshot, strict visual source of truth):
`~/workspace/user/media_library/image/4ffaabd2-f986-4ce6-926e-53bcf57a3532.png`

Sumit's instruction (2026-12-09): redesign the dashboard to match the reference as
closely as possible. Theme name: **Sakura Eclipse — Premium Edition**. Also add it as
a selectable theme in Settings (alongside Sakura Night / Matcha Dusk / Midnight) so
future anime themes can be added the same way.

## Theme — Sakura Eclipse
- Background #080612, secondary #100C20, card #1B1530
- Electric Purple #9333EA, Neon Violet #B04CFF, Sakura Pink #F472B6
- Cyan Blue #60A5FA, Premium Gold #E8C477
- Text #F8F7FF, secondary text #B8B0CC, success #34D399, defeat #FB7185
- Typography: Inter or Plus Jakarta Sans for UI; Cinzel or Playfair Display for
  cinematic event titles and character names.
- Midnight-purple + obsidian, cherry blossoms at screen edges, floating petals,
  temples/mountains, glowing purple moon, glassmorphism panels, gold/violet
  illuminated borders. Do NOT use the whole reference screenshot as a background —
  separate background/decorative assets. Do NOT introduce a sage-green background
  in the dashboard (sage stays only on the landing/entered homepage).

## Layout (desktop ~1648×928, 16:9; CSS Grid; outer padding 32–48px; gaps 12–16px; radius 12–16px)
1. Top navbar (sticky): circular logo + SPYDEX DRAFTX gradient wordmark + "DRAFT YOUR
   LEGENDS" + SDX badge | Dashboard, Draft, Characters, Universes, Leaderboard
   (active tab = purple gradient + glowing bottom border) | green Live indicator,
   avatar, dynamic username, Guest/registered badge, Log in, Start Battle button,
   Settings icon, Logout icon.
2. Cinematic welcome hero: big avatar, "Welcome back, [Username]" (purple→blue
   gradient name), account creation date, guest info when applicable; silver-haired
   swordsman art, moon, temple, sakura; right side Create Battle (gradient) +
   Join Room (dark glass, gold border). Gold corner detailing. Art must never cover
   text/buttons.
3. Guest notification banner (guests only): gold info icon, "Playing as Guest",
   temp-account explanation, "Log in to save progress" + "Sign up free".
4. Five equal stat cards (real DB stats; new accounts show 0, never fabricated):
   Total Battles (torii/moon), Wins (gold trophy/laurel), Losses (crimson),
   Win % (cyan mountains), XP (purple crystal). Smooth number transitions, hover.
5. Middle row (3 columns: 37% / 31% / 32%):
   - Seasonal Event "Sakura Eclipse Draft Festival": pink eclipse, pagoda, sakura
     forest; badge, countdown, Join Event + Event Rewards buttons, reward art.
   - Rank Progression: 5 metallic emblems Bronze/Silver/Gold/Platinum/Diamond on
     an illuminated line; current rank glow; current XP / next-rank XP; progress
     bar; View Ranks. Guests show Unranked + login-required note.
   - Featured Character carousel: name (serif), rarity/universe/role badges,
     View Details, prev/next + position dots.
6. Bottom row (4 columns): Recent Battles (empty state art + "No battles yet" +
   Start Your First Battle / Full History; real rows when data exists) | Daily
   Missions (0/4, refresh countdown, icon/title/desc/progress bar/gold XP badge,
   claimable state) | Achievements (0/7, existing 7 definitions, metallic badges,
   progress, locked/unlocked) | Live Activity (Live badge, avatar, username,
   activity, relative time).
7. Animations: falling petals, branch sway, slow bg movement, button glows, rank
   glow, progress bars, carousel transitions, unlock effects, hover elevation,
   loading skeletons. Must not block clicks; respect reduced-motion + effects-off.
8. Buttons: primary = purple/magenta/cyan gradient + luminous outline + glow;
   secondary = dark glass + gold/lavender border. EVERY button must work — no dead
   buttons, no placeholder links.
9. Responsive: mobile = compact nav + drawer, 2-col stats where possible,
   single-column event/featured, scrollable rank, stacked bottom panels, no
   horizontal overflow. Do not just shrink the desktop dashboard.

## Assets
Generate original illustrations via the media pipeline for: Sakura Eclipse bg,
branches, hero swordsman, event illustration, featured character art, 5 stat
backgrounds, empty-state art. Prefer SVG/CSS for rank emblems + achievement badges
(metallic gradients) rather than generated images. All art must share one anime art
direction/lighting/grading. No mismatched stock. WebP/AVIF for illustrations,
SVG for icons.

## HONESTY — hard rules (Sumit's standing rules + the spec's own rules)
- REAL DATA ONLY. Never hardcode example usernames, XP, missions, or live activity.
  Never fabricate players, false activity, or fake live status.
- Featured character MUST be a real roster character (83 chars, public/characters/).
  "Rikuto Hoshigami" / "Celestial Blades" are FICTIONAL — do not add them to the
  roster and do not present them as real. Use a real swordsman-type roster
  character with its real name/universe/role/rarity.
- Rank: honest XP→rank mapping with configurable thresholds. NEVER highlight Gold
  (or any rank) unless actually earned. Guests = Unranked.
- Seasonal Event: there is NO seasonal-event backend. Wire the REAL Daily Draft
  Season 1 (real day number, real universe rotation, real midnight-reset countdown,
  real Daily XP +100/+25) under the festival branding; Join Event → /daily. Do NOT
  invent exclusive character cards, legendary frames, or XP crystals as rewards.
  If the wiring cannot be honest, show an upcoming-event state instead.
- Daily Missions: there is NO missions backend. Compute progress ONLY from real DB
  data (today's battles, today's draft picks, etc.). Reward claims need a server
  RPC — DRAFT the migration locally (e.g. supabase/migrations/0023_missions.sql,
  NOT run live) and until it runs live, claims show an honest locked/unavailable
  state. NEVER award XP client-side (anti-cheat hole) and never show fake claimed
  rewards.
- Live Activity: real recent public events only (recent battles, room joins from
  the DB via Supabase realtime); honest empty state when there is none. Do NOT
  reuse the reference's invented names (RavenKite, MiyuDraft, AstraNova, ZenKuro,
  LunaAria).
- Preserve all existing working features, auth, multiplayer, RLS, battle dedup.
  No destructive migrations, no live SQL, no production data changes.

## Scope
Dashboard page + shared app Navbar styling only. Landing page, landing menu,
auth-modal trigger, footer, and defect-fix files are OUT of scope — do not touch
them. Keep the existing dashboard routes/actions working (Create Battle → /create,
Join Room → /join, etc.).

## Verification
Lint clean, tsc clean, logic tests 369/0, local + Supabase builds PASS,
Playwright E2E desktop 1440 + tablet + mobile 390 (every panel renders with real
or honest-empty data; every button navigates/acts; 0 overflow, 0 console errors).
Screenshots + video under docs/live-preview/sakura-eclipse-dashboard/. Compare
screenshots against the reference and fix visual inconsistencies.
