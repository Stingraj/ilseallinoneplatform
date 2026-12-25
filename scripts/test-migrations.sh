#!/usr/bin/env bash
# Applies the archive's original migrations, then the Studio migrations, runs the RLS checks, rolls everything back
# and re-applies it, on a throwaway local Postgres. Usage: scripts/test-migrations.sh <archive-repo-path> <psql args...>
set -euo pipefail
ARCHIVE="$1"; shift
PSQL=(psql -v ON_ERROR_STOP=1 -q "$@")
"${PSQL[@]}" -c 'drop database if exists studio_migration_test' -d postgres
"${PSQL[@]}" -c 'create database studio_migration_test' -d postgres
DB=(-d studio_migration_test)
"${PSQL[@]}" "${DB[@]}" -f supabase/tests/00_supabase_shim.sql
for file in "$ARCHIVE"/supabase/migrations/*.sql; do
  echo "archive: $(basename "$file")"
  "${PSQL[@]}" "${DB[@]}" -f "$file"
done
apply() {
  for file in supabase/migrations/*.sql; do echo "studio:  $(basename "$file")"; "${PSQL[@]}" "${DB[@]}" -f "$file"; done
}
apply
"${PSQL[@]}" "${DB[@]}" -f supabase/tests/10_rls_checks.sql
"${PSQL[@]}" "${DB[@]}" -f supabase/tests/20_marketing_checks.sql
"${PSQL[@]}" "${DB[@]}" -f supabase/tests/30_marketing_security_checks.sql
"${PSQL[@]}" "${DB[@]}" -f supabase/tests/40_two_step_checks.sql
"${PSQL[@]}" "${DB[@]}" -f supabase/tests/50_phone_app_checks.sql
"${PSQL[@]}" "${DB[@]}" -f supabase/tests/60_painting_checks.sql
"${PSQL[@]}" "${DB[@]}" -f supabase/tests/70_extras_checks.sql
echo "rollback"
"${PSQL[@]}" "${DB[@]}" -f supabase/rollback/20261226000000_studio_extras.down.sql
"${PSQL[@]}" "${DB[@]}" -f supabase/rollback/20261225000000_painting.down.sql
"${PSQL[@]}" "${DB[@]}" -f supabase/rollback/20261224000000_phone_app.down.sql
"${PSQL[@]}" "${DB[@]}" -f supabase/rollback/20261223000400_two_step_sign_in.down.sql
"${PSQL[@]}" "${DB[@]}" -f supabase/rollback/20261223000300_private_artist_profile.down.sql
"${PSQL[@]}" "${DB[@]}" -f supabase/rollback/20261223000000_marketing.down.sql
"${PSQL[@]}" "${DB[@]}" -Atc "select 'left behind: ' || relname from pg_class where relname like 'mk\_%' and relnamespace = 'public'::regnamespace union all select 'left behind: ' || proname from pg_proc where proname like 'mk\_%'" | { ! grep . ; }
"${PSQL[@]}" "${DB[@]}" -c 'delete from public.enquiries; delete from public.contacts; delete from public.studio_owners; delete from auth.users;'
"${PSQL[@]}" "${DB[@]}" -f supabase/rollback/20261025000100_studio_additive_schema.down.sql
"${PSQL[@]}" "${DB[@]}" -f supabase/rollback/20261025000000_studio_owner_security.down.sql
echo "re-apply after rollback"
"${PSQL[@]}" "${DB[@]}" -c 'delete from public.artworks;'
apply
"${PSQL[@]}" "${DB[@]}" -f supabase/tests/10_rls_checks.sql
"${PSQL[@]}" "${DB[@]}" -f supabase/tests/20_marketing_checks.sql
"${PSQL[@]}" "${DB[@]}" -f supabase/tests/30_marketing_security_checks.sql
"${PSQL[@]}" "${DB[@]}" -f supabase/tests/40_two_step_checks.sql
"${PSQL[@]}" "${DB[@]}" -f supabase/tests/50_phone_app_checks.sql
"${PSQL[@]}" "${DB[@]}" -f supabase/tests/60_painting_checks.sql
"${PSQL[@]}" "${DB[@]}" -f supabase/tests/70_extras_checks.sql
echo "ALL MIGRATION TESTS PASSED"
