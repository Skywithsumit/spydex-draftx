#!/usr/bin/env bash
# SPYDEX DRAFTX Phase 10 — full migration + RPC + RLS validation on a LOCAL
# PostgreSQL 16 (throwaway database). This is the closest available stand-in
# for a live Supabase run: real Postgres executes the actual DDL, RPC bodies,
# triggers and RLS policies. It is NOT a Supabase project: Supabase's auth
# schema is stubbed (auth.users + auth.uid() reading the
# app.current_user_id setting), and Realtime/Auth HTTP behaviour is not
# tested here — those still need a real Supabase project + two browsers.
#
# Requirements: PostgreSQL 16 installed locally (apt install postgresql),
# run as a user able to `su postgres` (this VM runs as root).
# Usage: bash scripts/validate-local-postgres.sh
# Output: docs/migration-validation-local-pg16.txt
set -u
cd "$(dirname "$0")/.."
OUT="docs/migration-validation-local-pg16.txt"
STAGE="/tmp/sdx-mig"
DB="sdx_phase10"
mkdir -p "$STAGE" docs
cp supabase/migrations/*.sql supabase/seed.sql scripts/validate-rpc-tests.sql scripts/validate-rls-tests.sql "$STAGE/"
chmod 755 "$STAGE"; chmod 644 "$STAGE"/*.sql
{
echo "SPYDEX DRAFTX — Phase 10 local PostgreSQL validation"
echo "Date: $(date -u +%FT%TZ) | psql: $(su postgres -c 'psql --version' | head -1)"
echo
su postgres -c "dropdb --if-exists $DB; createdb $DB"
su postgres -c "psql -d $DB -v ON_ERROR_STOP=1 -q" <<'SQL'
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END $$;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.current_user_id', true), '')::uuid $$;
SQL
echo "== auth stub + anon/authenticated roles: OK =="
echo
for f in 0001_initial_schema.sql 0002_security_hardening.sql 0003_phase10.sql seed.sql; do
  echo "== $f (first run) =="
  su postgres -c "psql -d $DB -v ON_ERROR_STOP=1 -q -f $STAGE/$f" 2>&1 | grep -v "does not exist, skipping" | tail -n 3
  echo "$f first-run exit: ${PIPESTATUS[0]}"
  echo "== $f (re-run, idempotency) =="
  su postgres -c "psql -d $DB -v ON_ERROR_STOP=1 -q -f $STAGE/$f" 2>&1 | grep -v "does not exist, skipping" | grep -v "already exists, skipping" | tail -n 3
  echo "$f re-run exit: ${PIPESTATUS[0]}"
  echo
done
echo "== Schema checks =="
su postgres -c "psql -d $DB -t -A -c \"select 'tables=' || count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'; select 'rls_tables=' || count(*) from pg_tables where schemaname='public' and rowsecurity; select 'policies=' || count(*) from pg_policies where schemaname='public'; select 'functions=' || count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and proname in ('make_draft_pick','cast_vote','complete_battle','create_battle','close_voting','record_battle_rounds','handle_new_user','prevent_is_admin_escalation'); select 'characters=' || count(*) from public.characters; select 'universes=' || count(*) from public.anime_universes; select 'goku_ui_overall=' || overall from public.character_ratings where character_id='goku-ui';\""
echo
echo "== RPC functional tests (26 checks, T1-T26) =="
su postgres -c "psql -d $DB -q -f $STAGE/validate-rpc-tests.sql" 2>&1
echo
echo "== RLS tests (R1-R7, R2b-R4b) =="
su postgres -c "psql -d $DB -q -f $STAGE/validate-rls-tests.sql" 2>&1
echo
echo "== done =="
} | tee "$OUT"
