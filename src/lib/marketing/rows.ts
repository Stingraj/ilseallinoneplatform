import { z } from 'zod';

/** What the studio may write, table by table. Anything not listed here is refused before it reaches the database. */
const text = (max = 200) => z.string().trim().max(max);
const optional = (max = 200) => text(max).nullable().transform((x) => x || null);
const uuid = z.uuid();

const rule: z.ZodType = z.lazy(() => z.union([
  z.object({ match: z.enum(['all', 'any']).optional(), rules: z.array(rule).max(50) }),
  z.object({ field: z.string().max(80), op: z.string().max(30), value: z.union([z.string().max(300), z.number()]).optional(), event: z.string().max(40).optional(), campaign_id: z.string().max(40).optional(), days: z.union([z.string(), z.number()]).optional(), times: z.union([z.string(), z.number()]).optional(), contains: z.string().max(200).optional() }),
]));
const rules = z.object({ match: z.enum(['all', 'any']).default('all'), rules: z.array(rule).max(50) });
const block: z.ZodType = z.lazy(() => z.object({ id: z.string().max(60), type: z.string().max(30), props: z.record(z.string(), z.unknown()), show: rules.nullish(), columns: z.array(z.array(block).max(60)).max(4).optional() }));
const design = z.object({ theme: z.record(z.string(), z.union([z.string().max(300), z.number()])), blocks: z.array(block).max(200) });
const step: z.ZodType = z.lazy(() => z.object({ id: z.string().max(60), type: z.string().max(20), config: z.record(z.string(), z.unknown()), yes: z.array(step).max(60).optional(), no: z.array(step).max(60).optional() }));
const field = z.object({ key: z.string().regex(/^[a-z][a-z0-9_]{0,59}$/, 'Use small letters, numbers and _ in field names.'), label: text(200).min(1, 'Give every question a label.'), type: z.enum(['email', 'text', 'phone', 'textarea', 'select', 'radio', 'checkboxes', 'date', 'number', 'rating', 'nps', 'hidden']), required: z.boolean().optional(), placeholder: text(200).optional(), options: z.array(text(200)).max(50).optional(), value: text(300).optional(), showIf: z.object({ key: text(60), op: z.enum(['eq', 'neq', 'contains']), value: text(200) }).nullish() });
const formContent = z.object({ heading: text(200), text: text(2000), button: text(80), success: text(500), image: text(1000), background: text(20), surface: text(20), color: text(20), accent: text(20), accentText: text(20), font: text(200), radius: z.number().min(0).max(40), consent: text(500), smsConsent: text(500) }).partial();
const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,80}$/, 'Use small letters, numbers and dashes in the address.');
const audience = z.object({ all: z.boolean(), list_ids: z.array(uuid), tags: z.array(text(60)), segment_ids: z.array(uuid), exclude_tags: z.array(text(60)), exclude_segment_ids: z.array(uuid) }).partial();
const languageMap = z.record(z.string().regex(/^[a-z]{2}(-[a-z]{2})?$/), z.object({ subject: text(300), preheader: text(300), design: design.nullable(), body: text(1600) }).partial());

export const ROWS = {
  campaigns: z.object({
    name: text(200).min(1, 'Give the campaign a name.'), channel: z.enum(['email', 'sms', 'whatsapp', 'push']), kind: z.enum(['regular', 'ab', 'rss']), audience, subject: text(300), preheader: text(300), from_name: optional(120), from_email: optional(254), reply_to: optional(254), design: design.nullable(), html: z.string().max(500_000).nullable(), body: z.string().max(1600).nullable(), link_url: optional(1000), translations: languageMap,
    ab: z.object({ metric: z.enum(['opens', 'clicks', 'revenue']), test_percent: z.number().min(10).max(100), wait_hours: z.number().min(1).max(168), variants: z.array(z.object({ key: z.string().max(4), name: text(80).optional(), subject: text(300).optional(), preheader: text(300).optional(), from_name: text(120).optional(), design: design.nullish(), body: text(1600).optional() })).min(1).max(8) }).nullable(),
    rss: z.object({ url: text(1000), every: z.enum(['day', 'week', 'month']), weekday: z.number().min(0).max(6).optional(), monthday: z.number().min(1).max(31).optional(), hour: z.number().min(0).max(23), last_guid: text(1000).optional() }).nullable(),
    delivery: z.enum(['normal', 'timewarp', 'optimized']), track_opens: z.boolean(), track_clicks: z.boolean(), utm: z.boolean(), show_in_archive: z.boolean(), archived_at: z.iso.datetime({ offset: true }).nullable(),
  }).partial(),
  templates: z.object({ name: text(200).min(1), category: text(60), description: optional(300), kind: z.enum(['email', 'page']), design: design.nullable(), html: z.string().max(500_000).nullable() }).partial(),
  saved_blocks: z.object({ name: text(120).min(1), block }).partial(),
  segments: z.object({ name: text(120).min(1, 'Give the segment a name.'), description: optional(300), rules }).partial(),
  lists: z.object({ name: text(120).min(1, 'Give the list a name.'), description: optional(300), is_public: z.boolean() }).partial(),
  automations: z.object({ name: text(200).min(1), trigger: z.looseObject({ type: text(30) }), steps: z.array(step).max(100), reentry: z.enum(['once', 'after_exit', 'always']), exit_rules: rules.nullable() }).partial(),
  forms: z.object({ name: text(200).min(1), kind: z.enum(['embedded', 'popup', 'survey']), status: z.enum(['draft', 'live']), fields: z.array(field).max(60).refine((all) => new Set(all.map((f) => f.key)).size === all.length, 'Two questions use the same field name.'), content: formContent, settings: z.object({ list_id: z.union([uuid, z.literal('')]), tags: z.array(text(60)).max(30), double_opt_in: z.boolean(), redirect_url: z.union([z.url({ protocol: /^https$/, error: 'The thank-you address must start with https://' }), z.literal('')]), popup: z.object({ after: z.number().min(0).max(600), scroll: z.number().min(0).max(100), exit: z.boolean(), every_days: z.number().min(0).max(3650) }).partial() }).partial(), variant: z.object({ content: formContent, split: z.number().min(1).max(99) }).nullable() }).partial(),
  pages: z.object({ name: text(200).min(1), slug, kind: z.enum(['landing', 'lead', 'thank_you']), status: z.enum(['draft', 'live']), design: design.nullable(), variant: z.object({ design, split: z.number().min(1).max(99) }).nullable(), seo: z.object({ title: text(200), description: text(400), image: text(1000), noindex: z.boolean() }).partial(), domain_id: uuid.nullable() }).partial(),
  social_posts: z.object({ body: text(3000), media_url: optional(1000), link_url: optional(1000), networks: z.array(z.enum(['facebook', 'instagram', 'linkedin'])), status: z.enum(['draft', 'scheduled']), schedule_at: z.iso.datetime({ offset: true }).nullable() }).partial(),
  products: z.object({ title: text(300).min(1), description: optional(2000), url: optional(1000), image_url: optional(1000), price: z.number().min(0).nullable(), currency: z.string().regex(/^[A-Z]{3}$/), category: optional(100), in_stock: z.boolean() }).partial(),
  brand_voices: z.object({ name: text(120).min(1), description: optional(500), tone: optional(500), always: optional(1000), never: optional(1000), sample: optional(5000), is_default: z.boolean() }).partial(),
  assets: z.object({ name: text(200).min(1), folder: text(80), alt: optional(300) }).partial(),
  fields: z.object({ key: z.string().regex(/^[a-z][a-z0-9_]{0,40}$/, 'Use small letters, numbers and _ in field names.'), label: text(120).min(1), type: z.enum(['text', 'number', 'date', 'dropdown', 'boolean', 'url']), options: z.array(text(120)).max(100) }).partial(),
  dashboards: z.object({ name: text(120).min(1), widgets: z.array(z.object({ id: z.string().max(40), type: z.string().max(40), title: text(120).optional() })).max(24) }).partial(),
} as const;
export type RowTable = keyof typeof ROWS;
