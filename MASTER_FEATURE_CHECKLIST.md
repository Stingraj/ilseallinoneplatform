# Master feature checklist

The marketing platform inside the studio (`/studio/marketing`), measured against the major features of Mailchimp and the five open-source projects named in the brief. Last updated 2026-12-24.

## How to read the status

| Status | Meaning |
|---|---|
| **Production verified** | Seen working on the live site with real services |
| **Tested** | Run in a browser, through the API or by an automated test on a local copy of the full stack (real Postgres, sign-in service and REST layer) |
| **Implemented** | Written and type-checked, but not exercised end to end |
| **Awaiting configuration** | Complete and tested against a stand-in that records requests. The real service has never been called, because it needs an account |
| **Not built** | Missing, and said so here |

**Nothing is "Production verified" yet.** The database changes have not been applied to the live Supabase project, and no external service has been connected.

## A. Email marketing

| Feature | Status | Where |
|---|---|---|
| Drag-and-drop email editor with undo, autosave and phone preview | Tested | Campaign → Content |
| Rich text and own HTML (cleaned before it is stored or sent) | Tested | Text and HTML blocks |
| Template library, own templates, marketplace shared by the operator | Tested | Templates |
| Reusable blocks | Tested | Saved blocks in the editor |
| Blocks shown only to some contacts (dynamic content) | Tested (unit) | Block → who sees it |
| Personalisation with fallbacks | Tested | `{{first_name\|there}}` |
| Create, duplicate, archive, schedule, pause, cancel | Tested | Campaigns |
| Bulk sending with a queue, rate limit, retries and no double sends | Tested | `mk_claim_messages`, worker |
| Test sends; checks before sending | Tested | Campaign → Send |
| Send at the reader's local time, or at their usual opening hour | Tested (database) | Campaign → When |
| RSS to email | Tested | Campaign type RSS |
| Several languages in one campaign | Tested | Campaign → Languages |
| A/B and multivariate tests with an automatic winner | Tested | Campaign type A/B |
| Public campaign archive and web version | Tested | `/n/…`, `/e/v/…` |
| Single (transactional) emails | Tested | API `POST /emails` |

## B. Audience and CRM

| Feature | Status | Where |
|---|---|---|
| Contacts, profiles, notes, custom fields, tags, lists | Tested | Audience |
| Shared with the studio's Collectors: one person, consent in step both ways | Tested | Database triggers |
| Segments with nested rules and a live count | Tested | Segments |
| CSV import with column matching; exports | Tested | Audience → Import |
| Duplicate detection and merge | Tested | Audience → Duplicates |
| Activity and purchase history | Tested | Contact profile |
| Lead scoring, engagement, lifecycle stage | Tested (database) | `mk_refresh_scores` |
| Consent log with the wording people agreed to; double opt-in | Tested | Contact profile, forms |
| One-click unsubscribe, preference page, suppression list | Tested | `/e/u/…`, `/e/p/…` |
| Export and erase one person's data | Tested | Contact profile, API |

## C. Journeys (automation)

| Feature | Status |
|---|---|
| Drag-and-drop builder with branches, waits, random splits and numbers per step | Tested |
| Starts: subscribed, tag, list, segment, form, order or product, abandoned cart, opened or clicked, page view, birthday or date field, gone quiet, own event, started by hand | Tested |
| Steps: email, SMS, WhatsApp, notification, wait, wait for something, wait for a time of day, if/else, split, tag, list, field, score, webhook, note to yourself, unsubscribe, start another journey, end | Tested; SMS, WhatsApp and notifications need their service |
| Ready-made journeys: welcome, cart, birthday, win back, after a purchase, lead nurturing, onboarding | Checked by a unit test for completeness; welcome run end to end |
| Leave early when a rule matches; enter once, again later, or every time | Tested |

## D. Pages, forms and surveys

| Feature | Status |
|---|---|
| Landing page builder, publish and take offline, search and sharing settings | Tested |
| Two versions of a page with a visit split and numbers for each | Tested |
| Embedded forms, pop-ups, surveys (ratings, NPS, choices) | Tested, the pop-up on a separate website |
| Fields that appear depending on an answer; A/B test of forms | Tested |
| Thank-you page or redirect | Implemented |
| Customers' own domains | Tested on a production build. Each domain must also be added to the Vercel project |

## E. Reports

| Feature | Status |
|---|---|
| Opens, clicks, bounces, complaints, unsubscribes; security scanners left out | Tested |
| Link, device and country breakdowns | Tested (country needs Vercel's visitor-country header) |
| Orders and revenue credited to the message someone clicked last | Tested |
| Compare campaigns; audience growth; journey numbers | Tested |
| Dashboards you put together yourself; CSV downloads | Tested |

## F. Other channels

| Feature | Status |
|---|---|
| SMS campaigns and STOP replies (Twilio) | Awaiting configuration |
| WhatsApp template messages (Meta) | Awaiting configuration |
| Browser notifications | Awaiting configuration (no account needed, but not tried in a real browser) |
| Publish and schedule on Facebook, Instagram and LinkedIn; calendar | Awaiting configuration |
| Retargeting audiences for Facebook and Instagram, hashed addresses only | Awaiting configuration |
| Google Ads audiences | **Not built** |
| X, TikTok, Pinterest | **Not built** |

## G. Content and AI

| Feature | Status |
|---|---|
| Picture library: upload, alt text, search | Tested |
| Writing, subject lines, rewriting, translation, campaign plan → draft | Awaiting configuration (Claude, or any OpenAI-style service) |
| Brand voices used in every AI request; no contact data is sent to the AI | Tested against a stand-in |
| Image generation | Awaiting configuration |
| Recommendations from your own results | Tested. These are written rules, not machine learning |

## H. Shop

| Feature | Status |
|---|---|
| Artwork archive → products | Tested |
| WooCommerce products, customers and orders | Awaiting configuration |
| Shopify products, customers, orders and abandoned checkouts | Awaiting configuration |
| Product feed (CSV, RSS or Atom) | Tested |
| Abandoned-cart reminders that stop after a purchase | Tested |
| Product recommendations ("bought together", then popular) | Tested (database) |
| Lifetime value and purchase segments | Tested |
| Predictive segments | Tested, as scores from recent behaviour, not a trained model |

## I. Developers

| Feature | Status |
|---|---|
| REST API with scoped keys and a limit of 300 requests a minute | Tested |
| Signed webhooks with retries | Tested |
| OAuth 2 with PKCE | Tested |
| Public documentation at `/developers`, checked against the real routes by a test | Tested |
| JavaScript and Python libraries (`sdk/`) | Tested against the local API |
| WordPress plugin (`integrations/wordpress/`) | Implemented. Its logic is tested, but it has not been installed on a real WordPress site |
| n8n and Zapier | Awaiting configuration, through webhooks and the API. There is no listed Zapier app |
| Own SMTP server, Resend, Amazon SES, Postal | SMTP tested with a local mail server; the others awaiting configuration |

## J. Running it as a business

| Feature | Status |
|---|---|
| Separate workspaces with isolation in the database | Tested: another customer's login reads 0 foreign rows in all 46 tables |
| Several workspaces per person; roles owner, admin, editor, viewer; invitations | Tested |
| Public sign-up (`MARKETING_SIGNUPS=open`) | Tested on a production build. Off by default |
| Plans, limits, sending credits | Tested |
| Payments, credits, cancelling and customer portal (Stripe) | Awaiting configuration. Tested against a stand-in, including forged and repeated events |
| White label: name, colours, no "Made with" line, on plans that include it | Tested |
| Operator screen: workspaces, plans, credits, health, suspend | Tested |
| Abuse prevention: sending pauses by itself on high bounce or complaint rates | Tested (database) |
| Limits against misuse: test emails, invitations, confirmation emails, public forms | Tested |
| Security review by a second pair of eyes | Done: 14 findings, all fixed. See `SECURITY_AUDIT.md` |
| Audit log | Tested |
| Backups | A workspace can download its data (tested). Database backups are Supabase's and must be switched on there |
| Two-step sign-in with an authenticator app, recovery code included; also enforced by the database | Tested |
| Forgotten passwords by email, and setting a new one | Tested |
| Single sign-on | **Not built** |

## K. The artist's phone app

Installed from the website at `/app`. Tested as an emulated iPhone, the painting part also as an emulated Android phone. Not on a real phone yet.

| Feature | Status |
|---|---|
| Photograph a work, straighten the picture, add its details | Tested |
| Works: search, change, mark as sold and book the sale, share | Tested, except the phone's own share sheet |
| Show works to someone full screen, without prices | Tested |
| Messages from the website: read, answer, be reminded later | Tested |
| Works without a signal; changes are sent when it is back | Tested |
| Notifications: new messages, and the day's list in the morning | Awaiting configuration |
| To-do list, shared with the studio | Tested |
| A 3D helper that moves in real time: dolphin, baby or butterfly, each with its own name | Tested |
| The helper says what is waiting, answers ten how-to questions, and is glad about a sale or a finished task | Tested |
| Painting diary: one photo a day for 30 days, looking back at any day, playing all photos one after the other, handing a finished painting over to the works | Tested, in the app and in the studio |
| Painting time: chosen days and a time | Tested |
| Painting reminder as a notification | Awaiting configuration |
| Painting time in the phone's own calendar, with an alarm | The file and the link are tested. Not opened on a real phone |
| Personal notes that the helper says after a finished task, and questions that can be answered | Tested, in the app and in the studio |
| The helper in the studio on a computer | Tested |

## The studio: documents, sharing and overview

| Feature | Status |
|---|---|
| Certificate of authenticity as a PDF with a QR code, and a public page that checks it | Tested |
| Quotes that become an invoice in one step, receipts | Tested |
| Payment reminders by hand and by themselves | Awaiting configuration (email service) |
| Private file sharing: last day, passcode, withdraw, list of downloads | Tested |
| Link in bio at `/links` | Tested |
| Search over works, collectors, exhibitions, enquiries and invoices | Tested |
| Reports on sales, invoices, works, enquiries and exhibitions, as a table to download | Tested |
| Studio settings: time zone, dates, reminders, what is connected | Tested |
| Exhibitions: order of the works, catalogue, invitation as a draft, a warning before a newer edit is overwritten | Tested |

## Mailchimp features that are not here

Postcards by post, a phone app for campaigns (Ilse’s own app covers works, messages and to-do), appointment booking, a shared inbox, a website builder (the artist's own site exists instead), Google Ads, a listed Zapier app, and trained prediction models. Mailchimp also has years of sending reputation, which no software can replace: a new domain has to be warmed up slowly.

---

# Audit of the five projects

Read from their source code on 2026-12-23.

| Project | Version read | Built with | Licence | What that means here |
|---|---|---|---|---|
| [Mautic](https://github.com/mautic/mautic) | `b0e6438` (7.3.0) | PHP, Symfony, Doctrine, MySQL | GPL-3.0 | Hosting it is fine. Code copied into a product that is distributed would put that product under the GPL. **No code copied** |
| [listmonk](https://github.com/knadh/listmonk) | `1c53af7` | Go, Postgres | AGPL-3.0 | Anyone who uses a changed version over a network must be offered its source. **No code copied** |
| [Postal](https://github.com/postalserver/postal) | `4f931a5` | Ruby on Rails | MIT | Free to use and combine. **Integrated** as a delivery service through its HTTP API |
| [n8n](https://github.com/n8n-io/n8n) | `5f2846c6` | TypeScript | Sustainable Use License, plus an enterprise licence for some files | For internal business use. **It may not be offered to paying customers as part of a product** without an agreement. Connected from outside, through webhooks |
| [Keila](https://github.com/pentacent/keila) | `ceedf2a` | Elixir, Phoenix, Postgres | AGPL-3.0, with the logo and `extra/` excluded | Same as listmonk. **No code copied** |

This is an engineer's reading, not legal advice. Have a lawyer check it before you sell the product.

## Why this is one new application and not five joined together

The brief asked for one sign-in, one contact list and one automation engine, and to respect the licences. Four different languages, four user tables and four contact databases cannot become that without rewriting them, and three of the five licences would then apply to the result. So the features were built once, in the studio's own stack, with these projects as the reference for what a complete tool must do. Postal and n8n stay separate and are connected through their public interfaces.

## Parity matrix

● yes · ◐ partly · ○ no. The Mailchimp column follows the feature list in the brief. The project columns come from their source code.

| Capability | Mailchimp | Mautic | listmonk | Postal | n8n | Keila | This platform |
|---|---|---|---|---|---|---|---|
| Visual email editor | ● | ● | ● | ○ | ○ | ● | ● |
| Bulk sending with a queue | ● | ● | ● | ● | ○ | ● | ● |
| A/B testing | ● | ● | ○ | ○ | ○ | ○ | ● |
| Contacts, custom fields, segments | ● | ● | ● | ○ | ○ | ● | ● |
| Lead scoring and stages | ● | ● | ○ | ○ | ○ | ○ | ● |
| Visual journeys | ● | ● | ○ | ○ | ● | ○ | ● |
| Landing pages | ● | ● | ○ | ○ | ○ | ○ | ● |
| Sign-up forms | ● | ● | ● | ○ | ◐ | ● | ● |
| Pop-ups | ● | ● | ○ | ○ | ○ | ○ | ● |
| Open and click tracking | ● | ● | ● | ● | ○ | ● | ● |
| Bounce and complaint handling | ● | ● | ● | ● | ○ | ● | ● |
| SMS | ● | ● | ◐ | ○ | ◐ | ○ | ● awaiting an account |
| WhatsApp | ◐ | ○ | ◐ | ○ | ◐ | ○ | ● awaiting an account |
| Social publishing | ● | ○ | ○ | ○ | ◐ | ○ | ● awaiting an account |
| AI writing | ● | ○ | ○ | ○ | ◐ | ○ | ● awaiting an account |
| Shop data, carts and revenue | ● | ◐ | ○ | ○ | ◐ | ○ | ● awaiting an account |
| REST API and webhooks | ● | ● | ● | ● | ● | ● | ● |
| Teams and roles | ● | ● | ● | ● | ● | ◐ | ● |
| Paying customers with plans | ● | ○ | ○ | ○ | ○ | ◐ | ● awaiting an account |
| White label | ○ | ◐ | ◐ | ○ | ○ | ○ | ● |
| Own mail server | ○ | ○ | ○ | ● | ○ | ○ | ◐ through Postal or SMTP |
| Google Ads audiences | ● | ○ | ○ | ○ | ◐ | ○ | ○ |
| Phone app | ● | ○ | ○ | ○ | ○ | ○ | ◐ for the artist: works, messages and to-do, not campaigns |
| Postcards, booking | ● | ○ | ○ | ○ | ○ | ○ | ○ |

◐ for n8n means a workflow can call that service, but there is no feature for it. listmonk reaches SMS and WhatsApp only through an external messenger service.
