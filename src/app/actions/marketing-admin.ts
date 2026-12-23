'use server';

import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { signedIn } from '@/lib/auth/two-step';
import { createClient } from '@/lib/supabase/server';
import { SCOPES } from '@/lib/marketing/api';
import { emailsLeft, type Allowance } from '@/lib/marketing/campaigns';
import { connectionFor } from '@/lib/marketing/connections';
import { act, ask, audit, marketingSession, Refused, WORKSPACE_COOKIE, type Marketing, type Result } from '@/lib/marketing/context';
import { must, rpc, service, siteUrl } from '@/lib/marketing/db';
import { emptyDesign } from '@/lib/marketing/design';
import { checkSendingDomain, checkWebDomain } from '@/lib/marketing/dns';
import { deliverNow, queueMessage } from '@/lib/marketing/engine/send';
import { publishDuePosts, syncAudience, tick } from '@/lib/marketing/engine/worker';
import { integrationById } from '@/lib/marketing/integrations';
import { parseCsv } from '@/lib/marketing/csv';
import { under } from '@/lib/marketing/public';
import { collectTexts, createImage, designFromAi, replaceTexts, runAi, testAi, type AiResult, type AiTask, type BrandVoice } from '@/lib/marketing/providers/ai';
import { feedProducts, testShop } from '@/lib/marketing/providers/commerce';
import { testEmail } from '@/lib/marketing/providers/email';
import { createPushKeys, testMessaging } from '@/lib/marketing/providers/messaging';
import { testAds, testSocial } from '@/lib/marketing/providers/social';
import { billingPortal, creditCheckout, CREDIT_PACKS, planCheckout } from '@/lib/marketing/providers/stripe';
import { saveProducts, syncShopNow } from '@/lib/marketing/shop';
import { randomToken, seal, sha256, unseal } from '@/lib/marketing/tokens';
import type { Contact, Design } from '@/lib/marketing/types';
import { checkUrl, safeFetch } from '@/lib/marketing/url-guard';
import { XMLParser } from 'fast-xml-parser';

const ID = z.uuid();
const EMAIL = z.email('Enter an email address such as name@example.com.').max(254).transform((x) => x.toLowerCase());
const refresh = () => revalidatePath('/studio/marketing', 'layout');
const parse = <T>(schema: z.ZodType<T>, value: unknown): T => { const r = schema.safeParse(value); if (!r.success) throw new Refused(r.error.issues[0]?.message ?? 'Some values are not right.'); return r.data; };
const slugOf = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'workspace';

/* ── Workspaces and people ──────────────────────────────────────────────────────────────────────────── */

export async function createWorkspace(name: string): Promise<Result<string>> {
  try {
    const session = await marketingSession();
    if (session.state === 'signed-out' || session.state === 'no-schema') return { ok: false, error: 'Sign in first.' };
    const { user, operator } = session.state === 'ready' ? session.marketing : session;
    if (!operator && process.env.MARKETING_SIGNUPS !== 'open') return { ok: false, error: 'New workspaces are by invitation only.' };
    const clean = parse(z.string().trim().min(1, 'Give the workspace a name.').max(120), name);
    if (!operator) {
      const { count } = await service().from('mk_members').select('workspace_id', { count: 'exact', head: true }).eq('user_id', user.id).eq('role', 'owner');
      if ((count ?? 0) >= 3) return { ok: false, error: 'You already own three workspaces.' };
    }
    const { count: studios } = await service().from('mk_workspaces').select('id', { count: 'exact', head: true }).eq('is_studio', true);
    const studio = operator && !studios;
    const id = await rpc<string>('mk_create_workspace', { p_name: clean, p_slug: `${slugOf(clean)}${studio ? '' : `-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, '')}`}`, p_user: user.id, p_email: user.email, p_plan: studio ? 'studio' : 'free', p_studio: studio });
    if (studio) try { await rpc('mk_link_collectors', { ws: id }); await rpc('mk_sync_archive', { ws: id, p_site: siteUrl() }); } catch (error) { console.error('First archive sync', error); } // can be repeated under Shop
    (await cookies()).set(WORKSPACE_COOKIE, id, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 31_536_000, secure: process.env.NODE_ENV === 'production' });
    refresh();
    return { ok: true, data: id };
  } catch (error) { console.error(error); return { ok: false, error: (error as Error).message }; }
}

const settingsSchema = z.object({
  name: z.string().trim().min(1, 'Give the workspace a name.').max(120), timezone: z.string().refine((tz) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } }, 'Choose a time zone from the list.'), currency: z.string().regex(/^[A-Z]{3}$/, 'Use a three-letter currency such as EUR.'),
  from_name: z.string().trim().max(120).transform((x) => x || null), from_email: z.union([z.literal('').transform(() => null), EMAIL]), reply_to: z.union([z.literal('').transform(() => null), EMAIL]), postal_address: z.string().trim().max(400).transform((x) => x || null),
  brand: z.record(z.string().max(20), z.union([z.string().max(500), z.number()])), white_label: z.object({ product_name: z.string().trim().max(60).optional(), logo_url: z.string().trim().max(1000).optional(), accent: z.string().max(9).optional(), hide_branding: z.boolean().optional() }),
  settings: z.object({ frequency_cap: z.object({ max: z.number().int().min(1).max(100), days: z.number().int().min(1).max(60) }).nullable(), attribution_days: z.number().int().min(1).max(60), rate_per_minute: z.number().int().min(1).max(10_000), double_opt_in: z.boolean(), cart_minutes: z.number().int().min(10).max(10_080), archive_public: z.boolean(), site_hosts: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+(:\d+)?$/, 'Enter websites without https://, for example shop.example.com.')).max(10) }).partial(),
}).partial();
export async function saveWorkspace(values: z.input<typeof settingsSchema>): Promise<Result> {
  return act('admin', async (m) => {
    const { settings, white_label: label, ...rest } = parse(settingsSchema, values) as z.output<typeof settingsSchema>;
    if (label) {
      const a = await rpc<Allowance>('mk_allowance', { ws: m.workspace.id });
      if (!a.features.white_label && Object.values(label).some(Boolean)) throw new Refused('Your own branding is part of the Premium plan.');
    }
    const merged = { ...m.workspace.settings, ...settings } as Record<string, unknown>;
    if (settings && settings.frequency_cap === null) delete merged.frequency_cap;
    await must(service().from('mk_workspaces').update({ ...rest, ...(label ? { white_label: label } : {}), ...(settings ? { settings: merged } : {}), updated_at: new Date().toISOString() }).eq('id', m.workspace.id).select('id'));
    await audit(m, 'Changed the settings', Object.keys(values).join(', '));
    refresh();
    return undefined;
  });
}

export async function inviteMember(email: string, role: 'admin' | 'editor' | 'viewer'): Promise<Result<{ link: string; sent: boolean }>> {
  return act('admin', async (m) => {
    const to = parse(EMAIL, email);
    parse(z.enum(['admin', 'editor', 'viewer']), role);
    if (!(await under(`invite:${m.workspace.id}`, 30, 1440))) throw new Refused('That is a lot of invitations for one day. Try again tomorrow.');
    const a = await rpc<Allowance>('mk_allowance', { ws: m.workspace.id });
    const { count } = await service().from('mk_invites').select('id', { count: 'exact', head: true }).eq('workspace_id', m.workspace.id).is('accepted_at', null).gt('expires_at', new Date().toISOString());
    if (a.member_limit !== null && a.members + (count ?? 0) >= a.member_limit) throw new Refused(`The ${a.plan_name} plan includes ${a.member_limit} ${a.member_limit === 1 ? 'person' : 'people'}.`);
    if ((await must<unknown[]>(service().from('mk_members').select('user_id').eq('workspace_id', m.workspace.id).eq('email', to))).length) throw new Refused('This person is already in the team.');
    const token = randomToken(24);
    await must(service().from('mk_invites').delete().eq('workspace_id', m.workspace.id).eq('email', to).is('accepted_at', null).select('id'));
    await must(service().from('mk_invites').insert({ workspace_id: m.workspace.id, email: to, role, token_hash: sha256(token) }).select('id'));
    const link = `${siteUrl()}/join/${token}`;
    let sent = false;
    if (m.workspace.from_email && (await connectionFor(m.workspace.id, 'email'))) {
      const id = await queueMessage({ workspaceId: m.workspace.id, to, kind: 'transactional', payload: { subject: `Join ${m.workspace.name}`, design: { ...emptyDesign(m.workspace.brand), blocks: [{ id: 'a', type: 'heading', props: { text: `Join ${m.workspace.name}`, level: 1 } }, { id: 'b', type: 'text', props: { html: `<p>You have been invited to work on the marketing of ${m.workspace.name.replace(/[<>&]/g, '')} as ${role === 'viewer' ? 'a viewer' : `an ${role}`}. The invitation is valid for seven days.</p>` } }, { id: 'c', type: 'button', props: { text: 'Accept the invitation', href: link } }] } } });
      const result = await deliverNow(id);
      sent = result.status === 'sent' && result.provider !== 'test';
    }
    await audit(m, `Invited ${role}`, to);
    refresh();
    return { link, sent };
  });
}
export async function changeMember(userId: string, role: 'admin' | 'editor' | 'viewer' | 'remove'): Promise<Result> {
  return act('admin', async (m) => {
    const target = await must<{ role: string; email: string } | null>(service().from('mk_members').select('role, email').eq('workspace_id', m.workspace.id).eq('user_id', parse(ID, userId)).maybeSingle());
    if (!target) throw new Refused('This person is not in the team.');
    if (target.role === 'owner') throw new Refused('The owner cannot be changed or removed.');
    if (target.role === 'admin' && m.role !== 'owner' && userId !== m.user.id) throw new Refused('Only the owner can change another admin.');
    if (role === 'remove') await must(service().from('mk_members').delete().eq('workspace_id', m.workspace.id).eq('user_id', userId).select('user_id'));
    else await must(service().from('mk_members').update({ role: parse(z.enum(['admin', 'editor', 'viewer']), role) }).eq('workspace_id', m.workspace.id).eq('user_id', userId).select('user_id'));
    await audit(m, role === 'remove' ? 'Removed from the team' : `Changed role to ${role}`, target.email);
    refresh();
    return undefined;
  });
}
export async function cancelInvite(id: string): Promise<Result> {
  return act('admin', async (m) => { await must(service().from('mk_invites').delete().eq('workspace_id', m.workspace.id).eq('id', parse(ID, id)).select('id')); refresh(); return undefined; });
}

const openInvite = (token: string) => must<{ id: string; workspace_id: string; email: string; role: string } | null>(service().from('mk_invites').select('id, workspace_id, email, role').eq('token_hash', sha256(token)).is('accepted_at', null).gt('expires_at', new Date().toISOString()).maybeSingle());
const EXPIRED = 'This invitation has expired or was already used. Ask for a new one.';

/**
 * For someone without an account, or who is not signed in. The person who sent the invitation can see its link, so the link
 * proves nothing about whose mailbox this is. Only the email that Supabase sends to the invited address does, and nobody
 * can choose a password for the account before that.
 */
export async function emailJoinLink(token: string): Promise<Result> {
  try {
    if (!(await under(`join:${sha256(token).slice(0, 20)}`, 5, 60))) return { ok: false, error: 'Too many attempts. Try again in an hour.' };
    const invite = await openInvite(token);
    if (!invite) return { ok: false, error: EXPIRED };
    const { error } = await (await createClient()).auth.signInWithOtp({ email: invite.email, options: { shouldCreateUser: true, emailRedirectTo: `${siteUrl()}/auth/callback?next=${encodeURIComponent(`/join/${token}`)}` } });
    if (error) return { ok: false, error: /signups? not allowed/i.test(error.message) ? 'New accounts are switched off. Ask the person who runs this platform to allow sign-ups in Supabase.' : error.message };
    return { ok: true, data: undefined };
  } catch (error) { console.error(error); return { ok: false, error: 'That did not work. Try again.' }; }
}

/** Only for the signed-in owner of the invited address. */
export async function acceptInvite(token: string): Promise<Result> {
  try {
    if (!(await under(`accept:${sha256(token).slice(0, 20)}`, 10))) return { ok: false, error: 'Too many attempts. Wait a minute.' };
    const invite = await openInvite(token);
    if (!invite) return { ok: false, error: EXPIRED };
    const { user } = await signedIn(await createClient());
    if (!user) return { ok: false, error: 'Sign in first.' };
    if (user.email?.toLowerCase() !== invite.email) return { ok: false, error: `This invitation is for ${invite.email}. Sign out first, or ask for one for your own address.` };
    await must(service().from('mk_members').upsert({ workspace_id: invite.workspace_id, user_id: user.id, email: invite.email, role: invite.role }, { onConflict: 'workspace_id,user_id', ignoreDuplicates: true }).select('user_id'));
    await must(service().from('mk_invites').update({ accepted_at: new Date().toISOString() }).eq('id', invite.id).select('id'));
    (await cookies()).set(WORKSPACE_COOKIE, invite.workspace_id, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 31_536_000, secure: process.env.NODE_ENV === 'production' });
  } catch (error) { console.error(error); return { ok: false, error: 'That did not work. Try again.' }; }
  redirect('/studio/marketing');
}

/* ── Contacts ───────────────────────────────────────────────────────────────────────────────────────── */

const contactSchema = z.object({ first_name: z.string().trim().max(80).nullable(), last_name: z.string().trim().max(80).nullable(), phone: z.string().trim().max(30).nullable().transform((x) => x?.replace(/[^\d+]/g, '') || null), language: z.string().trim().max(10).nullable(), country: z.union([z.literal('').transform(() => null), z.string().regex(/^[A-Z]{2}$/, 'Use a two-letter country code such as NO.')]).nullable(), city: z.string().trim().max(100).nullable(), timezone: z.string().trim().max(60).nullable(), birthday: z.union([z.literal('').transform(() => null), z.iso.date()]).nullable(), notes: z.string().trim().max(4000).nullable(), tags: z.array(z.string().trim().min(1).max(60)).max(100), fields: z.record(z.string().max(60), z.string().max(1000)) }).partial();
export async function saveContact(id: string, values: z.input<typeof contactSchema>): Promise<Result> {
  return act('editor', async (m) => {
    const row = Object.fromEntries(Object.entries(parse(contactSchema, values) as Record<string, unknown>).map(([k, v]) => [k, v === '' ? null : v]));
    if (row.fields) { const [old] = await ask<{ fields: Record<string, string> }[]>(m.client.from('mk_contacts').select('fields').eq('id', parse(ID, id))); row.fields = { ...Object.fromEntries(Object.entries(old?.fields ?? {}).filter(([k]) => k.startsWith('_'))), ...(row.fields as object) }; }
    const saved = await ask<unknown[]>(m.client.from('mk_contacts').update({ ...row, updated_at: new Date().toISOString() }).eq('id', parse(ID, id)).eq('workspace_id', m.workspace.id).select('id'));
    if (!saved.length) throw new Refused('This contact was not found.');
    refresh();
    return undefined;
  });
}
export interface ImportReport { created: number; updated: number; skipped: number; errors: { row: number; value: string; reason: string }[] }
export async function importContacts(rows: Record<string, unknown>[], options: { status: 'subscribed' | 'transactional' | 'unsubscribed'; tags: string[]; listId: string | null; overwrite: boolean; filename?: string; importId?: string | null }): Promise<Result<ImportReport & { importId: string | null }>> {
  return act('editor', async (m) => {
    if (rows.length > 1000) throw new Refused('Send at most 1,000 rows at a time.');
    const r = await ask<ImportReport>(m.client.rpc('mk_import_contacts', { ws: m.workspace.id, p_rows: rows, p_status: options.status, p_tags: options.tags, p_list: options.listId, p_overwrite: options.overwrite }));
    let importId = options.importId ?? null;
    if (options.filename) {
      const old = importId ? await must<{ created_count: number; updated_count: number; skipped_count: number; errors: unknown[] } | null>(service().from('mk_imports').select('*').eq('id', importId).eq('workspace_id', m.workspace.id).maybeSingle()) : null;
      const totals = { created_count: (old?.created_count ?? 0) + r.created, updated_count: (old?.updated_count ?? 0) + r.updated, skipped_count: (old?.skipped_count ?? 0) + r.skipped, errors: [...(old?.errors ?? []), ...r.errors].slice(0, 200) };
      if (old) await must(service().from('mk_imports').update(totals).eq('id', importId).select('id'));
      else importId = (await must<{ id: string }>(service().from('mk_imports').insert({ workspace_id: m.workspace.id, filename: options.filename.slice(0, 200), ...totals }).select('id').single())).id;
    }
    refresh();
    return { ...r, importId };
  });
}
export async function bulkContacts(ids: string[], change: { type: 'tag' | 'untag' | 'list' | 'unlist' | 'unsubscribe'; value?: string }): Promise<Result<number>> {
  return act('editor', async (m) => {
    const wanted = parse(z.array(ID).min(1, 'Choose at least one contact.').max(500), ids);
    const people = await ask<Pick<Contact, 'id' | 'status'>[]>(m.client.from('mk_contacts').select('id, status').eq('workspace_id', m.workspace.id).in('id', wanted));
    const value = String(change.value ?? '').trim();
    if (change.type !== 'unsubscribe' && !value) throw new Refused('Choose a value.');
    if (change.type === 'tag' || change.type === 'untag') await ask(m.client.rpc('mk_retag', { ws: m.workspace.id, p_ids: people.map((p) => p.id), p_add: change.type === 'tag' ? [value.slice(0, 60)] : [], p_remove: change.type === 'untag' ? [value] : [] }));
    if (change.type === 'list') await ask(m.client.from('mk_list_members').upsert(people.map((p) => ({ list_id: value, contact_id: p.id, workspace_id: m.workspace.id })), { onConflict: 'list_id,contact_id', ignoreDuplicates: true }).select('list_id'));
    if (change.type === 'unlist') await ask(m.client.from('mk_list_members').delete().eq('list_id', value).in('contact_id', people.map((p) => p.id)).select('list_id'));
    if (change.type === 'unsubscribe') for (const p of people) if (p.status !== 'unsubscribed') await rpc('mk_opt_out', { p_contact: p.id, p_channel: 'email', p_reason: 'unsubscribe', p_note: `By ${m.user.email}` });
    refresh();
    return people.length;
  });
}
export async function mergeContacts(keep: string, drop: string): Promise<Result> {
  return act('editor', async (m) => {
    if ((await ask<unknown[]>(m.client.from('mk_contacts').select('id').eq('workspace_id', m.workspace.id).in('id', [parse(ID, keep), parse(ID, drop)]))).length !== 2) throw new Refused('One of the two contacts is gone.');
    await ask(m.client.rpc('mk_merge', { p_keep: keep, p_drop: drop }));
    await audit(m, 'Merged two contacts', keep);
    refresh();
    return undefined;
  });
}
export async function eraseContact(id: string): Promise<Result> {
  return act('admin', async (m) => { await ask(m.client.rpc('mk_erase', { p_contact: parse(ID, id) })); await audit(m, 'Erased a contact', id); refresh(); return undefined; });
}
export async function suppressAddress(address: string, on: boolean): Promise<Result> {
  return act('admin', async (m) => {
    const clean = parse(EMAIL, address);
    if (on) {
      await must(service().from('mk_suppressions').upsert({ workspace_id: m.workspace.id, channel: 'email', address: clean, reason: 'manual' }, { onConflict: 'workspace_id,channel,address', ignoreDuplicates: true }).select('id'));
      const contact = await must<{ id: string } | null>(service().from('mk_contacts').select('id').eq('workspace_id', m.workspace.id).eq('email', clean).eq('status', 'subscribed').maybeSingle());
      if (contact) await rpc('mk_opt_out', { p_contact: contact.id, p_channel: 'email', p_reason: 'unsubscribe', p_note: `By ${m.user.email}` });
    } else {
      const gone = await must<{ reason: string }[]>(service().from('mk_suppressions').delete().eq('workspace_id', m.workspace.id).eq('channel', 'email').eq('address', clean).in('reason', ['manual', 'bounce']).select('reason'));
      if (!gone.length) throw new Refused('Only bounced or manually added addresses can be taken off. People who unsubscribed or complained have to sign up again themselves.');
    }
    await audit(m, on ? 'Added to the do-not-contact list' : 'Took off the do-not-contact list', clean);
    refresh();
    return undefined;
  });
}

/* ── Integrations ───────────────────────────────────────────────────────────────────────────────────── */

async function test(id: string, credentials: Record<string, string>): Promise<string> {
  const slot = integrationById(id)?.slot;
  if (slot === 'email') return testEmail(id, credentials);
  if (slot === 'sms' || slot === 'whatsapp' || slot === 'push') return testMessaging(id, credentials);
  if (slot === 'facebook' || slot === 'instagram' || slot === 'linkedin') return testSocial(id, credentials);
  if (slot === 'meta_ads') return testAds(credentials);
  if (slot === 'shopify' || slot === 'woocommerce') return testShop(id, credentials);
  if (slot === 'ai') return testAi(id, credentials);
  if (id === 'n8n') { const r = await safeFetch(credentials.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event: 'test', data: { message: 'Connected' } }) }); if (r.status >= 300) throw new Refused(`The workflow answered ${r.status}.`); return 'The workflow answered.'; }
  throw new Refused('This service cannot be tested.');
}

export async function connectService(id: string, values: Record<string, string>): Promise<Result<string>> {
  return act('admin', async (m) => {
    const service_ = integrationById(id);
    if (!service_) throw new Refused('Unknown service.');
    const existing = await must<{ config: Record<string, string>; secret_enc: string | null } | null>(service().from('mk_connections').select('config, secret_enc').eq('workspace_id', m.workspace.id).eq('provider', service_.slot).maybeSingle());
    const same = existing && (existing.config.kind ?? service_.slot) === id;
    // A saved key is only used again at the address it was saved for. Otherwise a new server address would be handed the old password.
    const address = (c: Record<string, unknown>) => JSON.stringify(service_.fields.filter((f) => !f.secret && ['host', 'port', 'url', 'shop', 'security'].includes(f.key)).map((f) => String(c[f.key] ?? '').trim()));
    const saved: Record<string, string> = (same ? unseal(existing.secret_enc) : null) ?? {};
    const moved = Boolean(same) && address(existing!.config) !== address(values);
    const oldSecrets = moved ? {} : saved;
    const config: Record<string, string> = { kind: id };
    const secrets: Record<string, string> = {};
    for (const f of service_.fields) {
      const value = String(values[f.key] ?? '').trim().slice(0, 8000) || (f.secret ? oldSecrets[f.key] ?? '' : ''); // an empty secret field means "keep the saved one"
      if (!value && moved && f.secret && saved[f.key]) throw new Refused(`The address has changed, so enter “${f.label}” again. To connect without it, disconnect first.`);
      if (!value && !f.optional && f.type !== 'select' && !(id === 'anthropic' && f.key === 'model')) throw new Refused(`Fill in “${f.label}”.`);
      if (value && f.type === 'url') checkUrl(value);
      if (value) (f.secret ? secrets : config)[f.key] = value;
    }
    if (id === 'push') {
      const keys = same && oldSecrets.private_key ? { publicKey: existing.config.public_key, privateKey: oldSecrets.private_key } : createPushKeys();
      config.public_key = keys.publicKey;
      secrets.private_key = keys.privateKey;
      await must(service().from('mk_workspaces').update({ settings: { ...m.workspace.settings, vapid_public: keys.publicKey } }).eq('id', m.workspace.id).select('id'));
    }
    let status: 'connected' | 'error' | 'untested' = 'connected';
    let note = 'Saved.';
    if (service_.canTest) try { note = await test(id, { ...config, ...secrets }); } catch (error) { status = 'error'; note = (error as Error).message; }
    if (id === 'anthropic' && !config.model && status === 'connected') { status = 'untested'; note = `Choose one of these models and save again. ${note}`; }
    await must(service().from('mk_connections').upsert({ workspace_id: m.workspace.id, provider: service_.slot, config, secret_enc: Object.keys(secrets).length ? seal(secrets) : null, status, last_error: status === 'error' ? note.slice(0, 300) : null, checked_at: new Date().toISOString(), updated_at: new Date().toISOString() }, { onConflict: 'workspace_id,provider' }).select('id'));
    if (id === 'n8n' && status === 'connected') {
      const secret = randomToken(24);
      await must(service().from('mk_webhooks').delete().eq('workspace_id', m.workspace.id).eq('url', existing?.config.url ?? config.url).select('id'));
      await must(service().from('mk_webhooks').insert({ workspace_id: m.workspace.id, url: config.url, events: [], secret_enc: seal(secret) }).select('id'));
    }
    await audit(m, `Connected ${service_.name}`, service_.slot, { status });
    refresh();
    if (status === 'error') throw new Refused(note);
    return note;
  });
}
export async function disconnectService(slot: string): Promise<Result> {
  return act('admin', async (m) => {
    const [gone] = await must<{ config: Record<string, string> }[]>(service().from('mk_connections').delete().eq('workspace_id', m.workspace.id).eq('provider', slot).select('config'));
    if (slot === 'n8n' && gone?.config.url) await must(service().from('mk_webhooks').delete().eq('workspace_id', m.workspace.id).eq('url', gone.config.url).select('id'));
    await audit(m, 'Disconnected a service', slot);
    refresh();
    return undefined;
  });
}
export async function syncShopAction(id: 'shopify' | 'woocommerce' | 'archive'): Promise<Result<string>> {
  return act('editor', async (m) => {
    if (id === 'archive') {
      if (!m.workspace.is_studio) throw new Refused('Only the studio’s own workspace has an artwork archive.');
      const [works, people] = [await rpc<number>('mk_sync_archive', { ws: m.workspace.id, p_site: siteUrl() }), await rpc<number>('mk_link_collectors', { ws: m.workspace.id })];
      refresh();
      return `${works} artworks and ${people} collectors are up to date.`;
    }
    const n = await syncShopNow(m.workspace.id, id);
    refresh();
    return `${n.products} products, ${n.contacts} customers and ${n.orders} orders are up to date.`;
  });
}
export async function importFeed(url: string, body?: string): Promise<Result<string>> {
  return act('editor', async (m) => {
    const text = body ?? (await safeFetch(url, { maxBytes: 20_000_000, timeoutMs: 30_000 })).body;
    let rows: Record<string, string>[];
    if (/^\s*</.test(text)) {
      if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Refused('This feed uses a document type, which is not accepted.');
      const xml = new XMLParser({ ignoreAttributes: true, removeNSPrefix: true, processEntities: true, parseTagValue: false }).parse(text) as { rss?: { channel?: { item?: unknown } }; feed?: { entry?: unknown } };
      const items = xml.rss?.channel?.item ?? xml.feed?.entry ?? [];
      rows = (Array.isArray(items) ? items : [items]).map((x) => Object.fromEntries(Object.entries(x as object).map(([k, v]) => [k, typeof v === 'object' ? '' : String(v)])));
    } else {
      const [head = [], ...lines] = parseCsv(text);
      rows = lines.map((line) => Object.fromEntries(head.map((h, i) => [h.trim().toLowerCase().replace(/\s+/g, '_'), line[i] ?? ''])));
    }
    const products = feedProducts(rows.slice(0, 20_000), m.workspace.currency);
    if (!products.length) throw new Refused('No products were found. The feed needs at least an id and a title for each product.');
    const n = await saveProducts(m.workspace.id, 'feed', products);
    refresh();
    return `${n} products are up to date.`;
  });
}

/* ── Domains ────────────────────────────────────────────────────────────────────────────────────────── */

const HOST = z.string().trim().toLowerCase().regex(/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/, 'Enter a domain such as example.com, without https://.');
export async function addDomain(hostname: string, kind: 'sending' | 'web'): Promise<Result<string>> {
  return act('admin', async (m) => {
    const host = parse(HOST, hostname);
    const row: Record<string, unknown> = { workspace_id: m.workspace.id, hostname: host, kind: parse(z.enum(['sending', 'web']), kind) };
    if (kind === 'sending') {
      const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'der' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
      Object.assign(row, { dkim_selector: `mk${new Date().getFullYear()}`, dkim_public: publicKey.toString('base64'), dkim_private_enc: seal(privateKey) });
    }
    const { data, error } = await service().from('mk_domains').insert(row).select('id').single();
    if (error) throw new Refused(error.code === '23505' ? 'You have already added this domain.' : error.message);
    await audit(m, 'Added a domain', host);
    refresh();
    return (data as { id: string }).id;
  });
}
export async function checkDomain(id: string): Promise<Result<boolean>> {
  return act('admin', async (m) => {
    const d = await must<{ hostname: string; kind: string; verify_token: string; dkim_selector: string | null; dkim_public: string | null } | null>(service().from('mk_domains').select('*').eq('id', parse(ID, id)).eq('workspace_id', m.workspace.id).maybeSingle());
    if (!d) throw new Refused('This domain is gone.');
    let verified: boolean;
    let checks: unknown;
    if (d.kind === 'sending') { const connection = await connectionFor(m.workspace.id, 'email'); const r = await checkSendingDomain(d, connection?.id ?? 'smtp'); verified = r.verified; checks = { records: r.checks }; }
    else { const r = await checkWebDomain(d, new URL(siteUrl()).hostname); verified = r.verified; checks = { found: r.found, proven: r.proven }; }
    // Whoever can publish the record now is the owner now, so an earlier proof by another workspace ends.
    if (verified) await must(service().from('mk_domains').update({ status: 'failed', checked_at: new Date().toISOString() }).eq('hostname', d.hostname).eq('kind', d.kind).eq('status', 'verified').neq('id', id).select('id'));
    await must(service().from('mk_domains').update({ status: verified ? 'verified' : 'failed', checks, checked_at: new Date().toISOString() }).eq('id', id).select('id'));
    refresh();
    return verified;
  });
}
export async function removeDomain(id: string): Promise<Result> {
  return act('admin', async (m) => { const [d] = await must<{ hostname: string }[]>(service().from('mk_domains').delete().eq('id', parse(ID, id)).eq('workspace_id', m.workspace.id).select('hostname')); await audit(m, 'Removed a domain', d?.hostname); refresh(); return undefined; });
}

/* ── Developer tools ────────────────────────────────────────────────────────────────────────────────── */

async function needApi(m: Marketing) { if (!(await rpc<Allowance>('mk_allowance', { ws: m.workspace.id })).features.api) throw new Refused('The API is not part of this plan.'); }
export async function createApiKey(name: string, scopes: string[], days: number | null): Promise<Result<string>> {
  return act('admin', async (m) => {
    await needApi(m);
    const wanted = parse(z.array(z.enum(Object.keys(SCOPES) as [string, ...string[]])).min(1, 'Choose at least one permission.'), scopes);
    const token = `mk_${randomToken(30)}`;
    await must(service().from('mk_api_keys').insert({ workspace_id: m.workspace.id, name: parse(z.string().trim().min(1, 'Give the key a name.').max(80), name), prefix: token.slice(0, 10), key_hash: sha256(token), scopes: wanted, expires_at: days ? new Date(Date.now() + days * 86400_000).toISOString() : null }).select('id'));
    await audit(m, 'Created an API key', name, { scopes: wanted });
    refresh();
    return token;
  });
}
export async function revokeApiKey(id: string): Promise<Result> {
  return act('admin', async (m) => { const [k] = await must<{ name: string }[]>(service().from('mk_api_keys').update({ revoked_at: new Date().toISOString() }).eq('id', parse(ID, id)).eq('workspace_id', m.workspace.id).select('name')); await audit(m, 'Revoked an API key', k?.name); refresh(); return undefined; });
}
export async function createWebhook(url: string, events: string[]): Promise<Result<string>> {
  return act('admin', async (m) => {
    await needApi(m);
    checkUrl(url);
    const secret = `whsec_${randomToken(24)}`;
    await must(service().from('mk_webhooks').insert({ workspace_id: m.workspace.id, url, events: parse(z.array(z.string().max(40)).max(30), events), secret_enc: seal(secret) }).select('id'));
    await audit(m, 'Added a webhook', url);
    refresh();
    return secret;
  });
}
export async function removeWebhook(id: string): Promise<Result> {
  return act('admin', async (m) => { await must(service().from('mk_webhooks').delete().eq('id', parse(ID, id)).eq('workspace_id', m.workspace.id).select('id')); await audit(m, 'Removed a webhook', id); refresh(); return undefined; });
}
export async function retryDelivery(id: string): Promise<Result> {
  return act('editor', async (m) => { await must(service().from('mk_webhook_deliveries').update({ status: 'queued', attempts: 0, next_at: new Date().toISOString() }).eq('id', parse(ID, id)).eq('workspace_id', m.workspace.id).eq('status', 'failed').select('id')); refresh(); return undefined; });
}
export async function createOauthApp(name: string, redirects: string[]): Promise<Result<{ clientId: string; secret: string }>> {
  return act('admin', async (m) => {
    await needApi(m);
    const uris = parse(z.array(z.url('Enter full addresses such as https://app.example.com/callback.').refine((u) => /^https:\/\//.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(u), 'Return addresses must start with https://.')).min(1, 'Add at least one return address.').max(10), redirects.map((x) => x.trim()).filter(Boolean));
    const clientId = `app_${randomToken(12)}`;
    const secret = `aps_${randomToken(30)}`;
    await must(service().from('mk_oauth_apps').insert({ workspace_id: m.workspace.id, name: parse(z.string().trim().min(1, 'Give the app a name.').max(80), name), client_id: clientId, secret_hash: sha256(secret), redirect_uris: uris }).select('id'));
    await audit(m, 'Created an app', name);
    refresh();
    return { clientId, secret };
  });
}
export async function removeOauthApp(id: string): Promise<Result> {
  return act('admin', async (m) => { await must(service().from('mk_oauth_apps').delete().eq('id', parse(ID, id)).eq('workspace_id', m.workspace.id).select('id')); await audit(m, 'Removed an app', id); refresh(); return undefined; });
}
/** The person said yes on the consent page: hand the app a code it can exchange once. */
export async function approveOauth(input: { client_id: string; redirect_uri: string; scope: string; state: string; code_challenge: string }): Promise<Result<string>> {
  return act('admin', async (m) => {
    await needApi(m);
    const app = await must<{ id: string; name: string; redirect_uris: string[] } | null>(service().from('mk_oauth_apps').select('id, name, redirect_uris').eq('client_id', input.client_id).maybeSingle());
    if (!app || !app.redirect_uris.includes(input.redirect_uri)) throw new Refused('This app or its return address is not registered.');
    const scopes = parse(z.array(z.enum(Object.keys(SCOPES) as [string, ...string[]])).min(1), [...new Set((input.scope || 'read').split(/[\s,]+/).filter(Boolean))]);
    const code = randomToken(30);
    await must(service().from('mk_oauth_codes').insert({ code_hash: sha256(code), app_id: app.id, workspace_id: m.workspace.id, redirect_uri: input.redirect_uri, scopes, challenge: input.code_challenge || null, expires_at: new Date(Date.now() + 600_000).toISOString() }).select('code_hash'));
    await audit(m, 'Gave an app access', app.name, { scopes });
    const back = new URL(input.redirect_uri);
    back.searchParams.set('code', code);
    if (input.state) back.searchParams.set('state', input.state);
    return back.href;
  });
}

/* ── Writing help ───────────────────────────────────────────────────────────────────────────────────── */

async function ai<T extends AiTask>(m: Marketing, task: T, input: Record<string, unknown>, voiceId?: string | null): Promise<AiResult<T>> {
  const a = await rpc<Allowance>('mk_allowance', { ws: m.workspace.id });
  if (!a.features.ai) throw new Refused('Writing help is not part of this plan.');
  const connection = await connectionFor(m.workspace.id, 'ai');
  if (!connection) throw new Refused('Connect an AI service under Integrations first.');
  if (!(await under(`ai:${m.workspace.id}`, 20))) throw new Refused('That is a lot at once. Wait a minute and try again.');
  const voices = await ask<(BrandVoice & { id: string; is_default: boolean })[]>(m.client.from('mk_brand_voices').select('*').eq('workspace_id', m.workspace.id));
  const result = await runAi(connection.id, connection.credentials, task, input, { voice: voices.find((v) => v.id === voiceId) ?? voices.find((v) => v.is_default) ?? null, business: m.workspace.name });
  await rpc('mk_charge', { ws: m.workspace.id, p_metric: 'ai', n: 1 });
  return result;
}
const brief = (x: string, max = 4000) => parse(z.string().trim().min(3, 'Say in a few words what it should be about.').max(max), x);
export async function aiEmail(about: string, voice?: string | null): Promise<Result<{ subject: string; preheader: string; design: Design }>> { return act('editor', async (m) => { const r = await ai(m, 'email', { brief: brief(about) }, voice); return { subject: r.subject, preheader: r.preheader, design: designFromAi(r, m.workspace.brand) }; }); }
export async function aiSubjects(email: string, voice?: string | null): Promise<Result<string[]>> { return act('editor', async (m) => (await ai(m, 'subjects', { email: brief(email, 20_000) }, voice)).subjects); }
export async function aiRewrite(text: string, instruction: string, voice?: string | null): Promise<Result<string>> { return act('editor', async (m) => (await ai(m, 'rewrite', { text: brief(text, 20_000), instruction: brief(instruction, 500) }, voice)).text); }
export async function aiPost(about: string, voice?: string | null): Promise<Result<string>> { return act('editor', async (m) => (await ai(m, 'post', { brief: brief(about) }, voice)).text); }
export async function aiPlan(goal: string, voice?: string | null): Promise<Result<AiResult<'plan'>>> {
  return act('editor', async (m) => {
    const figures = await ask<Record<string, unknown>>(m.client.rpc('mk_overview', { ws: m.workspace.id, p_from: new Date(Date.now() - 90 * 86400_000).toISOString(), p_to: new Date().toISOString() }));
    const { series: _series, ...summary } = figures;
    void _series;
    return ai(m, 'plan', { goal: brief(goal), figures_of_the_last_90_days: summary }, voice);
  });
}
export async function aiTranslate(language: string, input: { subject: string; preheader: string; design: Design | null }): Promise<Result<{ subject: string; preheader: string; design: Design | null }>> {
  return act('editor', async (m) => {
    const texts = [input.subject, input.preheader, ...(input.design ? collectTexts(input.design) : [])];
    const { texts: out } = await ai(m, 'translate', { language: parse(z.string().min(2).max(40), language), texts });
    if (out.length !== texts.length) throw new Refused('The translation came back incomplete. Try again.');
    return { subject: out[0], preheader: out[1], design: input.design ? replaceTexts(input.design, out.slice(2)) : null };
  });
}
export async function aiImage(prompt: string): Promise<Result<string>> {
  return act('editor', async (m) => {
    const connection = await connectionFor(m.workspace.id, 'ai');
    if (!connection?.credentials.image_model) throw new Refused('Your AI connection has no image model. Add one under Integrations.');
    if (!(await rpc<Allowance>('mk_allowance', { ws: m.workspace.id })).features.ai || !(await under(`ai:${m.workspace.id}`, 20))) throw new Refused('Not available right now.');
    const picture = await createImage(connection.credentials, brief(prompt, 1000));
    const row = await storeAsset(m, picture, 'image/png', `${prompt.slice(0, 60)}.png`);
    await rpc('mk_charge', { ws: m.workspace.id, p_metric: 'ai', n: 1 });
    refresh();
    return row.url;
  });
}

/* ── Files ──────────────────────────────────────────────────────────────────────────────────────────── */

const KINDS: Record<string, { ext: string; magic: (b: Buffer) => boolean }> = {
  'image/png': { ext: 'png', magic: (b) => b.subarray(0, 4).toString('hex') === '89504e47' }, 'image/jpeg': { ext: 'jpg', magic: (b) => b.subarray(0, 3).toString('hex') === 'ffd8ff' },
  'image/gif': { ext: 'gif', magic: (b) => b.subarray(0, 4).toString('latin1') === 'GIF8' }, 'image/webp': { ext: 'webp', magic: (b) => b.subarray(8, 12).toString('latin1') === 'WEBP' }, 'application/pdf': { ext: 'pdf', magic: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
};
async function storeAsset(m: Marketing, bytes: Buffer, mime: string, name: string, folder = '', size?: { width: number; height: number }): Promise<{ id: string; url: string }> {
  const kind = KINDS[mime];
  if (!kind || !kind.magic(bytes)) throw new Refused('Use a PNG, JPEG, GIF, WebP or PDF file.');
  if (bytes.length > 4_000_000) throw new Refused('Files can be up to 4 MB. Make the picture smaller first: emails load faster too.');
  const path = `${m.workspace.id}/${randomUUID()}.${kind.ext}`;
  const { error } = await m.client.storage.from('marketing-assets').upload(path, bytes, { contentType: mime, cacheControl: '31536000' });
  if (error) throw new Refused(error.message);
  const url = m.client.storage.from('marketing-assets').getPublicUrl(path).data.publicUrl;
  const [row] = await ask<{ id: string }[]>(m.client.from('mk_assets').insert({ workspace_id: m.workspace.id, name: name.slice(0, 200), folder: folder.slice(0, 80), url, path, mime, bytes: bytes.length, ...size }).select('id'));
  return { id: row.id, url };
}
export async function uploadAsset(data: FormData): Promise<Result<{ id: string; url: string }>> {
  return act('editor', async (m) => {
    const file = data.get('file');
    if (!(file instanceof File) || !file.size) throw new Refused('Choose a file.');
    const width = Number(data.get('width')) || 0;
    const height = Number(data.get('height')) || 0;
    const row = await storeAsset(m, Buffer.from(await file.arrayBuffer()), file.type, file.name, String(data.get('folder') ?? ''), width && height ? { width, height } : undefined);
    refresh();
    return row;
  });
}

/* ── Social and advertising ─────────────────────────────────────────────────────────────────────────── */

export async function publishNow(id: string): Promise<Result<{ status: string; results: Record<string, { id?: string; error?: string }> }>> {
  return act('editor', async (m) => {
    const rows = await must<unknown[]>(service().from('mk_social_posts').update({ status: 'scheduled', schedule_at: new Date().toISOString() }).eq('id', parse(ID, id)).eq('workspace_id', m.workspace.id).in('status', ['draft', 'scheduled', 'failed', 'partial']).select('id'));
    if (!rows.length) throw new Refused('This post was already published.');
    await publishDuePosts();
    await audit(m, 'Published a social post', id);
    refresh();
    return must(service().from('mk_social_posts').select('status, results').eq('id', id).single());
  });
}
export async function saveAdAudience(name: string, segmentId: string): Promise<Result> {
  return act('admin', async (m) => {
    const [segment] = await ask<unknown[]>(m.client.from('mk_segments').select('id').eq('id', parse(ID, segmentId)).eq('workspace_id', m.workspace.id));
    if (!segment) throw new Refused('Choose a segment.');
    const row = await must<{ id: string; workspace_id: string; name: string; segment_id: string; remote_id: string | null }>(service().from('mk_ad_audiences').insert({ workspace_id: m.workspace.id, provider: 'meta', name: parse(z.string().trim().min(1, 'Give the audience a name.').max(100), name), segment_id: segmentId }).select('*').single());
    await syncAudience(row);
    await audit(m, 'Created an advertising audience', name);
    refresh();
    return undefined;
  });
}
export async function resyncAdAudience(id: string, remove = false): Promise<Result> {
  return act('admin', async (m) => {
    const row = await must<{ id: string; workspace_id: string; name: string; segment_id: string; remote_id: string | null } | null>(service().from('mk_ad_audiences').select('*').eq('id', parse(ID, id)).eq('workspace_id', m.workspace.id).maybeSingle());
    if (!row) throw new Refused('This audience is gone.');
    if (remove) await must(service().from('mk_ad_audiences').delete().eq('id', id).select('id')); else await syncAudience(row);
    refresh();
    return undefined;
  });
}

/* ── Billing ────────────────────────────────────────────────────────────────────────────────────────── */

const billing = (m: Marketing) => must<{ stripe_customer_id: string | null; stripe_subscription_id: string | null; status: string } | null>(service().from('mk_subscriptions').select('*').eq('workspace_id', m.workspace.id).maybeSingle());
export async function startCheckout(what: { plan?: string; credits?: string }): Promise<Result<string>> {
  return act('owner', async (m) => {
    const back = `${siteUrl()}/studio/marketing/billing`;
    const sub = await billing(m);
    const common = { workspaceId: m.workspace.id, customerId: sub?.stripe_customer_id, email: m.user.email ?? '', back };
    if (what.credits) { const pack = CREDIT_PACKS.find((p) => p.id === what.credits); if (!pack) throw new Refused('Unknown credit pack.'); return creditCheckout({ ...common, pack }); }
    if (m.workspace.is_studio) throw new Refused('The studio’s own workspace has no limits and no bill.');
    if (sub?.stripe_subscription_id && ['active', 'trialing', 'past_due'].includes(sub.status)) return billingPortal(sub.stripe_customer_id!, back); // changing plans happens there, so nobody pays twice
    const plan = await must<{ id: string; stripe_price_id: string | null } | null>(service().from('mk_plans').select('id, stripe_price_id').eq('id', what.plan ?? '').eq('is_public', true).maybeSingle());
    if (!plan?.stripe_price_id) throw new Refused('This plan has no Stripe price yet. The operator can add one under Platform.');
    return planCheckout({ ...common, priceId: plan.stripe_price_id, planId: plan.id });
  });
}
export async function openBillingPortal(): Promise<Result<string>> {
  return act('owner', async (m) => { const sub = await billing(m); if (!sub?.stripe_customer_id) throw new Refused('There is no bill yet.'); return billingPortal(sub.stripe_customer_id, `${siteUrl()}/studio/marketing/billing`); });
}

/* ── Platform operator ──────────────────────────────────────────────────────────────────────────────── */

const operate = <T>(work: (m: Marketing) => Promise<T>) => act('viewer', async (m) => { if (!m.operator) throw new Refused('Only the platform operator can do that.'); return work(m); });
export async function setWorkspaceStatus(id: string, status: 'active' | 'suspended', reason = ''): Promise<Result> {
  return operate(async (m) => {
    const rows = await must<{ name: string }[]>(service().from('mk_workspaces').update({ status: parse(z.enum(['active', 'suspended']), status), suspended_reason: status === 'suspended' ? reason.slice(0, 300) || 'Suspended by the operator' : null }).eq('id', parse(ID, id)).eq('is_studio', false).select('name'));
    if (!rows.length) throw new Refused('The studio’s own workspace cannot be suspended.');
    await service().from('mk_audit_log').insert({ workspace_id: id, actor_email: m.user.email, action: status === 'suspended' ? 'Suspended by the operator' : 'Reopened by the operator', target: rows[0].name });
    refresh();
    return undefined;
  });
}
export async function setPlan(workspaceId: string, planId: string): Promise<Result> {
  return operate(async (m) => { await must(service().from('mk_workspaces').update({ plan_id: parse(z.string().max(40), planId) }).eq('id', parse(ID, workspaceId)).select('id')); await service().from('mk_audit_log').insert({ workspace_id: workspaceId, actor_email: m.user.email, action: 'Plan changed by the operator', target: planId }); refresh(); return undefined; });
}
export async function grantCredits(workspaceId: string, amount: number): Promise<Result> {
  return operate(async (m) => { await must(service().from('mk_credits').insert({ workspace_id: parse(ID, workspaceId), amount: parse(z.number().int().min(-1_000_000).max(1_000_000).refine((n) => n !== 0, 'Enter a number.'), amount), reason: `Granted by ${m.user.email}` }).select('id')); refresh(); return undefined; });
}
export async function savePlan(id: string, values: { price_cents?: number; stripe_price_id?: string; contact_limit?: number | null; monthly_emails?: number | null; member_limit?: number | null }): Promise<Result> {
  return operate(async () => {
    const limit = z.number().int().min(0).max(1_000_000_000).nullable();
    const row = parse(z.object({ price_cents: z.number().int().min(0).max(10_000_000), stripe_price_id: z.union([z.literal('').transform(() => null), z.string().regex(/^price_\w+$/, 'Stripe price IDs start with price_.')]), contact_limit: limit, monthly_emails: limit, member_limit: limit }).partial() as z.ZodType<Record<string, unknown>>, values);
    await must(service().from('mk_plans').update(row).eq('id', id).select('id'));
    refresh();
    return undefined;
  });
}
export async function runWorkerNow(): Promise<Result<string>> {
  return operate(async () => { const r = await tick(20_000); refresh(); return `${r.sent} sent, ${r.failed} failed, ${r.runs} journey steps, ${r.events} events${r.errors.length + r.problems.length ? `. Problems: ${[...r.errors, ...r.problems].join('; ')}` : ''}.`; });
}
export async function allowanceLeft(): Promise<Result<number | null>> { return act('viewer', async (m) => emailsLeft(await rpc<Allowance>('mk_allowance', { ws: m.workspace.id }))); }

/** The platform's owner can offer one of their templates to every workspace. */
export async function shareTemplate(id: string): Promise<Result> {
  return act('editor', async (m) => {
    if (!m.operator) throw new Refused('Only the platform’s owner can add to the marketplace.');
    const [t] = await ask<{ name: string; category: string; description: string | null; kind: string; design: unknown; html: string | null; workspace_id: string }[]>(m.client.from('mk_templates').select('name, category, description, kind, design, html, workspace_id').eq('id', parse(ID, id)).eq('workspace_id', m.workspace.id));
    if (!t) throw new Refused('This template is gone.');
    await must(service().from('mk_templates').insert({ ...t, workspace_id: null }).select('id'));
    await audit(m, 'Shared a template with every workspace', t.name);
    refresh();
    return undefined;
  });
}
export async function unshareTemplate(id: string): Promise<Result> {
  return act('editor', async (m) => {
    if (!m.operator) throw new Refused('Only the platform’s owner can change the marketplace.');
    await must(service().from('mk_templates').delete().eq('id', parse(ID, id)).is('workspace_id', null).select('id'));
    refresh();
    return undefined;
  });
}
