#!/usr/bin/env bash
# Starts a local, Supabase-compatible stack for the marketing end-to-end test. Needs Docker, Node and a reachable
# Postgres superuser. Usage: scripts/local-stack/start.sh <archive-repo-path> [postgres-url-without-db]
# Prints the environment to run the app with. Never point it at a real Supabase project: it drops its database first.
set -euo pipefail
ARCHIVE="$1"; PG="${2:-postgres://postgres@127.0.0.1:54329}"; DB=marketing_e2e; HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$HERE/../.."
SECRET=local-only-jwt-secret-with-at-least-32-characters
q() { psql -v ON_ERROR_STOP=1 -q "$PG/$1" "${@:2}"; }
docker rm -f mk-rest mk-auth >/dev/null 2>&1 || true
q postgres -c "drop database if exists $DB with (force)" -c "create database $DB"
q "$DB" -c "do \$\$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname='authenticator') then create role authenticator login noinherit; end if;
  if not exists (select 1 from pg_roles where rolname='supabase_auth_admin') then create role supabase_auth_admin login superuser; end if;
end \$\$; grant anon, authenticated, service_role to authenticator; create schema auth authorization supabase_auth_admin; alter role supabase_auth_admin set search_path = auth;"
HOSTPORT="${PG##*@}"
docker run -d --name mk-auth --network host -e GOTRUE_API_HOST=127.0.0.1 -e PORT=9999 -e GOTRUE_API_PORT=9999 -e API_EXTERNAL_URL=http://127.0.0.1:54321/auth/v1 \
  -e GOTRUE_DB_DRIVER=postgres -e "GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin@$HOSTPORT/$DB?sslmode=disable" -e GOTRUE_SITE_URL=http://localhost:3000 -e GOTRUE_JWT_SECRET=$SECRET \
  -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_ADMIN_ROLES=service_role -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_JWT_EXP=36000 -e GOTRUE_MAILER_AUTOCONFIRM=false -e GOTRUE_MAILER_URLPATHS_CONFIRMATION=/auth/v1/verify -e GOTRUE_MAILER_URLPATHS_INVITE=/auth/v1/verify -e GOTRUE_MAILER_URLPATHS_RECOVERY=/auth/v1/verify -e GOTRUE_MAILER_URLPATHS_EMAIL_CHANGE=/auth/v1/verify -e GOTRUE_SMTP_HOST=127.0.0.1 -e GOTRUE_SMTP_PORT=2525 -e GOTRUE_SMTP_ADMIN_EMAIL=auth@example.com -e GOTRUE_SMTP_MAX_FREQUENCY=1s -e GOTRUE_RATE_LIMIT_EMAIL_SENT=1000 -e 'GOTRUE_URI_ALLOW_LIST=http://localhost:3000/**' -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_DISABLE_SIGNUP=false \
  supabase/gotrue:v2.180.0 >/dev/null
for _ in $(seq 60); do curl -sf http://127.0.0.1:9999/health >/dev/null && break; sleep 0.5; done
q "$DB" -f "$HERE/shim.sql" 2>/dev/null
for file in "$ARCHIVE"/supabase/migrations/*.sql "$ROOT"/supabase/migrations/*.sql; do q "$DB" -f "$file" 2>&1 | grep -v NOTICE || true; done
docker run -d --name mk-rest --network host -e PGRST_SERVER_HOST=127.0.0.1 -e PGRST_SERVER_PORT=3999 -e "PGRST_DB_URI=postgres://authenticator@$HOSTPORT/$DB" -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET=$SECRET -e PGRST_DB_MAX_ROWS=1000 postgrest/postgrest:latest >/dev/null
SECRET=$SECRET node -e '
const { createHmac } = require("node:crypto"); const b = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
const sign = (role) => { const h = b({ alg: "HS256", typ: "JWT" }) + "." + b({ role, iss: "local", exp: 4102444800 }); return h + "." + createHmac("sha256", process.env.SECRET).update(h).digest("base64url"); };
console.log(`NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=${sign("anon")}
SUPABASE_SERVICE_ROLE_KEY=${sign("service_role")}
STUDIO_OWNER_EMAILS=owner@example.com
NEXT_PUBLIC_SITE_URL=http://localhost:3000
MARKETING_SECRET=local-only-marketing-secret-0123456789abcdef
CRON_SECRET=local-cron
MARKETING_ALLOW_LOCAL=1
MARKETING_API_SINK=http://127.0.0.1:54321/sink`)'
