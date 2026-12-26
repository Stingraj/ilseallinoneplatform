# Database changes

Supabase project: `qdqsmciqnntvzpyhqbps` (the archive's). **Nothing has been applied to it.** All changes are additive or policy-only, each has a down migration, and both were tested on a local Postgres replaying all 12 archive migrations first (`scripts/test-migrations.sh`, see TEST_RESULTS.md).

Apply order: staging branch → checks → backup production (`supabase db dump`) → production, in one session with the owner seed.

## 20261025000000_studio_owner_security.sql (S1–S5)

| Change | Before | After |
|---|---|---|
| `studio_owners` table + `is_studio_owner()` | — | Owner registry; policies call the function |
| `artworks` policies | anon could read every column of Available works; any signed-in user had full access | No anon access to the base table (public pages use views); owner-only access |
| `artist_profile` | RLS **disabled** | RLS on; public read (until cut-over); owner-only writes; anon write grants revoked |
| contacts, sales, invoices, reminders, documents, exhibitions(*write*), exhibition_artworks(*write*), artwork_images(*write*), site_settings, artist_profiles | any signed-in user | owner only |
| `private_rooms`, `private_room_artworks` | publicly readable (incl. passcodes) | owner only; visitors go through the server |
| `documents` bucket | public | private |
| storage writes (artwork-images, artist-profile, artworks, documents) | any signed-in user | owner only |

Seed the owner immediately after applying:

```sql
insert into public.studio_owners (user_id) select id from auth.users where lower(email) = lower('<owner email>');
```

Rollback: `supabase/rollback/20261025000000_studio_owner_security.down.sql` (restores the previous, insecure policies; roll back the additive migration first).

## 20261025000100_studio_additive_schema.sql

| Object | Purpose |
|---|---|
| `artworks.slug` (unique, trigger-filled), `artworks.is_public` | Website URLs and publishing. Backfill: `is_public = (status = 'Available')`, so nothing new becomes public |
| View `website_artworks` | Allow-listed public columns; never cost, insurance, notes, locations, consignment, provenance |
| Views `website_artwork_images`, `website_artist_profile`, `website_exhibitions`, `website_exhibition_artworks` | Public projections |
| `exhibitions.slug, is_published (default false), cover_image_url, external_url` | Publishing; existing exhibitions stay unpublished until chosen |
| `contacts.location, interests[], tags[], source, consent_marketing, consent_at, unsubscribed_at, last_contacted_at` | CRM and consent |
| `contact_interactions` | Collector history |
| `enquiries` | Website enquiries (IP stored only as a salted hash, for rate limiting) |
| `invoices.contact_id, currency, seller, buyer, tax_label, tax_rate, notes` + `invoice_items` | Invoices from real sales |
| `private_rooms.slug, token_hash, contact_id, revoked_at, intro` + `viewing_room_access_log` | Secure viewing-room links |
| `email_campaign_log` | Campaign history for the Overview |
| `analytics_events` | Anonymous counts (no personal data) |

All new tables: RLS on, owner-only, no anon privileges.

Rollback: `supabase/rollback/20261025000100_studio_additive_schema.down.sql` (drops only what it created; data in new tables is lost).

## 20261223000000 / 000100 / 000200: marketing platform

Three files, applied together and in order, after the two above. **Not applied to the live project.** They only add: 46 tables and 62 functions, all named `mk_…`, one trigger on `contacts` and the storage bucket `marketing-assets`.

| File | Contents |
|---|---|
| `…000000_marketing_tables.sql` | Tables, indexes, starting plans |
| `…000100_marketing_functions.sql` | Segments, queue, sending limits, tracking, journeys, commerce, scores, collector link |
| `…000200_marketing_security.sql` | Row-level security on every table, hidden columns for secrets, function permissions, storage rules |

What changes for existing data: nothing, until the studio workspace is created on the first visit to `/studio/marketing`. From then on, contacts with an email address are copied into marketing. **Only those with recorded consent become subscribers.** After that, consent and unsubscribing stay in step both ways.

One thing is taken away: three old rules on `artist_profile` that let every signed-in account change the artist's profile. The owner's own rule stays.

Rollback: `supabase/rollback/20261223000000_marketing.down.sql` removes everything above. Campaigns, reports and journeys are lost; `contacts` keeps its rows and its latest consent.

## 20261223000300: private artist profile

**Not applied.** Until now, anyone could read the artist's private email, phone number and studio address from `artist_profile` and `artist_profiles`. This file closes both tables to the public. The new website is not affected, because it reads the view `website_artist_profile`. The old portfolio site reads the table directly, so apply this once that site is no longer used.

Rollback: `supabase/rollback/20261223000300_private_artist_profile.down.sql`.

## 20261223000400: two-step sign-in

**Not applied.** Needs the three marketing files, not `…000300`. It replaces `is_studio_owner()`, `mk_role()` and `mk_can()`, the three functions behind every access rule, and the read rule of `mk_members`. For people who use two-step sign-in, they now answer "no" until the code was entered. For everyone else nothing changes. One new table, `recovery_codes`, holds one hashed recovery code per person and can only be reached by the server.

Cost: reading 20,000 contacts took 0.14 seconds instead of 0.09 on a local copy.

Rollback: `supabase/rollback/20261223000400_two_step_sign_in.down.sql`, before the marketing rollback.

## 20261224000000: phone app

**Not applied.** Needs `20261025000100` and the marketing files. It adds one table and one column, and changes nothing that exists:

- `app_devices`: the phones that get notifications. Only the server can read it, not even a signed-in owner.
- `contact_interactions.enquiry_id`: which message a reply belongs to. When a message is deleted, the note stays with the person.

Without this file the app still opens and works. Notifications stay off, replies cannot be noted, and the app names the missing file.

Rollback: `supabase/rollback/20261224000000_phone_app.down.sql`, first of all. Phones have to be registered again afterwards.

## 20261226000000: certificates, quotes, sharing, links, settings

**Not applied.** Needs all files above except `20261223000300`. It can run more than once. New tables: `studio_settings`, `artwork_certificates`, `invoice_reminders`, `file_shares`, `file_share_items`, `file_share_downloads`, `website_links`. Only the owner can read them. What the public pages need goes through the server, and through the view `website_links_public`.

What changes in existing tables:

- `invoices`: a kind (invoice or quote), the last day of a quote, the day of payment, and which invoice a quote became. Every existing row becomes an invoice.
- `exhibition_artworks.position` and `website_exhibition_artworks.position`: the order of the works.
- `exhibitions.invitation_campaign_id`: the invitation written for it.
- `save_exhibition()`: saves a show, its works and their order in one step, and refuses when somebody saved it in the meantime.
- **All public views become read-only for visitors and accounts:** `website_*` and `public_artworks`. Before, Supabase's default rights allowed writing through them.
- The storage bucket `documents` is created if it is missing, and stays private. Shared files go to `shares/<id>/`.

Without this file the studio still works. The new screens name the missing file.

Rollback: `supabase/rollback/20261226000000_studio_extras.down.sql`, first of all. Quotes, certificates, shares and links are deleted. The shared files themselves stay in the bucket and have to be removed by hand.

## Known items to check against the live database

- Live policy names may differ from the migration history; `drop policy if exists` covers renamed ones, but run `get_advisors` / list policies on staging before production.
- The archive's consolidated migration seeds three demo artworks with Unsplash images ("Morning Light", "Forest Edge", "Coastal Study"). If they exist in production they are public today; the new site shows them without images. Delete or mark them Private.
- `contacts` may contain duplicate emails; the new code de-duplicates on insert but does not merge existing duplicates.
- `private_rooms.passcode` remains plaintext (existing column), now readable only by the owner.
