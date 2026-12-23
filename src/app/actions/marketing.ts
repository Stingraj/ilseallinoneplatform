'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { checkCampaign } from '@/lib/marketing/campaigns';
import { act, ask, audit, Refused, WORKSPACE_COOKIE, type Marketing, type Result } from '@/lib/marketing/context';
import { must, rpc, service } from '@/lib/marketing/db';
import { newId } from '@/lib/marketing/design';
import { flatten, journeyProblems } from '@/lib/marketing/engine/automation';
import { campaignContent, compose, stepContent } from '@/lib/marketing/engine/compose';
import { deliverNow, queueMessage } from '@/lib/marketing/engine/send';
import { renderForm, renderPage, FORM_CSS } from '@/lib/marketing/render';
import { ROWS, type RowTable } from '@/lib/marketing/rows';
import { cleanHtml } from '@/lib/marketing/sanitize';
import { nextRssRun } from '@/lib/marketing/rss';
import { kick, under } from '@/lib/marketing/public';
import type { Audience, Automation, Campaign, Contact, Design, FormContent, FormField, MkForm, RssSettings, RuleGroup, Step } from '@/lib/marketing/types';

const ID = z.uuid();
const refresh = () => revalidatePath('/studio/marketing', 'layout');
const issue = (error: z.ZodError) => new Refused(error.issues[0]?.message.startsWith('Invalid') || error.issues[0]?.message.startsWith('Too') ? `${error.issues[0].path.join(' › ')}: ${error.issues[0].message}` : error.issues[0]?.message ?? 'Some values are not right.');

export async function switchWorkspace(id: string): Promise<void> {
  // Only a preference: which workspaces a person may open is decided from their memberships on every request.
  (await cookies()).set(WORKSPACE_COOKIE, ID.parse(id), { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 31_536_000, secure: process.env.NODE_ENV === 'production' });
  refresh();
}

/* ── Rows ───────────────────────────────────────────────────────────────────────────────────────────── */

export async function saveRow(table: RowTable, id: string | null, values: Record<string, unknown>): Promise<Result<{ id: string }>> {
  return act('editor', async (m) => {
    const schema = ROWS[table];
    if (!schema) throw new Refused('Unknown kind of record.');
    const parsed = schema.safeParse(values);
    if (!parsed.success) throw issue(parsed.error);
    const row = { ...parsed.data } as Record<string, unknown>;
    if (['campaigns', 'templates', 'segments', 'automations', 'forms', 'pages', 'social_posts', 'products'].includes(table)) row.updated_at = new Date().toISOString();
    if (table === 'automations' && id && row.steps) {
      const [current] = await ask<{ status: string; trigger: Automation['trigger'] }[]>(m.client.from('mk_automations').select('status, trigger').eq('id', id));
      const problems = current?.status === 'active' ? journeyProblems((row.trigger as Automation['trigger']) ?? current.trigger, row.steps as Step[]) : [];
      if (problems.length) throw new Refused(`This journey is running, so it must stay complete. ${problems[0].text}`);
    }
    if (table === 'segments' && row.rules) await countRules(m.workspace.id, row.rules as RuleGroup);
    if (table === 'brand_voices' && row.is_default) await ask(m.client.from('mk_brand_voices').update({ is_default: false }).eq('workspace_id', m.workspace.id).eq('is_default', true).select('id'));
    const query = id ? m.client.from(`mk_${table}`).update(row).eq('id', ID.parse(id)).eq('workspace_id', m.workspace.id) : m.client.from(`mk_${table}`).insert({ ...row, workspace_id: m.workspace.id });
    const saved = await ask<{ id: string }[]>(query.select('id'));
    if (!saved.length) throw new Refused('It was not found, or it can no longer be changed.');
    refresh();
    return { id: saved[0].id };
  });
}
export async function deleteRow(table: RowTable, id: string): Promise<Result> {
  return act('editor', async (m) => {
    if (!ROWS[table]) throw new Refused('Unknown kind of record.');
    if (table === 'campaigns') {
      const [row] = await ask<{ status: string }[]>(m.client.from('mk_campaigns').select('status').eq('id', ID.parse(id)));
      if (row && row.status !== 'draft') throw new Refused('Only drafts can be deleted. Archive this campaign instead, so its results stay.');
    }
    if (table === 'automations') {
      const [row] = await ask<{ status: string }[]>(m.client.from('mk_automations').select('status').eq('id', ID.parse(id)));
      if (row?.status === 'active') throw new Refused('Pause this journey before you delete it.');
    }
    if (table === 'assets') {
      const [row] = await ask<{ path: string | null }[]>(m.client.from('mk_assets').select('path').eq('id', ID.parse(id)));
      if (row?.path) await m.client.storage.from('marketing-assets').remove([row.path]);
    }
    const gone = await ask<unknown[]>(m.client.from(`mk_${table}`).delete().eq('id', ID.parse(id)).eq('workspace_id', m.workspace.id).select('id'));
    if (!gone.length) throw new Refused('It was already gone.');
    await audit(m, `Deleted from ${table.replace('_', ' ')}`, id);
    refresh();
    return undefined;
  });
}
/** New ids for every step, so two journeys never share one. */
const freshSteps = (steps: Step[]): Step[] => steps.map((s) => ({ ...s, id: newId(), ...(s.yes ? { yes: freshSteps(s.yes) } : {}), ...(s.no ? { no: freshSteps(s.no) } : {}) }));

export async function duplicateRow(table: 'campaigns' | 'automations' | 'forms' | 'pages' | 'templates' | 'segments', id: string): Promise<Result<{ id: string }>> {
  return act('editor', async (m) => {
    const keep: Record<typeof table, string> = {
      campaigns: 'name, channel, kind, audience, subject, preheader, from_name, from_email, reply_to, design, html, body, link_url, translations, ab, rss, delivery, track_opens, track_clicks, utm, show_in_archive',
      automations: 'name, trigger, steps, reentry, exit_rules', forms: 'name, kind, fields, content, settings, variant', pages: 'name, slug, kind, design, variant, seo', templates: 'name, category, description, kind, design, html', segments: 'name, description, rules',
    };
    if (!keep[table]) throw new Refused('Unknown kind of record.');
    const [row] = await ask<Record<string, unknown>[]>(m.client.from(`mk_${table}`).select(keep[table]).eq('id', ID.parse(id)));
    if (!row) throw new Refused('It was not found.');
    if (table === 'automations') row.steps = freshSteps(row.steps as Step[]);
    if (table === 'pages') row.slug = `${String(row.slug).slice(0, 70)}-${Math.random().toString(36).slice(2, 6)}`;
    if (table === 'campaigns' && row.ab) delete (row.ab as Record<string, unknown>).winner;
    const [made] = await ask<{ id: string }[]>(m.client.from(`mk_${table}`).insert({ ...row, name: `${row.name} (copy)`.slice(0, 200), workspace_id: m.workspace.id }).select('id'));
    refresh();
    return made;
  });
}

/* ── Campaigns ──────────────────────────────────────────────────────────────────────────────────────── */

async function own<T>(m: Pick<Marketing, 'client' | 'workspace'>, table: string, id: string): Promise<T> {
  const [row] = await ask<(T & { workspace_id: string })[]>(m.client.from(table).select('*').eq('id', ID.parse(id)));
  if (!row || row.workspace_id !== m.workspace.id) throw new Refused('It was not found in this workspace.');
  return row;
}

export async function countAudience(audience: Audience, channel: string): Promise<Result<number>> {
  return act('viewer', async (m) => ask<number>(m.client.rpc('mk_audience_count', { ws: m.workspace.id, a: audience, p_channel: channel })));
}
export async function campaignProblems(id: string): Promise<Result<string[]>> {
  return act('viewer', async (m) => { await own(m, 'mk_campaigns', id); return checkCampaign(id); });
}

export async function launchCampaign(id: string, scheduleAt: string | null): Promise<Result<{ status: string; queued?: number }>> {
  return act('editor', async (m) => {
    const campaign = await own<Campaign>(m, 'mk_campaigns', id);
    if (campaign.status !== 'draft') throw new Refused(`This campaign is already ${campaign.status}.`);
    const problems = await checkCampaign(id);
    if (problems.length) throw new Refused(problems.join(' '));
    let result: { status: string; queued?: number };
    if (campaign.kind === 'rss') {
      const next = nextRssRun(campaign.rss as RssSettings, m.workspace.timezone);
      await must(service().from('mk_campaigns').update({ status: 'scheduled', schedule_at: next.toISOString() }).eq('id', id).eq('status', 'draft').select('id'));
      result = { status: 'scheduled' };
    } else if (scheduleAt) {
      const at = new Date(scheduleAt);
      if (Number.isNaN(at.getTime()) || at.getTime() < Date.now() - 60_000) throw new Refused('Choose a time in the future.');
      await must(service().from('mk_campaigns').update({ status: 'scheduled', schedule_at: at.toISOString() }).eq('id', id).eq('status', 'draft').select('id'));
      result = { status: 'scheduled' };
    } else {
      const sent = await rpc<{ queued?: number; error?: string }>('mk_enqueue_campaign', { p_campaign: id });
      if (sent.error) throw new Refused(sent.error);
      result = { status: 'sending', queued: sent.queued };
      kick();
    }
    await audit(m, scheduleAt ? 'Scheduled a campaign' : 'Sent a campaign', campaign.name, result);
    refresh();
    return result;
  });
}

/** Pause, resume, stop, or take a scheduled campaign back to a draft. */
export async function steerCampaign(id: string, to: 'draft' | 'paused' | 'sending' | 'cancelled'): Promise<Result> {
  return act('editor', async (m) => {
    const campaign = await own<Campaign>(m, 'mk_campaigns', id);
    const from: Record<typeof to, Campaign['status'][]> = { draft: ['scheduled'], paused: ['sending', 'testing'], sending: ['paused'], cancelled: ['sending', 'testing', 'paused'] };
    if (!from[to]?.includes(campaign.status)) throw new Refused(`That is not possible while the campaign is ${campaign.status}.`);
    const back = to === 'sending' && campaign.kind === 'ab' && !campaign.ab?.winner ? 'testing' : to;
    await must(service().from('mk_campaigns').update({ status: back, ...(to === 'draft' ? { schedule_at: null } : {}), ...(to === 'cancelled' ? { finished_at: new Date().toISOString() } : {}) }).eq('id', id).eq('status', campaign.status).select('id'));
    if (to === 'cancelled') await must(service().from('mk_messages').update({ status: 'cancelled' }).eq('campaign_id', id).in('status', ['queued', 'held']).select('id'));
    await audit(m, { draft: 'Took back a scheduled campaign', paused: 'Paused a campaign', sending: 'Resumed a campaign', cancelled: 'Stopped a campaign' }[to], campaign.name);
    if (to === 'sending') kick();
    refresh();
    return undefined;
  });
}
export async function archiveCampaign(id: string, archived: boolean): Promise<Result> {
  return act('editor', async (m) => {
    await own(m, 'mk_campaigns', id);
    await must(service().from('mk_campaigns').update({ archived_at: archived ? new Date().toISOString() : null }).eq('id', id).select('id'));
    refresh();
    return undefined;
  });
}
export async function chooseWinner(id: string, variant: string): Promise<Result<string>> {
  return act('editor', async (m) => { const c = await own<Campaign>(m, 'mk_campaigns', id); if (!c.ab?.variants.some((v) => v.key === variant)) throw new Refused('Unknown version.'); const winner = await rpc<string>('mk_release_winner', { p_campaign: id, p_winner: variant }); kick(); refresh(); return winner; });
}

export interface PreviewInput { design?: Design | null; html?: string | null; subject?: string; preheader?: string; body?: string; contactId?: string | null; campaign?: Partial<Campaign>; variant?: string | null; language?: string | null; step?: Step }
async function previewParts(m: Marketing, input: PreviewInput) {
  const contact = input.contactId ? await own<Contact>(m, 'mk_contacts', input.contactId) : null;
  const sample = contact ?? { first_name: 'Alex', last_name: 'Morgan', email: 'alex@example.com', tags: [], fields: {}, language: input.language ?? null };
  const c = input.campaign;
  const content = input.step ? stepContent(input.step, m.workspace, 'preview') : campaignContent({ subject: '', preheader: '', design: null, html: null, body: '', translations: {}, ab: null, rss: null, channel: 'email', name: '', track_opens: true, track_clicks: true, utm: false, ...c, ...(input.design !== undefined ? { design: input.design } : {}), ...(input.html !== undefined ? { html: input.html } : {}), ...(input.subject !== undefined ? { subject: input.subject } : {}), ...(input.preheader !== undefined ? { preheader: input.preheader } : {}), ...(input.body !== undefined ? { body: input.body } : {}) } as Campaign, m.workspace, input.variant ?? null, input.language ?? (contact as Contact | null)?.language ?? null);
  if (input.campaign?.kind === 'rss' && !content.feed) content.feed = [{ title: 'The title of your newest post', link: 'https://example.com/post', summary: 'The first lines of the post appear here.', guid: '1' }, { title: 'An earlier post', link: 'https://example.com/earlier', summary: 'And so on, for every post since the last edition.', guid: '2' }];
  return { content, contact: sample as Partial<Contact> };
}
const SAMPLE = { event: { url: 'https://example.com/cart', total: 120, currency: 'USD', items: [{ title: 'Example item', quantity: 1, price: 120 }] } };
export async function previewEmail(input: PreviewInput): Promise<Result<{ html: string; text: string; subject: string; body: string }>> {
  return act('viewer', async (m) => {
    const { content, contact } = await previewParts(m, input);
    const { html, text, subject, body } = await compose({ workspace: m.workspace, content, contact, context: SAMPLE });
    return { html, text, subject, body };
  });
}
export async function sendTest(to: string, channel: 'email' | 'sms' | 'whatsapp', input: PreviewInput): Promise<Result<string>> {
  return act('editor', async (m) => {
    const addresses = to.split(/[\s,;]+/).filter(Boolean).slice(0, 5).map((x) => x.toLowerCase());
    if (!addresses.length || (channel === 'email' && addresses.some((x) => !z.email().safeParse(x).success))) throw new Refused('Enter an email address.');
    if (m.workspace.status !== 'active') throw new Refused(`This workspace is ${m.workspace.status}.`);
    if (!(await under(`test:${m.workspace.id}`, 20)) || !(await under(`test-day:${m.workspace.id}`, 200, 1440))) throw new Refused('That is a lot of tests. Wait a while and try again.');
    // Tests are free, so they are for the team. A few may go to somebody else, for example a client who wants to see the draft.
    const team = new Set((await must<{ email: string }[]>(service().from('mk_members').select('email').eq('workspace_id', m.workspace.id))).map((x) => x.email.toLowerCase()));
    for (const address of addresses) if (!team.has(address) && !(await under(`test-out:${m.workspace.id}`, 25, 1440))) throw new Refused('Today’s 25 tests to people outside your team are used up. Send it to a team member, or use a real campaign.');
    const { content, contact } = await previewParts(m, input);
    const notes: string[] = [];
    for (const address of addresses) {
      // The test message carries its finished words, so it looks right even when the campaign changes a moment later.
      const ready = await compose({ workspace: m.workspace, content, contact, context: SAMPLE });
      const id = await queueMessage({ workspaceId: m.workspace.id, to: address, kind: 'test', channel, payload: { subject: ready.subject, html: ready.html || undefined, body: ready.body, from_name: content.from_name, from_email: content.from_email, reply_to: content.reply_to } });
      const result = await deliverNow(id);
      if (result.status !== 'sent') throw new Refused(result.error ?? 'The test could not be sent.');
      notes.push(result.provider === 'test' ? `Practice mode: the test for ${address} was prepared, not sent.` : `Test sent to ${address}.`);
    }
    return notes.join(' ');
  });
}

/* ── Journeys ───────────────────────────────────────────────────────────────────────────────────────── */

export async function setJourney(id: string, status: 'active' | 'paused'): Promise<Result> {
  return act('editor', async (m) => {
    const journey = await own<Automation>(m, 'mk_automations', id);
    if (status === 'active') {
      const [{ features }] = await must<{ features: Record<string, boolean> }[]>(service().from('mk_plans').select('features').eq('id', m.workspace.plan_id));
      if (!features.automations) throw new Refused('Journeys are not part of this plan.');
      const problems = journeyProblems(journey.trigger, journey.steps);
      if (problems.length) throw new Refused(problems[0].text);
      if (flatten(journey.steps).some((s) => s.type === 'email') && !m.workspace.postal_address?.trim()) throw new Refused('Add your postal address under Settings: every marketing email must show it.');
    }
    await must(service().from('mk_automations').update({ status, error: null, updated_at: new Date().toISOString() }).eq('id', id).select('id'));
    await audit(m, status === 'active' ? 'Switched on a journey' : 'Paused a journey', journey.name);
    kick();
    refresh();
    return undefined;
  });
}
export async function addToJourney(id: string, contactId: string): Promise<Result<boolean>> {
  return act('editor', async (m) => {
    const journey = await own<Automation>(m, 'mk_automations', id);
    if (journey.status !== 'active') throw new Refused('Switch the journey on first.');
    await own(m, 'mk_contacts', contactId);
    const added = await rpc<boolean>('mk_enter', { p_automation: id, p_contact: contactId, p_key: '', p_context: { event: { type: 'manual' } } });
    kick();
    refresh();
    return added;
  });
}

/* ── Segments ───────────────────────────────────────────────────────────────────────────────────────── */

async function countRules(workspaceId: string, rules: RuleGroup): Promise<number> {
  const { data, error } = await service().rpc('mk_segment_count', { ws: workspaceId, rules });
  if (error) throw new Refused(/invalid input syntax for type uuid/.test(error.message) ? 'Choose a value in every rule.' : error.message);
  return data as number;
}
export async function previewSegment(rules: RuleGroup): Promise<Result<{ count: number; people: Pick<Contact, 'id' | 'email' | 'first_name' | 'last_name' | 'status'>[] }>> {
  return act('viewer', async (m) => {
    const [count, people] = await Promise.all([ask<number>(m.client.rpc('mk_segment_count', { ws: m.workspace.id, rules })), ask<Contact[]>(m.client.rpc('mk_segment_contacts', { ws: m.workspace.id, rules, p_limit: 8, p_offset: 0 }))]);
    return { count, people: people.map(({ id, email, first_name, last_name, status }) => ({ id, email, first_name, last_name, status })) };
  });
}

/* ── Forms and pages ────────────────────────────────────────────────────────────────────────────────── */

export async function previewForm(form: Pick<MkForm, 'slug' | 'kind'> & { fields: FormField[]; content: FormContent }): Promise<Result<string>> {
  return act('viewer', async () => {
    const c = form.content;
    const colour = (v: string | undefined, d: string) => (/^#[0-9a-f]{3,8}$/i.test(v ?? '') ? v : d);
    return `<!DOCTYPE html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;background:${colour(c.surface, '#ffffff')};color:${colour(c.color, '#1f2328')};font:17px/1.55 Georgia,serif;padding:28px}${FORM_CSS}</style>${renderForm(form, c, { action: '#' })}`;
  });
}
export async function previewPage(design: Design, title: string): Promise<Result<string>> {
  return act('viewer', async (m) => {
    const ids = [...new Set(JSON.stringify(design).match(/"form_id":"([0-9a-f-]{36})"/g)?.map((x) => x.slice(11, 47)) ?? [])];
    const forms = ids.length ? await ask<MkForm[]>(m.client.from('mk_forms').select('*').in('id', ids)) : [];
    const products = await ask<import('@/lib/marketing/types').Product[]>(m.client.from('mk_products').select('*').eq('workspace_id', m.workspace.id).eq('in_stock', true).limit(6));
    return renderPage(design, { sanitize: cleanHtml, site: '', title, recommendations: products, values: { company: m.workspace.name, year: String(new Date().getFullYear()) }, forms: Object.fromEntries(forms.map((f) => [f.id, renderForm(f, f.content, { action: '#' })])) });
  });
}
