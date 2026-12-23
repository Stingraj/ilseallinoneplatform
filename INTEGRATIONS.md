# Integrations

Every service is connected in the studio under **Marketing → Integrations**, where each card lists its steps. Keys are encrypted before they are stored and are never shown again. No key belongs in this repository.

**No real service has been called yet.** "Stand-in" below means the full round trip was tested against a local server that records requests and gives the answers the service documents. It proves our side; it cannot prove that the service still behaves as documented. Press **Test** on the card after connecting.

| Service | What it does here | What you need | Results come back through | Tested with |
|---|---|---|---|---|
| Practice mode | Prepares and records emails without sending any | Nothing | | Real use |
| Any SMTP server | Sends email, with your own DKIM signature | Server, port, login | Refusals during sending only | A local mail server |
| Resend | Sends email | API key, webhook secret | Signed webhook | Stand-in; bounces and complaints, real and forged |
| Amazon SES | Sends email at low cost | Region, access key; out of the sandbox | Amazon SNS, signed | Stand-in; request signature compared with Amazon's own library. A real SNS notification has not been seen |
| Postal | Your own open-source mail server | Address, API credential, public key | Signed webhook | Stand-in; delivered and bounced, real and forged |
| n8n (email) | A workflow of yours sends the email | Webhook address, shared secret | | Stand-in |
| Twilio | SMS; honours STOP | Account SID, auth token, sender | Signed webhook | Stand-in, incl. a forged and a real STOP |
| WhatsApp Business | Approved template messages | Phone number ID, access token, app secret | Signed webhook | Stand-in |
| Browser notifications | Web push | Nothing, keys are made for you | | Not tried in a real browser |
| Facebook Page | Publishes posts | Page ID, Page access token | | Stand-in |
| Instagram | Publishes pictures | Account ID, access token | | Stand-in |
| LinkedIn | Publishes text, pictures and links | Author, access token | | Stand-in |
| Meta Ads | Keeps an audience in step with a segment; hashed addresses only | Ad account, access token | | Stand-in |
| WooCommerce | Products, customers, orders | Shop address, REST key and secret | Signed webhook | Stand-in |
| Shopify | Products, customers, orders, abandoned checkouts | Shop address, Admin API token, API secret | Signed webhook | Orders by signed webhook; the full product sync by unit test only |
| Claude, or another AI service | Writing, subject lines, rewriting, translation, campaign plans | API key and model | | Stand-in |
| Stripe | Customers' plans and credits | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Signed webhook | Stand-in, incl. forged, old and repeated events |
| n8n and Zapier | Start a workflow on any event; act through the API | Webhook address | | A signed webhook received locally |

## Before you connect

- **Email:** use a domain you own and add the SPF, DKIM and DMARC records that the studio shows for it under **Settings**. Without them many emails land in spam. Start with small campaigns to people who know you, and grow over a few weeks.
- **WhatsApp:** Meta must approve each message template first. Only people who agreed to WhatsApp or SMS are contacted.
- **Facebook, Instagram, LinkedIn:** the access tokens expire, often after 60 days. Posts then fail with a message on the Social screen, and a new token has to be pasted in.
- **Meta Ads:** needs people's permission in many countries. Ask before you sync customers.
- **AI:** the text you are working on, your brand voice and your instructions go to the service you choose. Contact data does not.

## n8n's licence

Using your own n8n for your own studio is fine. Its licence does not allow offering n8n itself, or its functions, to paying customers as part of this product. Each customer should connect their own.

## Not built

Google Ads, X, TikTok, Pinterest, a listed Zapier app, and public Shopify or WordPress store listings.
