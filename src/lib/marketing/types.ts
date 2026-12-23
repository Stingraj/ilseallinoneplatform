/** Shared shapes of the marketing platform. Pure types, safe to import anywhere. */

export type Role = 'owner' | 'admin' | 'editor' | 'viewer';
export type Channel = 'email' | 'sms' | 'whatsapp' | 'push';

export interface Rule {
  field: string;
  op: string;
  value?: string | number;
  event?: string;
  campaign_id?: string;
  days?: number | string;
  times?: number | string;
  contains?: string;
}
export interface RuleGroup {
  match?: 'all' | 'any';
  rules: (Rule | RuleGroup)[];
}

export interface Theme {
  background: string;
  surface: string;
  text: string;
  accent: string;
  accentText: string;
  font: string;
  radius: number;
  width: number;
}

export type BlockType =
  | 'heading' | 'text' | 'image' | 'button' | 'divider' | 'spacer' | 'columns' | 'product' | 'recommendations'
  | 'social' | 'video' | 'html' | 'quote' | 'feed' | 'form' | 'logo';

export interface Block {
  id: string;
  type: BlockType;
  props: Record<string, unknown>;
  /** Dynamic content: the block is only included for contacts who match. */
  show?: RuleGroup | null;
  /** Only for type "columns". */
  columns?: Block[][];
}
export interface Design {
  theme: Theme;
  blocks: Block[];
}

export interface Contact {
  id: string;
  workspace_id: string;
  email: string | null;
  phone: string | null;
  first_name: string | null;
  last_name: string | null;
  status: 'subscribed' | 'pending' | 'unsubscribed' | 'cleaned' | 'transactional';
  sms_status: 'none' | 'subscribed' | 'unsubscribed';
  whatsapp_status: 'none' | 'subscribed' | 'unsubscribed';
  tags: string[];
  fields: Record<string, string>;
  language: string | null;
  country: string | null;
  city: string | null;
  timezone: string | null;
  birthday: string | null;
  source: string | null;
  notes: string | null;
  score: number;
  lifecycle: string;
  engagement: number;
  purchase_likelihood: string | null;
  churn_risk: string | null;
  predicted_value: number | null;
  best_hour: number | null;
  total_spent: number;
  orders_count: number;
  last_order_at: string | null;
  last_sent_at: string | null;
  last_open_at: string | null;
  last_click_at: string | null;
  consent_at: string | null;
  consent_source: string | null;
  unsubscribed_at: string | null;
  external_id: string | null;
  studio_contact_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  is_studio: boolean;
  status: 'active' | 'suspended' | 'archived';
  suspended_reason: string | null;
  plan_id: string;
  timezone: string;
  currency: string;
  from_name: string | null;
  from_email: string | null;
  reply_to: string | null;
  postal_address: string | null;
  brand: Partial<Theme> & { logo_url?: string };
  white_label: { product_name?: string; logo_url?: string; accent?: string; hide_branding?: boolean };
  settings: {
    frequency_cap?: { max: number; days: number };
    attribution_days?: number;
    rate_per_minute?: number;
    double_opt_in?: boolean;
    cart_minutes?: number;
    archive_public?: boolean;
    vapid_public?: string;
    /** Websites that belong to the workspace; links to them carry the visitor token so visits can be linked. */
    site_hosts?: string[];
  };
  tracking_key: string;
  created_at: string;
}

export interface AbVariant { key: string; name?: string; subject?: string; preheader?: string; from_name?: string; design?: Design | null; body?: string }
export interface AbSettings { metric: 'opens' | 'clicks' | 'revenue'; test_percent: number; wait_hours: number; winner?: string; variants: AbVariant[] }
export interface RssSettings { url: string; every: 'day' | 'week' | 'month'; weekday?: number; monthday?: number; hour: number; last_guid?: string; next_at?: string }
export interface Translation { subject?: string; preheader?: string; design?: Design | null; body?: string }

export interface Campaign {
  id: string;
  workspace_id: string;
  name: string;
  channel: Channel;
  kind: 'regular' | 'ab' | 'rss';
  status: 'draft' | 'scheduled' | 'sending' | 'testing' | 'paused' | 'sent' | 'cancelled';
  archived_at: string | null;
  audience: Audience;
  subject: string;
  preheader: string;
  from_name: string | null;
  from_email: string | null;
  reply_to: string | null;
  design: Design | null;
  html: string | null;
  body: string | null;
  link_url: string | null;
  translations: Record<string, Translation>;
  ab: AbSettings | null;
  rss: RssSettings | null;
  parent_id: string | null;
  schedule_at: string | null;
  delivery: 'normal' | 'timewarp' | 'optimized';
  track_opens: boolean;
  track_clicks: boolean;
  utm: boolean;
  show_in_archive: boolean;
  recipient_count: number;
  error: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
}
export interface Audience { all?: boolean; list_ids?: string[]; tags?: string[]; segment_ids?: string[]; exclude_tags?: string[]; exclude_segment_ids?: string[] }

export interface Message {
  id: string;
  workspace_id: string;
  contact_id: string | null;
  campaign_id: string | null;
  automation_id: string | null;
  run_id: string | null;
  step_id: string | null;
  channel: Channel;
  kind: 'marketing' | 'transactional' | 'test';
  address: string;
  variant: string | null;
  payload: MessagePayload | null;
  status: string;
  attempts: number;
  sent_at: string | null;
  created_at: string;
}
export interface MessagePayload { subject?: string; preheader?: string; design?: Design | null; html?: string; text?: string; body?: string; url?: string; from_name?: string; from_email?: string; reply_to?: string; data?: Record<string, string>; variant?: string }

export type StepType =
  | 'email' | 'sms' | 'whatsapp' | 'push' | 'wait' | 'wait_until' | 'wait_time' | 'condition' | 'split' | 'tag' | 'list'
  | 'field' | 'score' | 'webhook' | 'notify' | 'unsubscribe' | 'journey' | 'exit';
export interface Step { id: string; type: StepType; config: Record<string, unknown>; yes?: Step[]; no?: Step[] }
export interface Trigger { type: string; list_id?: string; tag?: string; form_id?: string; campaign_id?: string; segment_id?: string; contains?: string; field?: string; days?: number; event?: string; product?: string }
export interface Automation { id: string; workspace_id: string; name: string; status: 'draft' | 'active' | 'paused'; trigger: Trigger; steps: Step[]; reentry: 'once' | 'after_exit' | 'always'; exit_rules: RuleGroup | null; /** Why the engine paused it. */ error: string | null; created_at: string; updated_at: string }
export interface Run { id: string; workspace_id: string; automation_id: string; contact_id: string; status: string; step_id: string | null; due_at: string; waiting_for: { event: string; contains?: string } | null; context: Record<string, unknown>; attempts: number }

export interface Product { id: string; source: string; external_id: string; title: string; description: string | null; url: string | null; image_url: string | null; price: number | null; currency: string; category: string | null; in_stock: boolean }

export type FieldType = 'email' | 'text' | 'phone' | 'textarea' | 'select' | 'radio' | 'checkboxes' | 'date' | 'number' | 'rating' | 'nps' | 'hidden';
export interface FormField { key: string; label: string; type: FieldType; required?: boolean; placeholder?: string; options?: string[]; value?: string; showIf?: { key: string; op: 'eq' | 'neq' | 'contains'; value: string } | null }
export interface FormContent { heading?: string; text?: string; button?: string; success?: string; image?: string; background?: string; surface?: string; color?: string; accent?: string; accentText?: string; font?: string; radius?: number; consent?: string; smsConsent?: string }
export interface MkForm { id: string; workspace_id: string; name: string; slug: string; kind: 'embedded' | 'popup' | 'survey'; status: 'draft' | 'live'; fields: FormField[]; content: FormContent; settings: { list_id?: string; tags?: string[]; double_opt_in?: boolean; redirect_url?: string; popup?: { after?: number; scroll?: number; exit?: boolean; every_days?: number } }; variant: { content: FormContent; split: number } | null; created_at: string; updated_at: string }

export interface MkPage { id: string; workspace_id: string; name: string; slug: string; kind: 'landing' | 'lead' | 'thank_you'; status: 'draft' | 'live'; design: Design | null; variant: { design: Design; split: number } | null; seo: { title?: string; description?: string; image?: string; noindex?: boolean }; domain_id: string | null; created_at: string; updated_at: string }
