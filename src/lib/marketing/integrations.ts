/** The integration catalogue: one entry per service, used by the marketplace screen, the connect form and the docs. */
export interface IntegrationField { key: string; label: string; secret?: boolean; optional?: boolean; type?: 'text' | 'url' | 'number' | 'select' | 'textarea'; options?: { value: string; label: string }[]; placeholder?: string; help?: string }
export interface Integration {
  /** Stored in mk_connections.provider. Every email service shares the slot "email", so there is always one active sender. */
  slot: string;
  id: string;
  name: string;
  category: 'Email delivery' | 'Messaging' | 'Social' | 'Advertising' | 'Shops' | 'AI' | 'Automation';
  summary: string;
  steps: string[];
  fields: IntegrationField[];
  /** Path under /api/marketing/hooks/<id>/<workspace> that the service should call, and what for. */
  hook?: string;
  canTest: boolean;
}

export const INTEGRATIONS: Integration[] = [
  {
    slot: 'email', id: 'test', name: 'Practice mode', category: 'Email delivery', canTest: false,
    summary: 'Nothing leaves the studio. Emails are prepared and recorded exactly as if they were sent, so you can try everything safely.',
    steps: ['Switch it on to try campaigns and journeys.', 'Connect a real service when you are ready to send.'], fields: [],
  },
  {
    slot: 'email', id: 'resend', name: 'Resend', category: 'Email delivery', canTest: true,
    summary: 'The quickest way to start sending. Add your domain there, then paste an API key.',
    steps: ['Create an account at resend.com and add your sending domain.', 'Create an API key with sending access and paste it here.', 'In Resend, add a webhook to the address below for delivered, bounced and complained events, and paste its signing secret.'],
    fields: [{ key: 'api_key', label: 'API key', secret: true, placeholder: 're_…' }, { key: 'webhook_secret', label: 'Webhook signing secret', secret: true, optional: true, placeholder: 'whsec_…', help: 'Needed for bounces and complaints to come back.' }],
    hook: 'Delivered, bounced and complained emails',
  },
  {
    slot: 'email', id: 'ses', name: 'Amazon SES', category: 'Email delivery', canTest: true,
    summary: 'Low cost at volume. Bounces come back through Amazon SNS.',
    steps: ['Verify your domain in SES and leave the sandbox.', 'Create an IAM user that may only use ses:SendRawEmail and ses:SendEmail.', 'Create a configuration set that publishes to an SNS topic, and subscribe the address below to it.'],
    fields: [{ key: 'region', label: 'Region', placeholder: 'eu-west-1' }, { key: 'access_key_id', label: 'Access key ID' }, { key: 'secret_access_key', label: 'Secret access key', secret: true }, { key: 'configuration_set', label: 'Configuration set', optional: true }, { key: 'topic_arn', label: 'SNS topic ARN', optional: true, help: 'Notifications from any other topic are refused.' }],
    hook: 'SNS notifications',
  },
  {
    slot: 'email', id: 'postal', name: 'Postal', category: 'Email delivery', canTest: true,
    summary: 'Your own open-source mail server.',
    steps: ['In Postal, create an API credential for your server.', 'Add a webhook to the address below, and paste the public key of your Postal installation so its messages can be checked.'],
    fields: [{ key: 'url', label: 'Postal address', type: 'url', placeholder: 'https://postal.example.com' }, { key: 'api_key', label: 'API credential', secret: true }, { key: 'public_key', label: 'Webhook public key (PEM)', type: 'textarea', optional: true }],
    hook: 'Sent, bounced and failed emails',
  },
  {
    slot: 'email', id: 'smtp', name: 'Any SMTP server', category: 'Email delivery', canTest: true,
    summary: 'Works with nearly every mail provider. Messages are signed with the DKIM key of your sending domain.',
    steps: ['Ask your provider for the server name, port, username and password.'],
    fields: [{ key: 'host', label: 'Server', placeholder: 'smtp.example.com' }, { key: 'port', label: 'Port', type: 'number', placeholder: '587' }, { key: 'security', label: 'Security', type: 'select', options: [{ value: 'starttls', label: 'STARTTLS (587)' }, { value: 'tls', label: 'TLS (465)' }, { value: 'none', label: 'None (local tests only)' }] }, { key: 'username', label: 'Username', optional: true }, { key: 'password', label: 'Password', secret: true, optional: true }],
  },
  {
    slot: 'email', id: 'n8n_email', name: 'n8n workflow (email)', category: 'Email delivery', canTest: true,
    summary: 'Hands every finished email to a workflow in your own n8n, which sends it.',
    steps: ['Create a workflow that starts with a Webhook node and sends the fields to, subject, html, text and headers.', 'Let the workflow answer with status 200 only when the email was accepted.'],
    fields: [{ key: 'url', label: 'Webhook address', type: 'url' }, { key: 'secret', label: 'Shared secret', secret: true, optional: true, help: 'Sent as the X-Studio-Secret header.' }],
  },
  {
    slot: 'sms', id: 'twilio', name: 'Twilio SMS', category: 'Messaging', canTest: true,
    summary: 'Text messages in campaigns and journeys. Replies of STOP are honoured automatically.',
    steps: ['Copy the Account SID and Auth Token from the Twilio console.', 'Use a phone number or a messaging service as the sender.', 'Set the incoming message webhook of the number to the address below.'],
    fields: [{ key: 'account_sid', label: 'Account SID', placeholder: 'AC…' }, { key: 'auth_token', label: 'Auth token', secret: true }, { key: 'from', label: 'Sender', help: 'A number such as +441234567890, or a messaging service SID starting with MG.' }],
    hook: 'Delivery reports and STOP replies',
  },
  {
    slot: 'whatsapp', id: 'whatsapp', name: 'WhatsApp Business', category: 'Messaging', canTest: true,
    summary: 'Approved template messages through Meta’s Cloud API.',
    steps: ['Create a WhatsApp app at developers.facebook.com and add your number.', 'Create a permanent access token and copy the phone number ID.', 'Get each message template approved by Meta before you use it in a campaign.', 'Set the webhook to the address below with the verify token you choose here.'],
    fields: [{ key: 'phone_number_id', label: 'Phone number ID' }, { key: 'access_token', label: 'Access token', secret: true }, { key: 'app_secret', label: 'App secret', secret: true, optional: true, help: 'Checks that status updates really come from Meta.' }, { key: 'verify_token', label: 'Webhook verify token', secret: true, optional: true }],
    hook: 'Delivery reports and STOP replies',
  },
  {
    slot: 'push', id: 'push', name: 'Browser notifications', category: 'Messaging', canTest: false,
    summary: 'Web push to visitors who allow it. Needs no account: the keys are made for you.',
    steps: ['Switch it on.', 'Add the tracking script to your website, and a button with the attribute data-mk-push.'],
    fields: [{ key: 'contact', label: 'Contact email', placeholder: 'studio@example.com', help: 'Browser makers use it to reach you if something goes wrong.' }],
  },
  {
    slot: 'facebook', id: 'facebook', name: 'Facebook Page', category: 'Social', canTest: true,
    summary: 'Publish and schedule posts on your Page.',
    steps: ['Create a Meta app with the pages_manage_posts permission.', 'Generate a long-lived Page access token.'],
    fields: [{ key: 'page_id', label: 'Page ID' }, { key: 'access_token', label: 'Page access token', secret: true }],
  },
  {
    slot: 'instagram', id: 'instagram', name: 'Instagram', category: 'Social', canTest: true,
    summary: 'Publish pictures from a professional account that is linked to a Page.',
    steps: ['Use a professional account linked to your Facebook Page.', 'Generate a token with instagram_content_publish.'],
    fields: [{ key: 'user_id', label: 'Instagram account ID' }, { key: 'access_token', label: 'Access token', secret: true }],
  },
  {
    slot: 'linkedin', id: 'linkedin', name: 'LinkedIn', category: 'Social', canTest: true,
    summary: 'Share text, pictures and links as a person or an organisation.',
    steps: ['Create a LinkedIn app with the w_member_social or w_organization_social permission.', 'Paste the access token and the author, for example urn:li:organization:123.'],
    fields: [{ key: 'author', label: 'Author', placeholder: 'urn:li:organization:123' }, { key: 'access_token', label: 'Access token', secret: true }],
  },
  {
    slot: 'meta_ads', id: 'meta_ads', name: 'Meta Ads audiences', category: 'Advertising', canTest: true,
    summary: 'Keep a Custom Audience in step with a segment, for retargeting on Facebook and Instagram. Only hashed emails are sent.',
    steps: ['Accept the Custom Audience terms in Meta Ads Manager.', 'Create a token with ads_management.'],
    fields: [{ key: 'ad_account_id', label: 'Ad account ID', placeholder: 'act_123…' }, { key: 'access_token', label: 'Access token', secret: true }],
  },
  {
    slot: 'shopify', id: 'shopify', name: 'Shopify', category: 'Shops', canTest: true,
    summary: 'Products, customers, orders and abandoned checkouts.',
    steps: ['In Shopify, create a custom app with read access to products, customers and orders.', 'Paste the Admin API access token and the API secret key.', 'Add webhooks for orders, checkouts, products and customers to the address below (JSON format).'],
    fields: [{ key: 'shop', label: 'Shop address', placeholder: 'your-shop.myshopify.com' }, { key: 'access_token', label: 'Admin API access token', secret: true }, { key: 'webhook_secret', label: 'API secret key', secret: true, optional: true }],
    hook: 'Orders, checkouts, products and customers',
  },
  {
    slot: 'woocommerce', id: 'woocommerce', name: 'WooCommerce', category: 'Shops', canTest: true,
    summary: 'Products, customers and orders from a WordPress shop.',
    steps: ['In WooCommerce, create a REST API key with read access.', 'Add webhooks for orders and products to the address below, so new ones arrive at once.', 'To remind people about baskets, install the WordPress plugin described under Developers.'],
    fields: [{ key: 'url', label: 'Shop address', type: 'url', placeholder: 'https://shop.example.com' }, { key: 'consumer_key', label: 'Consumer key', secret: true }, { key: 'consumer_secret', label: 'Consumer secret', secret: true }, { key: 'webhook_secret', label: 'Webhook secret', secret: true, optional: true }],
    hook: 'Orders and products',
  },
  {
    slot: 'ai', id: 'anthropic', name: 'Claude', category: 'AI', canTest: true,
    summary: 'Writing help: emails, subject lines, rewriting, translation and campaign ideas.',
    steps: ['Create an API key at platform.claude.com and paste it here.', 'Press Test to see which models your key can use, and choose one.'],
    fields: [{ key: 'api_key', label: 'API key', secret: true }, { key: 'model', label: 'Model', help: 'The exact model name. Press Test to list the ones you can use.' }],
  },
  {
    slot: 'ai', id: 'openai_compatible', name: 'Another AI service', category: 'AI', canTest: true,
    summary: 'Any service with an OpenAI-style chat address, including one you host yourself.',
    steps: ['Paste the base address, the key and the model name.', 'Add an image model if the service can also make pictures.'],
    fields: [{ key: 'url', label: 'Base address', type: 'url', placeholder: 'https://api.example.com/v1' }, { key: 'api_key', label: 'API key', secret: true }, { key: 'model', label: 'Text model' }, { key: 'image_model', label: 'Image model', optional: true }],
  },
  {
    slot: 'n8n', id: 'n8n', name: 'n8n and Zapier', category: 'Automation', canTest: true,
    summary: 'Every event here can start a workflow there, and every workflow can use the API here.',
    steps: ['In n8n or Zapier, create a workflow that starts with a webhook and paste its address here.', 'To act on contacts from a workflow, use an API key from the developer page.'],
    fields: [{ key: 'url', label: 'Webhook address', type: 'url' }],
  },
];

export const integrationById = (id: string) => INTEGRATIONS.find((item) => item.id === id);
export const EMAIL_KINDS = INTEGRATIONS.filter((item) => item.slot === 'email').map((item) => item.id);
