# Security audit of the marketing platform

23 December 2026. An independent, read-only review of the code and the database was made before release. It found 14 problems. All 14 are fixed, and 13 of them have a test that fails if the problem comes back.

This was a code review with tests on a local copy. It was **not** a penetration test, and nothing was attacked or checked on the live project.

## What was found and fixed

| # | Weight | Problem | Fix | Test |
|---|---|---|---|---|
| 1 | High | Tests, journeys, receipts and the API could send from a domain the workspace had not proven | The sender's domain is checked for every single email, at the moment it leaves. A suspended workspace sends nothing | Integration, browser |
| 2 | High | An invitation link created a confirmed account, so the person who sent it could take over someone else's address | Joining needs an email that Supabase sends to the invited address, or an existing sign-in for it | Browser |
| 3 | High | One customer's broken segment, campaign, feed or journey stopped the work for everyone | Each is handled on its own. The broken one is paused or goes back to draft, with the reason shown to its owner | Database, integration, unit |
| 4 | High | Many campaigns started together could exceed the plan | Queued messages count as used, and the plan is checked again when messages leave. Contacts over the plan's limit block a campaign | Database |
| 5 | High | Test emails were free and unlimited | 200 a day for each workspace, 25 of them to people outside the team. Bounced addresses are refused | Browser |
| 6 | Medium | Anyone could read the artist's private email, phone number and studio address in the database. Any signed-in account could also change or delete the profile | Two migrations close this. See "Before going live" | Database |
| 7 | Medium | Editors could undo an unsubscribe through the table API | Only the person can sign up again. Suppressions are read-only | Database, integration |
| 8 | Medium | A web address could be claimed, or blocked for its real owner, without proof | A DNS record is required, and only a proven name is exclusive | Database, unit |
| 9 | Medium | A form could flood a stranger with confirmation emails | Two an hour for each address, and limits for each visitor | Integration |
| 10 | Medium | A form address could contain a search pattern that slows the server down | The database only accepts letters, digits and hyphens | Database, unit |
| 11 | Low | A saved password was sent to a new server address | It has to be entered again when the address changes | Browser |
| 12 | Low | A new DKIM key could be ignored for a while | The whole key is part of the cache key | No separate test |
| 13 | Low | A customer could change the consent of one of the artist's collectors | Only the studio's own workspace is linked to the archive | Database |
| 14 | Low | Website statistics and viewing-room passcodes had no limit | 60 visits a minute, 30 passcodes an hour | Browser (visits only) |

"Browser" tests were run by hand-written scripts during development. The others are in the repository: `supabase/tests/`, `tests/integration/` and `tests/unit/`.

## What the review found in order

SQL injection, permissions of database functions, reading across customers, access checks of server actions, API keys and OAuth, signatures of incoming webhooks, billing events, requests to internal addresses, signed links, script injection, and secrets in the code.

Reading across customers is tested for all 46 tables: another customer's login gets no foreign row in any of them.

## Before going live

1. **Supabase → Authentication:** "Confirm email" must be **on**. If it is off, anyone can register with an address that is not theirs, the owner's included.
2. Create the owner's account **before** opening sign-ups.
3. Apply `20261223000300_private_artist_profile.sql`. Until then, the artist's private contact details can be read by anyone who knows how. The old portfolio site reads the same table, so stop using that first.
4. Use long random values for `MARKETING_SECRET` and `CRON_SECRET`.

## Known and open

| Item | Note |
|---|---|
| Next.js 16.4.2 | Seven known problems, rated moderate. Fixed in 16.5.3. Not upgraded here, because it affects the whole site and should be tested on its own |
| `semver` (used by `sharp`) | One known problem, rated moderate. `npm audit fix` solves it |
| Single sign-on | Not built |
| Two-step sign-in is each person's choice | An owner cannot require it from the whole team yet |
| WordPress plugin and libraries | Not part of the review |
| Studio pages outside marketing | Checked for access by marketing-only accounts, not line by line |
| Plan limits | If several workers run at the same moment, a workspace can go over its plan by up to one batch each |
| Viewing-room passcodes | Stored as plain text in the existing archive table, readable only by the owner |

## Two-step sign-in

Added after the review above and not part of it. A stolen password opens a session at Supabase, whatever the website asks for next. So the code is required in two places:

- **Website:** `signedIn()` in `src/lib/auth/two-step.ts` is the only way pages, actions and routes ask who is signed in. Someone whose code is missing counts as nobody. Magic links ask for the code too.
- **Database:** `is_studio_owner()`, `mk_role()` and `mk_can()` refuse such a session, so talking to the API directly does not help. A test counts the rows of every protected table that such a session can see, and allows no more than a visitor sees.

Supabase itself refuses to change the password or email, to add a second app, or to remove the app without the code. Turning it off or making a new recovery code asks for a code from the last ten minutes. A recovery code is 80 random bits, stored as a hash, limited to five attempts an hour, and works once.

API keys and connected apps are not affected: they have their own secrets.

## The phone app

Added after the review above and not part of it. The code of the app and of the new studio pages had a review of its own on 24 December 2026. Together with a second look at the corrections it found 20 faults, three of them about signing out (see below), and all are fixed.

- **Access:** every route under `/api/app` first checks for the owner, including two-step sign-in, and works with the owner's own session, so the database rules apply as well. Changes must come from a page of this website.
- **What is on the phone:** works, messages with email addresses and phone numbers, the to-do list and pictures, so that the app works without a signal. Anyone who can unlock the phone can open them; the app says so. Signing out, in the app or in the studio, deletes everything.
- **Signing out** first stops whatever is still being fetched, so that nothing is written back afterwards, also in a second window. Until everything is gone the app says that it is signing out. Without a signal the session is removed from the phone at once. The server cannot be told then, so somebody who had copied the session before could go on using it. A new password under **Your account** ends it everywhere.
- **Two people, one phone:** waiting changes carry the person who made them. If somebody else signs in, the server refuses them and the phone forgets them.
- **Notifications:** the server only calls the push services of Apple, Google, Mozilla and Microsoft, never another address a browser gives it. The text of a notification is encrypted for that one phone, but it can appear on a locked screen.
- **Painting diary:** the photos are in a private bucket. They have no public address; the app fetches them through a route that checks for the owner every time. Deleting a diary deletes its files.
- **Helper notes and answers** are personal. Only an owner of the studio can read or write them, which includes every owner if there is more than one. Like the works, they are kept on the phone until somebody signs out, and what the helper says can be read by whoever looks at the screen.
- **Calendar file:** the only route of the app that needs no sign-in. It turns the days and the time in its own address into a file, and reads nothing.
- **Pictures** must be real JPEG files of at most 4 MB. The app removes the place where a photo was taken, because it draws the picture anew.
- **A lost phone:** set a new password under **Your account**. All other devices are signed out and get nothing new. What is already on the phone stays there, so also erase the phone itself with Apple's or Google's own service.

## How secrets are kept

Keys of connected services are encrypted (AES-256-GCM) with a key made from `MARKETING_SECRET`, in columns that no browser session can read. API keys, invitation links, OAuth codes and recovery codes are stored only as hashes. Links in emails are signed for one purpose each. IP addresses are stored only as keyed hashes.
