# Test report of the marketing platform

23 December 2026. Everything ran on a local copy with a real Postgres database, Supabase's own sign-in and API servers, a mail catcher, and stand-ins for outside services. **Nothing was tested against a live Supabase project or a real outside account.**

## Results

| Test | Result | Run it again |
|---|---|---|
| Unit tests | 96 passed | `npm test` |
| Integration tests | 18 passed | `npm run test:integration` (needs the local stack) |
| Database: apply, check rules, roll back, apply again | Passed | `scripts/test-migrations.sh` |
| Types | No errors | `npm run typecheck` |
| Lint | 0 errors, 89 warnings, most of them older | `npm run lint` |
| Production build | Passed, and its main pages were opened | `npm run build` |
| Browser and API scripts, 99 steps | Passed | Not in the repository |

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
- **Screens:** 22 screens at phone width, without sideways scrolling.

## What was not tested

| Not tested | Why |
|---|---|
| The live site with a database | The website is published, but the database changes are not applied yet |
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
