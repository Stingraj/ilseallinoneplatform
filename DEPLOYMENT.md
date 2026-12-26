# Putting the marketing platform live

`DEPLOYMENT_CHECKLIST.md` covers the studio as a whole. This file covers what the marketing platform adds. Steps marked 🔒 change live data or cost money: do them only with the owner's approval.

**Merging into `integration/artist-studio` publishes the website at once.** Until steps 1 and 2 are done, the public website works as before and `/studio/marketing` explains what is missing.

## 1. Database 🔒

**The short way:** paste the whole of `supabase/setup/database-setup.sql` into an empty query in the SQL editor of the archive's Supabase project and press **Run**. If the project has several accounts, it lists them and changes nothing: put the owner's email address on the marked line and run it again. It worked only if the result says `SETUP COMPLETE`. It does steps 1 and 2 below except the last file, all or nothing, and keeps a copy of every existing table in the schema `studio_backup`. That copy holds the rows, not the stored pictures or the access rules. Then go on with step 3.

If an earlier version of this file already ran in the same project, it changes nothing and says so. Then only `supabase/migrations/20261226000000_studio_extras.sql` is needed.

**One by one**, in the Supabase project of the archive:

1. Make a backup: **Database → Backups**, or

   ```bash
   supabase db dump --file backup-before-marketing.sql
   ```

2. Apply these files in this order, for example in the SQL editor. Each one runs completely or not at all.
   1. `supabase/migrations/20261025000000_studio_owner_security.sql`, if it is not applied yet
   2. Name the owner, straight after it:

      ```sql
      insert into public.studio_owners (user_id) select id from auth.users where lower(email) = lower('<owner email>');
      ```

   3. `supabase/migrations/20261025000100_studio_additive_schema.sql`, if it is not applied yet
   4. `supabase/migrations/20261223000000_marketing_tables.sql`
   5. `supabase/migrations/20261223000100_marketing_functions.sql`
   6. `supabase/migrations/20261223000200_marketing_security.sql`
   7. `supabase/migrations/20261223000400_two_step_sign_in.sql`
   8. `supabase/migrations/20261224000000_phone_app.sql`
   9. `supabase/migrations/20261225000000_painting.sql`
   10. `supabase/migrations/20261226000000_studio_extras.sql`
   11. Later, as soon as the old portfolio site is no longer used: `supabase/migrations/20261223000300_private_artist_profile.sql`. It hides the artist's private contact details, which are public until then

3. Run **Advisors → Security** and look at anything new.

4. Under **Authentication**, check that:
   - **Confirm email** is on. This matters: without it, anyone can register with an address that is not theirs
   - the owner's account exists
   - authenticator apps (TOTP) are on under **Multi-Factor**. They are on by default. Two-step sign-in needs them
   - `https://<your address>/auth/callback` is one of the allowed redirect addresses. Links for a forgotten password need it too
   - new accounts are allowed, if you want to invite people who have no account yet
   - your own SMTP server is set, if you want to invite people. Supabase's built-in email only reaches members of your Supabase team

Better still, try it on a Supabase branch first. To undo: `supabase/rollback/20261226000000_studio_extras.down.sql`, then `supabase/rollback/20261225000000_painting.down.sql`, then `supabase/rollback/20261224000000_phone_app.down.sql`, then `supabase/rollback/20261223000400_two_step_sign_in.down.sql`, then `supabase/rollback/20261223000000_marketing.down.sql`.

## 2. Settings in Vercel

Project `ilse-murdock` → Settings → Environment Variables → Production. Then redeploy: settings only apply to new deployments.

| Name | Needed | Value |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Supabase → Settings → API keys. Mark it as sensitive |
| `STUDIO_OWNER_EMAILS` | Yes | Who may open the studio |
| `MARKETING_SECRET` | Yes | Random, 32 or more characters. **Keep a copy** |
| `CRON_SECRET` | Yes | Random, 16 or more characters |
| `NEXT_PUBLIC_SITE_URL` | Yes | The final address, without a slash at the end |
| Others | No | See `.env.example` |

Make a random value like this:

```bash
openssl rand -base64 48
```

If you lose or change `MARKETING_SECRET`, unsubscribe links in emails already sent stop working and every service has to be connected again.

### Payment reminders

They are off. The owner turns them on under **Studio settings**, after choosing the time zone. They need `CRON_SECRET`, an email service, and a confirmed sending domain. The same page shows which of these are missing.

### The phone app

Needs steps 1 and 2. There is nothing to submit to an app store: the app is the page `/app` of the website, and a phone installs it from there.

- **iPhone or iPad:** open `https://<your address>/app` in Safari, press Share, then **Add to Home Screen**. Open the app from the home screen and sign in there with your password. A link by email would open in Safari and not in the app. Someone without a password sets one under **Your account** in the studio.
- **Android:** open the same address in Chrome and press **Install the app**.
- **Notifications:** turn them on inside the app, under **More**. An iPhone allows them only after the app is on the home screen (iOS 16.4 or newer). Their keys are made from `MARKETING_SECRET`, so there is nothing else to set up.
- **Morning reminder:** sent once a day between 8:00 and 20:00 on the phone's own clock, by the same background job as the marketing platform.
- **Replies:** go out by themselves once an email service and a verified sending domain are connected under Marketing. Until then the app opens the phone's own mail app with the text filled in.
- **Helper:** a dolphin, a baby or a butterfly on Today, and in the studio on **Overview** and **Painting**. Press its name in the app to ask it something, choose another one, rename it or send it away. Nothing to set up. What it says comes from the studio's own data, fixed texts in `src/lib/app/helper.ts`, and your own notes; no AI service is involved.
- **Helper notes:** in the studio, under **Painting → Helper notes**. Write one on each line. After a finished task the helper says one of them, and does not repeat any before all were said. A note that ends with a question mark can be answered; the answer appears on the same page. Never put personal words in the code: it is public.
- **Painting diary:** one photo a day for 30 days, in the app or in the studio under **Painting**. The photos are in a private storage bucket that the database file creates.
- **Painting time:** days and a time, on the phone's own clock. The notification comes with the background job, which runs every 15 minutes and may start up to 15 minutes late. For the exact minute, press **Put it in my calendar**. A website cannot set the alarm clock of a phone. If the time changes later, change the calendar entry too.

Only the owner of the studio can use the app, not team members or customers of the marketing platform.

### Two-step sign-in

Everyone turns it on for themselves, under **Your account** at the bottom of the studio menu. The owner should do that first. Save the recovery code away from the phone.

If someone has lost both the phone and the recovery code: Supabase → **Authentication → Users**, open the person and remove their multi-factor factors. Be sure that it is really them who asks. They can then sign in with their password and set it up again.

## 3. The schedule

The worker sends what is due, moves journeys along and publishes posts. Pressing **Send** also starts it right away; the schedule is for everything that is due later.

- **Built in:** `vercel.json` calls it every 15 minutes, the most often that Vercel's free plan allows. Vercel may be up to 15 minutes late on that plan.
- **Every minute (recommended):** let the database call it. Enable the extensions `pg_cron` and `pg_net` in Supabase, then run this once, with your address and your `CRON_SECRET`:

  ```sql
  select vault.create_secret('<CRON_SECRET>', 'marketing_cron');
  select cron.schedule('marketing-worker', '* * * * *', $$
    select net.http_post(
      url := 'https://<your address>/api/marketing/worker',
      headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'marketing_cron')),
      body := '{}'::jsonb,
      timeout_milliseconds := 55000);
  $$);
  ```

  Both can run together; no message is sent twice. To stop it: `select cron.unschedule('marketing-worker');`

Check it under **Marketing → Platform → Health**: the worker line should say that it ran recently. **Run now** starts it by hand.

## 4. First sign-in

1. Open `/studio/marketing` as the owner. The studio workspace is made and collectors are copied in. Only people with recorded consent become subscribers.
2. **Settings:** sender name, postal address (the law in many countries requires one in every marketing email), time zone.
3. Add your sending domain, copy the DNS records to your domain provider and press **Check again**. No email leaves before this is done, not even a test. Only practice mode works without it.
4. **Integrations:** start with practice mode and send yourself a campaign. Then connect a real email service and send one to yourself.
5. Send the first real campaign to a small group.

## 5. Offering it to customers (optional) 🔒

1. In Stripe, make a product with a monthly price for each plan. Paste the price IDs (`price_…`) under **Marketing → Platform → Plans**.
2. Add `STRIPE_SECRET_KEY` to Vercel.
3. In Stripe, add a webhook to `https://<your address>/api/marketing/hooks/stripe/platform` with these events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`. Add its signing secret as `STRIPE_WEBHOOK_SECRET`.
4. Try it all in Stripe's test mode first.
5. Allow new accounts in Supabase Auth, and set `MARKETING_SIGNUPS=open`. The studio itself stays closed to them.
6. Vercel's free plan is for personal, non-commercial projects. Selling needs a paid plan.

Before you charge anyone you also need terms, a privacy policy, a data processing agreement, a company address, and a check that the name "Linnet" is free to use. It is a working title and has not been checked. Change it with `NEXT_PUBLIC_PLATFORM_NAME`.

**Customers' own domains** for landing pages: set `MARKETING_SITE_HOSTS` to every host of this website itself (for example `ilse-murdock.vercel.app,www.example.com`), redeploy, and add each customer's domain to the Vercel project. The customer proves it with a TXT record that the settings show. A host you forget to list would show landing pages instead of the website.

## 6. After going live

| Watch | Where |
|---|---|
| Worker and settings | Marketing → Platform → Health |
| Sent, bounced, unsubscribed | Marketing → Overview and Reports |
| Errors | Vercel → Logs, search for "Marketing worker" or "API" |
| Database size | Supabase. `mk_events` and `mk_messages` grow with every send |

A workspace whose bounces or complaints get too high stops sending by itself until someone has looked at it.

**Going back:** promote the previous deployment in Vercel. The database can stay as it is, because nothing older reads the new tables. For backups, switch on daily backups in Supabase and try restoring one.
