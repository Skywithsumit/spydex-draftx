-- SPYDEX DRAFTX — 0014: 2 new Naruto characters for the Daily Draft deck
-- Run AFTER 0001–0013 in the Supabase SQL editor. Idempotent: safe to re-run.
--
-- Sakura Haruno + Jiraiya complete the 9-card Naruto deck (the universe had
-- only 7 characters, so a Daily Draft day on Naruto could never be a pure
-- Naruto deck). Stats match src/lib/data.ts exactly; prices follow the same
-- rating tiers as migration 0008 (Sakura 86.6 -> $3, Jiraiya 91.7 -> $5).

insert into public.characters (id, name, universe_id, form, description, price) values ('sakura-haruno', 'Sakura Haruno', 'naruto', 'Base', 'The kunoichi of Team 7 — monstrous strength and the finest medical ninjutsu in Konoha.', 3) on conflict (id) do update set name = excluded.name, universe_id = excluded.universe_id, form = excluded.form, description = excluded.description, price = excluded.price;
insert into public.character_ratings (character_id, attack, speed, durability, abilities, intelligence, experience) values ('sakura-haruno', 88, 84, 86, 90, 88, 82) on conflict (character_id) do update set attack = excluded.attack, speed = excluded.speed, durability = excluded.durability, abilities = excluded.abilities, intelligence = excluded.intelligence, experience = excluded.experience;
insert into public.character_forms (character_id, form_name, description) values ('sakura-haruno', 'Base', 'The kunoichi of Team 7 — monstrous strength and the finest medical ninjutsu in Konoha.') on conflict (character_id, form_name) do nothing;
insert into public.characters (id, name, universe_id, form, description, price) values ('jiraiya', 'Jiraiya', 'naruto', 'Base', 'The Toad Sage — one of the Legendary Sannin, master of Sage Mode and the Rasengan.', 5) on conflict (id) do update set name = excluded.name, universe_id = excluded.universe_id, form = excluded.form, description = excluded.description, price = excluded.price;
insert into public.character_ratings (character_id, attack, speed, durability, abilities, intelligence, experience) values ('jiraiya', 90, 88, 88, 95, 92, 97) on conflict (character_id) do update set attack = excluded.attack, speed = excluded.speed, durability = excluded.durability, abilities = excluded.abilities, intelligence = excluded.intelligence, experience = excluded.experience;
insert into public.character_forms (character_id, form_name, description) values ('jiraiya', 'Base', 'The Toad Sage — one of the Legendary Sannin, master of Sage Mode and the Rasengan.') on conflict (character_id, form_name) do nothing;
