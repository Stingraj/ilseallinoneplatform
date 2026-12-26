# Test report of the marketing platform

25 December 2026. Everything ran on a local copy with a real Postgres database, Supabase's own sign-in and API servers, a mail catcher, and stand-ins for outside services. **Nothing was tested against a live Supabase project or a real outside account.**

## Results

| Test | Result | Run it again |
|---|---|---|
| Unit tests | 138 passed | `npm test` |
| Integration tests | 33 passed | `npm run test:integration` (needs the local stack) |
| Database: apply, check rules, roll back, apply again | Passed | `scripts/test-migrations.sh` |
| Types | No errors | `npm run typecheck` |
| Lint | 0 errors, 86 warnings, most of them older | `npm run lint` |
| Production build | Passed, and its main pages were opened | `npm run build` |
| Browser and API scripts for marketing and two-step sign-in, 99 steps (23 December, repeated on 24 December) | Passed | Not in the repository |
| Browser scripts for the phone app, replies and passwords | Passed | Not in the repository |
| Browser scripts for certificates, quotes, receipts, file sharing, link in bio, search, reports, settings and exhibitions, 91 steps | Passed | Not in the repository |
| Private files against the real Supabase storage server, 13 steps | Passed | Not in the repository |
| Browser script for every form of the studio, each checked in the database, 31 steps | Passed after the four fixes below | Not in the repository |

## What was tried from beginning to end

- **Email:** build, preview, test, schedule, send, open, click, unsubscribe with one click, bounce, complaint, report. A/B test with a winner, RSS to email, several languages.
- **Audience:** import, export, duplicates and merging, custom fields, segments, consent, confirmation by email, erasing a person.
- **Journeys:** every kind of start and every kind of step, abandoned cart included.
- **Pages and forms:** landing page, pop-up on another website, embedded form, survey, own domain, A/B version.
- **Other channels:** text messages, WhatsApp, push, social posts. Against stand-ins.
- **Shops:** Shopify and WooCommerce orders arrive once, forged ones are refused. Product feeds as CSV and RSS.
- **Developers:** REST API, webhooks with signatures, OAuth, the examples of both libraries.
- **Business:** sign-up, invitations, roles, plans, limits, credits, payments against a stand-in, white label, suspending a workspace.
- **Two-step sign-in:** turning on, wrong and right codes, magic link, lost phone, new recovery code, turning off. With only the password: no page, no route and no database row.
- **Screens:** every studio, marketing and public page, 51 in all, opened with realistic data at desktop and phone size: no errors, nothing without a name for screen readers except hidden helper fields, no sideways scrolling.
- **Phone app:** as an emulated iPhone: opening without a signal, a new work with a straightened photo, a sale and a to-do made offline, closing the app, and everything arriving once when the signal is back; a refused change; a reply through the studio and through the mail app; the morning note; pressing a notification; signing out leaves nothing behind.
- **Helper in the phone app:** all three characters, choosing and renaming them, turning one with a finger, a sale, a finished task, sending it away and calling it back. Without a signal, on a phone without 3D, and with reduced motion.
- **Painting:** as an emulated Android phone (Pixel 7) and an emulated iPhone: a new diary, photos from the camera and the library, a photo without a signal that is sent later, removing one, looking back, playing them all, finishing, deleting; painting time and both kinds of calendar; a note with a question and its answer. The same in the studio on a computer, and before the new database file has been run.
- **Painting reminder:** at the right time on the phone's own clock, once a day, not hours later, not on other days. Against a stand-in for the push service.
- **Faults found by reviewing the phone app and the new studio pages:** 14 in a first review, 6 in a second one that looked at the corrections, and 2 while testing. Among them: a photo that could get lost when coming back from the camera, a reply that was reported as sent although an older wording had gone out, data that could stay on the phone after signing out, an app that refused every change after the phone had closed its database, and a link to a page that does not exist. All are fixed. They were tried in a browser, most of them first on the old version to see them happen: coming back from the camera, a browser that keeps nothing, a full phone, signing out during an update and without a signal, a price changed on the computer meanwhile, saving while a photo is straightened, a diary that cannot be deleted, the app left open overnight, and a push service that is down.
- **Sales, invoices and the status of a work:** a reservation that gets an invoice, is cancelled, is paid after all, or is removed; two buyers for one work. A sold work never goes back on sale because of another buyer's entry.
- **Passwords:** a forgotten password by email, a new one, the old devices signed out.

## The full check on 24 December

The local database had the shape of the live one, and was set up with the single file `supabase/setup/database-setup.sql`. Everything above ran on it once more. It showed four faults, all fixed:

1. **Forms of the studio lost what was typed after any error.** A wrong date emptied the whole exhibition form. The collector, its history, the viewing room and the invoice did the same.
2. **A viewing room with a passcode could not be opened** where `VIEWING_ROOM_SECRET` was not set. The key is now derived from `MARKETING_SECRET`.
3. **Messages covered the save button** of the artist profile. They now appear at the top.
4. **An enquiry was lost** when the work had been deleted while the visitor still had its page open.

New in this check: artwork from adding to deleting, publishing, sale, invoice with tax as a PDF, collector, enquiry and reply, exhibition, viewing room with a passcode, renewed and revoked links, artist profile with photo, catalogue, image tool, and the to-do list.

## Two more found on 25 December

Photographing every screen with sample data showed two smaller faults, both fixed:

- **Dates could change while a page opened.** Six marketing screens and the sales list in the archive wrote dates in the time zone of the reader's computer instead of the workspace's. The time zone is now a required argument, so the type check finds a missing one.
- **Marketing addresses lost letters such as ø.** "Ilse Sørensen Murdock" became `ilse-s-rensen-murdock`. The website already had a helper that writes `ilse-sorensen-murdock`; marketing now uses the same one (`src/lib/slug.ts`).

## The features from pull request 1, 25 December

Certificates, quotes and receipts, payment reminders, file sharing, link in bio, search, reports, settings, and the additions to exhibitions were moved over from the older build and fitted to the present studio. Each was used in a browser on a copy with the shape of the live database, and the result was compared with the database:

- **Certificates:** made from the page of a work, the PDF read back, its QR code scanned, checked by a visitor, withdrawn. The public page never shows the buyer or the reason.
- **Quotes and payments:** a quote leaves the sale alone; accepted, it becomes one invoice with the same lines; paid, it has a receipt. Reminders go out once for each stage, also when several runs meet, only in the studio's office hours, and never the day after another one. The emails went to a local catcher.
- **File sharing:** upload, passcode, download, wrong link, withdrawn, renewed, expired, deleted together with its files. The access rules were also tried on Supabase's own storage server: a visitor and another account can neither upload, list, download nor delete.
- **Exhibitions:** the order of the works is kept on the website and in the catalogue; a newer edit from another window is not overwritten; the invitation is a draft without private works, and nothing is sent.
- **Before the database update:** every one of these screens opens and names the missing file, and invoices and exhibitions still work as before.

Found on the way and fixed: **new exhibitions never got a web address**, so "View on the website" did not appear for them.

A review of the new code by a second reader found nine faults, all fixed. The serious one was older than these features: **the public views of the database could be written to**. Supabase lets visitors write to new views, and a view on a single table hands the change on to the table, past its access rules. A visitor could have changed or deleted works. Migration `20261226000000` closes this for every public view, also for `public_artworks` of the old site, and the database checks now fail when any view can be written to. The others: the sales report counted enquiries and left out discounts; other reminder days could skip a reminder or repeat one; a quote could stay accepted without an invoice; two windows could undo an acceptance; an email that was on its way was reported as failed; an invoice paid a moment ago could still be reminded of; the last day of a shared link was a day off west of Greenwich; more than 30 pictures were left out without a word.

## What was not tested

| Not tested | Why |
|---|---|
| The live site with a database | The website is published, but the database changes are not applied yet |
| The phone app on a real iPhone or Android phone | Only emulated phones in Chromium were used, never Safari itself. Installing, the calendar, the camera, notifications through Apple and Google, and how smoothly the 3D helper moves need a real phone |
| Two-step sign-in with a real phone | The codes were calculated by the test, the way an authenticator app does |
| Resend, Amazon SES, Postal, Twilio, WhatsApp, Meta, LinkedIn, Shopify, WooCommerce, Stripe, AI providers | No accounts. The code follows their documentation, and the answers were played by a stand-in |
| Whether emails reach the inbox | Needs a real domain with a sending history |
| Large volumes | The largest list in a test had a few hundred contacts |
| The WordPress plugin inside WordPress | Its logic ran against stand-ins |
| Other browsers | Only Chromium was used |

## Running the integration tests

They need Docker, Node 22, a local Postgres server, and a copy of the archive repository, whose migrations come first.

```bash
scripts/local-stack/start.sh ../elsa-artist-portfolio > .env.local-stack
```

```bash
node scripts/local-stack/gateway.mjs
```

Start the app with those variables (`npm run dev`), then run `npm run test:integration` with the same variables. The tests refuse to start if the address is not a local one.
