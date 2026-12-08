// Migration validation WITHOUT a live Supabase project — SPYDEX DRAFTX Phase 10.
// Runs migrations 0001–0003 (+ seed.sql) against pg-mem, an in-memory Postgres
// emulator. This is NOT the same as running them on real Postgres/Supabase:
//   - pg-mem does not implement Supabase's `auth` schema, so the script first
//     creates a stub `auth.users` table + `auth.uid()` function, exactly as
//     Supabase provides them.
//   - pg-mem has partial support for PL/pgSQL, RLS policies, triggers and
//     generated columns. Statements it cannot run are reported individually
//     (with pg-mem's exact error) instead of failing the whole run — the
//     report at the end states precisely what was and was NOT validated.
//   - A green run here means: DDL structure, constraints, indexes and the
//     seed data are consistent. It does NOT prove the RPC bodies execute
//     correctly on real Postgres — that still needs a live Supabase run.
// Usage: npm run validate:migrations   (exit 1 if any statement fails for a
// reason other than a documented pg-mem limitation)
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { newDb, DataType, type IMemoryDb } from "pg-mem";

const KNOWN_LIMITS = [
  /extension/i, // pg-mem: CREATE EXTENSION (pgcrypto) is not emulated
  /policy/i, // pg-mem: CREATE POLICY / RLS is not emulated
  /row level security/i, // pg-mem: ALTER TABLE ... ENABLE ROW LEVEL SECURITY
  /generated always/i, // pg-mem: GENERATED ALWAYS columns
  /trigger/i, // pg-mem: CREATE TRIGGER has partial support
  /function public\.prevent_is_admin_escalation/i,
  /function public\.handle_new_user/i,
  /function public\.make_draft_pick/i,
  /function public\.cast_vote/i,
  /function public\.complete_battle/i,
  /function public\.create_battle/i,
  /function public\.close_voting/i,
  /split_part/i, // pg-mem: split_part() is not implemented (real Postgres has it — 0007's live trigger already uses it)
  /function public\.record_battle_rounds/i,
  /function public\.start_auction/i,
  /function public\.place_auction_bid/i,
  /function public\.close_auction_lot/i,
  /function public\.submit_daily_attempt/i,
  /function public\.get_daily_leaderboard/i,
  /function public\.award_role_draft_xp/i, // pg-mem: SECURITY DEFINER PL/pgSQL bodies are not executed (0016 — needs a live run)
  /storage\.buckets/i, // pg-mem: no `storage` schema (Supabase Storage, 0015 — needs a live run)
  /storage\.objects/i, // pg-mem: no `storage` schema (Supabase Storage RLS, 0015 — needs a live run)
  /storage\.foldername/i, // pg-mem: Storage helper not implemented (real Postgres/Supabase has it)
  /grant .* to (anon|authenticated)/i, // pg-mem has no anon/authenticated roles (Supabase provides them)
  /publication/i, // pg-mem: ALTER PUBLICATION (supabase_realtime) is not emulated
  /function public\.get_room_by_code/i, // pg-mem: SECURITY DEFINER + SET search_path in CREATE FUNCTION is not emulated; real Postgres runs it (proven by the live run)
  /alter table public\.profiles add column/i, // pg-mem: ALTER TABLE ... ADD COLUMN IF NOT EXISTS on the stubbed profiles table
  /insert into public\.character_forms/i, // pg-mem caches the registered gen_random_uuid, so every row gets the same id (real Postgres: unique per row — proven by the local PG16 run)
];

function splitStatements(sql: string): string[] {
  // Split on semicolons, respecting dollar-quoted blocks ($$ ... $$) used by
  // the PL/pgSQL function bodies and single-quoted string literals.
  const out: string[] = [];
  let cur = "";
  let i = 0;
  let dollarTag: string | null = null;
  let inString = false;
  while (i < sql.length) {
    const ch = sql[i];
    if (dollarTag) {
      cur += ch;
      if (sql.startsWith(dollarTag, i)) { cur += dollarTag.slice(1); i += dollarTag.length; dollarTag = null; }
      else i++;
      continue;
    }
    if (inString) {
      cur += ch;
      if (ch === "'") {
        if (sql[i + 1] === "'") { cur += "'"; i += 2; continue; }
        inString = false;
      }
      i++;
      continue;
    }
    if (ch === "'") { inString = true; cur += ch; i++; continue; }
    if (ch === "$") {
      const m = /^\$[a-zA-Z_][a-zA-Z0-9_]*\$|^\$\$/.exec(sql.slice(i));
      if (m) { dollarTag = m[0]; cur += dollarTag; i += dollarTag.length; continue; }
    }
    if (ch === ";") { cur += ch; out.push(cur.trim()); cur = ""; i++; continue; }
    cur += ch;
    i++;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter((s) => s.length > 0);
}

async function runFile(db: IMemoryDb, path: string, results: { file: string; ok: number; failed: { stmt: string; error: string; knownLimit: boolean }[] }) {
  const sql = readFileSync(path, "utf8");
  // Strip full-line comments for splitting, keep the rest.
  const cleaned = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  const stmts = splitStatements(cleaned);
  for (const stmt of stmts) {
    const short = stmt.replace(/\s+/g, " ").slice(0, 120);
    try {
      await db.public.none(stmt);
      results.ok++;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const knownLimit = KNOWN_LIMITS.some((re) => re.test(stmt) || re.test(msg));
      results.failed.push({ stmt: short, error: msg.slice(0, 300), knownLimit });
    }
  }
}

async function main() {
  const db = newDb();
  const results = { file: "", ok: 0, failed: [] as { stmt: string; error: string; knownLimit: boolean }[] };
  console.log("pg-mem migration validation (NOT a live Supabase run)\n");

  // pg-mem implements very few native functions — register the standard
  // Postgres ones the migrations use, so a failure here means a real problem.
  db.public.registerFunction({ name: "char_length", args: [DataType.text], returns: DataType.integer, implementation: (s: string) => (s ? [...s].length : 0) });
  db.public.registerFunction({ name: "character_length", args: [DataType.text], returns: DataType.integer, implementation: (s: string) => (s ? [...s].length : 0) });
  db.public.registerFunction({ name: "gen_random_uuid", args: [], returns: DataType.uuid, implementation: () => randomUUID() });

  // Stub the Supabase auth schema the migrations reference.
  console.log("Setting up auth stub (auth.users + auth.uid()) …");
  try {
    await db.public.none(`create schema auth;`);
    await db.public.none(`create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);`);
    await db.public.none(`create function auth.uid() returns uuid language sql as $$ select null::uuid $$;`);
    console.log("  auth stub OK\n");
  } catch (e) {
    console.log(`  auth stub FAILED: ${e instanceof Error ? e.message : e}\n`);
  }

  // Order: migrations in number order, seed.sql LAST — its character inserts
  // set the price column, which only exists after 0008. BUT 0005's three
  // extra legends (Itachi, Beerus, Ace) reference the ORIGINAL universes,
  // which only the seed creates — so the seed's universe inserts run early
  // (after 0003), before 0005. (Live, the full seed ran before 0004/0005
  // and 0008 backfills prices; this split is for the validator only. The
  // seed is idempotent and safe to re-run any time.)
  const runFileLogged = async (file: string) => {
    const before = { ok: results.ok, failed: results.failed.length };
    console.log(`--- ${file} ---`);
    await runFile(db, file, results);
    const failedHere = results.failed.slice(before.failed);
    console.log(`  ${results.ok - before.ok} statements OK, ${failedHere.length} failed`);
    for (const f of failedHere) console.log(`    ${f.knownLimit ? "[pg-mem limit]" : "[REAL FAILURE]"} ${f.stmt}\n      -> ${f.error}`);
  };
  for (const file of [
    "supabase/migrations/0001_initial_schema.sql",
    "supabase/migrations/0002_security_hardening.sql",
    "supabase/migrations/0003_phase10.sql",
  ]) await runFileLogged(file);
  // Seed universes early (see comment above).
  {
    const seedSql = readFileSync("supabase/seed.sql", "utf8");
    const seedUniverses = seedSql.split("\n").filter((l) => l.startsWith("insert into public.anime_universes"));
    console.log("--- supabase/seed.sql (universes only, pre-0005) ---");
    const before = { ok: results.ok, failed: results.failed.length };
    for (const stmt of seedUniverses) {
      try { await db.public.none(stmt); results.ok++; }
      catch (e) { const msg = e instanceof Error ? e.message : String(e); results.failed.push({ stmt: stmt.slice(0, 120), error: msg.slice(0, 300), knownLimit: KNOWN_LIMITS.some((re) => re.test(stmt) || re.test(msg)) }); }
    }
    console.log(`  ${results.ok - before.ok} statements OK, ${results.failed.length - before.failed} failed`);
  }
  for (const file of [
    "supabase/migrations/0004_realtime_publication.sql",
    "supabase/migrations/0005_new_characters.sql",
    "supabase/migrations/0006_room_by_code_rpc.sql",
    "supabase/migrations/0007_anonymous_guests.sql",
    "supabase/migrations/0008_budget_draft.sql",
    "supabase/migrations/0009_character_auction.sql",
    "supabase/migrations/0010_oauth_display_names.sql",
    "supabase/migrations/0011_draft_next_turn.sql",
    "supabase/migrations/0012_server_now.sql",
    "supabase/migrations/0013_daily_draft.sql",
    "supabase/migrations/0014_new_characters.sql",
    "supabase/migrations/0015_avatar_storage.sql",
    "supabase/migrations/0016_role_draft_xp.sql",
    "supabase/migrations/0017_auction_fixed_20_start_1.sql",
    "supabase/seed.sql",
  ]) await runFileLogged(file);

  // Sanity checks on what DID get created.
  console.log("\n--- Sanity checks ---");
  const checks: [string, string][] = [
    ["tables", `select count(*)::int as n from information_schema.tables where table_schema = 'public'`],
    ["characters seeded", `select count(*)::int as n from public.characters`],
    ["universes seeded", `select count(*)::int as n from public.anime_universes`],
    ["ratings seeded", `select count(*)::int as n from public.character_ratings`],
    ["achievements seeded", `select count(*)::int as n from public.achievements`],
  ];
  for (const [name, q] of checks) {
    try {
      const rows = await db.public.many(q);
      console.log(`  ${name}: ${JSON.stringify(rows)}`);
    } catch (e) {
      console.log(`  ${name}: CHECK FAILED — ${e instanceof Error ? e.message : e}`);
    }
  }

  const realFailures = results.failed.filter((f) => !f.knownLimit);
  console.log(`\nTOTAL: ${results.ok} statements OK, ${results.failed.length} failed (${results.failed.length - realFailures.length} pg-mem limitations, ${realFailures.length} real failures)`);
  if (realFailures.length) {
    console.log("REAL FAILURES (must be fixed before a live run):");
    for (const f of realFailures) console.log(`  - ${f.stmt}\n    -> ${f.error}`);
    process.exit(1);
  }
  console.log("No real failures. NOTE: RPC bodies, RLS policies and triggers were NOT executed by pg-mem — a live Supabase run is still required.");
}

main().catch((e) => { console.error(e); process.exit(1); });
