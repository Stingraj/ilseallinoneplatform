# Architecture

One Next.js 16 (App Router, React 19) application, one Vercel project, the archive's existing Supabase project, and n8n for email.

```
Browser ──► src/proxy.ts ── refreshes the Supabase session; /studio only for STUDIO_OWNER_EMAILS; /dashboard/* → /studio/*
   │
   ├─ Public site  src/app/(site)/*          ISR (5 min) + on-demand revalidation after every studio change
   │     └─ lib/website/public-artwork-service.ts ── anon key, public views only (website_artworks, …)
   │     └─ forms → server actions → lib/website/enquiries.ts ── service role, validated, rate-limited
   │
   ├─ Viewing room /viewing/[token]          token hashed → service-role lookup → expiry/revoke/passcode checks
   │
   ├─ Studio       src/app/studio/*          owner session client; every action re-checks the owner (getOwnerClient)
   │     ├─ archive / sales / profile        moved from elsa-artist-portfolio, behaviour unchanged
   │     ├─ email                            Email Studio React app → POST /api/studio/email/send → n8n
   │     └─ collectors, enquiries, invoices, exhibitions, viewing-rooms, website, tools, overview (new)
   │
   └─ API          /api/generate-catalog (archive), /api/upload (archive), /api/studio/*, /api/events
                          │
          Supabase Auth · Postgres (RLS, owner = public.studio_owners) · Storage (artwork-images, artist-profile)
          n8n: existing campaign workflow (unchanged) + new automation workflows (one webhook each)
```

## Why this shape

- The archive (Next 14 / React 18) and Email Studio (Vite / React 18) move into one Next 16 app. Archive files were copied with only route paths and the owner check changed; the Email Studio components are unchanged apart from the send URL. Tailwind 3 and the archive's shadcn/ui tokens are kept, so the moved screens render as before.
- ARVISTA was not copied: its repository has no licence. It informed the gallery feel only.
- The old deployments (`elsapfs-main`, `elsa-1780082186337`, Email Studio) keep running until sign-off and are the rollback.

## Service boundaries (blueprint names → code)

| Blueprint | Code |
|---|---|
| artworkRepository | `src/app/actions/db.ts` (preserved archive actions) |
| publicArtworkService | `src/lib/website/public-artwork-service.ts` + `mappers.ts` |
| collectorService | `src/app/studio/collectors/actions.ts`, `src/lib/website/enquiries.ts` |
| exhibitionService | `src/app/studio/exhibitions/actions.ts`, `src/lib/viewing-rooms/*` |
| campaignGateway | `src/lib/email/dispatch.ts`, `src/lib/email/automations.ts`, `/api/studio/email/send` |
| pdfService | `src/lib/pdf-templates.tsx` (archive), `src/lib/invoices/*`, `src/lib/tools/*` (browser-side) |
| analyticsService | `/api/events`, `analytics_events`, Overview queries |

## Security model

- **Auth**: Supabase Auth (existing users). Magic links cannot create accounts (`shouldCreateUser: false`). App layer: `STUDIO_OWNER_EMAILS`. Database layer: `public.studio_owners` + `public.is_studio_owner()` in every RLS policy.
- **Public data**: only through views with explicit column allow-lists (`website_*`). The anon role has no access to the artworks base table or to any new private table.
- **Server-only secrets**: `SUPABASE_SERVICE_ROLE_KEY`, n8n URLs and secret; modules that use them import `server-only`.
- **n8n**: called only from the server; `EMAIL_DISPATCH_MODE` defaults to `disabled`; `test` mode routes everything to a test webhook.
- **Headers**: strict CSP (self + Supabase), `X-Frame-Options: DENY`, `noindex` on `/studio` and `/viewing`.

## Marketing platform

Everything under `/studio/marketing` is one module of the same application. It has no servers of its own.

```
 Studio screens                 Public pages                       Other systems
 /studio/marketing/*            /f forms  /p pages  /n archive     /api/v1   /oauth   /api/marketing/hooks/*
      │ the person's own            /e links in emails                   │ keys, tokens, signatures
      │ session: Postgres           │ signed links                       │
      │ decides what they see       │                                    │
      ▼                             ▼                                    ▼
 app/actions/marketing*.ts ──►  lib/marketing (one contact list, one campaign system, one journey engine)
                                      │
             ┌────────────────────────┼──────────────────────────────────┐
             ▼                        ▼                                  ▼
   Postgres: mk_* tables      engine/worker.ts                    providers/*: one adapter per service
   and functions              campaigns → events → journeys →     Resend, SES, Postal, SMTP, n8n, Twilio, Meta,
   queue, segments, limits,   messages → webhooks → social        LinkedIn, Shopify, WooCommerce, Stripe, AI
   counting, isolation        run by a schedule and after actions
```

| Question | Decision |
|---|---|
| Where is the queue? | In Postgres. `mk_claim_messages`, `mk_claim_runs` and `mk_claim_events` hand out work with `for update skip locked` and a five-minute lease, so several workers can run at once and a crashed one loses nothing |
| What keeps an email from going out twice? | One row per contact and campaign (unique index), claimed before it is sent. Resend also gets an idempotency key. After a timeout, where the answer is unknown, a message may be tried again |
| How are customers kept apart? | Every `mk_` table has `workspace_id` and row-level security. Studio screens use the person's own session, so the database refuses what the code might forget. Only the worker and public endpoints use the service role |
| How do segments work? | Rules are JSON. `mk_rule_sql` turns them into SQL in the database, with every value quoted; the same function serves counts, campaigns, journeys and exports |
| How does the studio's Collectors list fit in? | Database triggers keep `contacts` and the studio's marketing contacts in step, consent included. There is one unsubscribe, not two |
| How are provider keys kept? | Encrypted (AES-256-GCM) with a key derived from `MARKETING_SECRET`; the column cannot be read from a browser session |
| Why no code from Mautic, listmonk or Keila? | Licences, and four different languages. See the audit in `MASTER_FEATURE_CHECKLIST.md` |

Where to look: `lib/marketing/engine` (sending, journeys), `lib/marketing/render.ts` (blocks → email or page), `lib/marketing/api-docs.ts` (the API in one list), `components/marketing/editor` (drag and drop), `supabase/migrations/20261223*` (tables, functions, security).

**Limits to know about.** One worker call runs for up to 45 seconds and a workspace sends 600 messages a minute unless you change it. That is comfortable for tens of thousands of emails a day. Beyond that, move `tick()` to a queue such as Vercel Queues; the claiming functions already allow it.

## Route map

Public: `/`, `/gallery-walk` (3D museum; see docs/GALLERY_WALK.md), `/artworks`, `/artworks/[slug]`, `/collections`, `/collections/[slug]`, `/about`, `/exhibitions`, `/exhibitions/[slug]`, `/contact`, `/viewing/[token]` (noindex), `/sitemap.xml`, `/robots.txt`.

Marketing, public: `/f/[slug]` forms, `/p/[workspace]/[slug]` landing pages, `/n/[workspace]` campaign archive, `/e/[kind]/[token]` tracking, unsubscribe, preferences and web version, `/join/[token]`, `/signup`, `/oauth/authorize`, `/oauth/token`, `/developers`, `/api/v1/*`, `/api/marketing/{worker,track,hooks}`.

Studio: `/studio` (Overview), `/studio/website`, `/studio/website/profile`, `/studio/archive`, `/studio/archive/new`, `/studio/archive/[id]`, `/studio/archive/catalog`, `/studio/email`, `/studio/collectors`, `/studio/collectors/[id]`, `/studio/enquiries`, `/studio/sales`, `/studio/invoices`, `/studio/exhibitions`, `/studio/exhibitions/[id|new]`, `/studio/viewing-rooms`, `/studio/tools`. Old `/dashboard/*` URLs redirect (308).
