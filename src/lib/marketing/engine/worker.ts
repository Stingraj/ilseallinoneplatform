import { callPainters, remindOwners } from '../../app/notify.ts';
import { keepBooks } from '../../invoices/remind.ts';
import { randomUUID } from 'node:crypto';
import { connectionFor } from '../connections.ts';
import { inParallel, must, rpc, service, lasting } from '../db.ts';
import { syncMetaAudience, publishPost } from '../providers/social.ts';
import { newItems, nextLocal, nextRssRun, parseFeed, zoneOrUtc } from '../rss.ts';
import { sha256, signWebhook, unseal } from '../tokens.ts';
import { safeFetch } from '../url-guard.ts';
import type { Automation, Campaign, Contact, Message, RssSettings, RuleGroup, Run, Step, Workspace } from '../types.ts';
import { contactValues, mergeTags } from '../merge.ts';
import { branchStart, findStep, stepAfter, triggerMatches, waitMs, wakes, type JourneyEvent, type Waiting } from './automation.ts';
import { Batch, deliverAll, queueMessage } from './send.ts';

/**
 * One turn of the background worker. Everything it picks up is locked in the database ("skip locked"), so several
 * workers can run at once and a crashed one is taken over after five minutes.
 */
export interface TickReport { events: number; runs: number; campaigns: number; sent: number; failed: number; webhooks: number; posts: number; /** The engine itself failed at something. */ errors: string[]; /** Something of one customer is broken; everyone else was served. */ problems: string[]; ms: number }

interface EventRow extends JourneyEvent { id: number; workspace_id: string; contact_id: string | null; message_id: string | null; created_at: string; data: Record<string, unknown> }

type Each = (name: string, id: string, work: () => Promise<void>, failed?: (reason: string) => PromiseLike<unknown>) => Promise<void>;

export async function tick(budgetMs = 45_000): Promise<TickReport> {
  const started = Date.now();
  const report: TickReport = { events: 0, runs: 0, campaigns: 0, sent: 0, failed: 0, webhooks: 0, posts: 0, errors: [], problems: [], ms: 0 };
  const left = () => budgetMs - (Date.now() - started);
  const guard = async (name: string, work: () => Promise<void>) => {
    try { await work(); } catch (error) { report.errors.push(`${name}: ${error instanceof Error ? error.message : String(error)}`.slice(0, 300)); }
  };

  /** One row of one customer going wrong is noted, and the work goes on with the next row. */
  const each: Each = async (name, id, work, failed) => {
    try { await work(); } catch (error) {
      const text = (error instanceof Error ? error.message : String(error)).slice(0, 300);
      // Out of reach is our problem; data that can never work is the customer's.
      (lasting(error) ? report.problems : report.errors).push(`${name} ${id}: ${text}`);
      if (failed && lasting(error)) try { await failed(text); } catch { /* it is in the report already */ }
    }
  };

  await guard('campaigns', async () => { report.campaigns += await startDueCampaigns(each); });
  await guard('feeds', async () => { report.campaigns += await runFeeds(each); });
  await guard('triggers', async () => { await rpc('mk_sweep_triggers'); });

  for (let busy = true; busy && left() > 3000;) {
    busy = false;
    await guard('events', async () => { const n = await processEvents(each); report.events += n; busy ||= n > 0; });
    await guard('journeys', async () => { const n = await processRuns(); report.runs += n; busy ||= n > 0; });
    await guard('messages', async () => { const r = await sendDue(left, each); report.sent += r.sent; report.failed += r.failed; busy ||= r.sent > 0; });
    await guard('webhooks', async () => { const n = await deliverWebhooks(); report.webhooks += n; busy ||= n > 0; });
    if (report.errors.length + report.problems.length > 200) break;
  }
  await guard('finish', async () => { await rpc('mk_finish_campaigns'); });
  await guard('phone', async () => { await remindOwners(); });
  await guard('painting', async () => { await callPainters(); });
  await guard('invoices', async () => { if (left() > 8000) report.problems.push(...(await keepBooks(new Date(), () => left() > 8000)).problems); });
  await guard('social', async () => { report.posts = await publishDuePosts(); });
  await guard('upkeep', async () => { if (left() > 5000) await upkeep(each); });

  report.ms = Date.now() - started;
  report.errors = report.errors.slice(0, 50);
  report.problems = report.problems.slice(0, 50);
  await service().from('mk_heartbeat').upsert({ id: 'worker', ran_at: new Date().toISOString(), detail: report });
  if (report.errors.length) console.error('Marketing worker', report.errors);
  if (report.problems.length) console.warn('Marketing worker, problems of single customers', report.problems);
  return report;
}

/* ── Campaigns ──────────────────────────────────────────────────────────────────────────────────────── */

async function startDueCampaigns(each: Each): Promise<number> {
  const now = new Date().toISOString();
  const due = await must<{ id: string; status: string }[]>(service().from('mk_campaigns').select('id, status').in('status', ['scheduled', 'testing']).neq('kind', 'rss').lte('schedule_at', now).limit(50));
  for (const c of due) {
    // A campaign that cannot start goes back to its author with the reason. Left where it is, it would be first in line again every minute.
    const back = (error: string) => service().from('mk_campaigns').update(c.status === 'testing' ? { status: 'paused', error } : { status: 'draft', schedule_at: null, error }).eq('id', c.id).eq('status', c.status);
    await each('campaign', c.id, async () => { await (c.status === 'testing' ? rpc('mk_release_winner', { p_campaign: c.id }) : rpc('mk_enqueue_campaign', { p_campaign: c.id })); }, back);
  }
  return due.length;
}

/** RSS campaigns: when new posts exist, a normal campaign is created from them and sent. */
async function runFeeds(each: Each): Promise<number> {
  const due = await must<Campaign[]>(service().from('mk_campaigns').select('*').eq('kind', 'rss').eq('status', 'scheduled').lte('schedule_at', new Date().toISOString()).limit(20));
  let made = 0;
  for (const feed of due) await each('feed', feed.id, async () => {
    const settings = feed.rss as RssSettings | null;
    if (!settings?.url) throw new Error('Add the address of the feed.');
    const workspace = await must<Workspace>(service().from('mk_workspaces').select('*').eq('id', feed.workspace_id).single());
    const next = nextRssRun(settings, workspace.timezone);
    // Moving the clock first means a second worker cannot send the same edition again.
    const mine = await must<{ id: string }[]>(service().from('mk_campaigns').update({ schedule_at: next.toISOString(), updated_at: new Date().toISOString() }).eq('id', feed.id).eq('schedule_at', feed.schedule_at).select('id'));
    if (!mine.length) return;
    try {
      const response = await safeFetch(settings.url);
      if (response.status !== 200) throw new Error(`The feed answered ${response.status}.`);
      const items = newItems(parseFeed(response.body).items, settings.last_guid);
      if (!items.length) { await service().from('mk_campaigns').update({ error: null }).eq('id', feed.id); return; }
      const child = await must<{ id: string }>(service().from('mk_campaigns').insert({
        workspace_id: feed.workspace_id, parent_id: feed.id, name: `${feed.name} · ${new Date().toISOString().slice(0, 10)}`, channel: 'email', kind: 'regular', status: 'scheduled', schedule_at: new Date().toISOString(), audience: feed.audience,
        subject: feed.subject.replace(/\{\{\s*post_title\s*\}\}/gi, items[0].title.replace(/[{}]/g, '')), preheader: feed.preheader.replace(/\{\{\s*post_title\s*\}\}/gi, items[0].title.replace(/[{}]/g, '')),
        from_name: feed.from_name, from_email: feed.from_email, reply_to: feed.reply_to, design: feed.design, html: feed.html, track_opens: feed.track_opens, track_clicks: feed.track_clicks, utm: feed.utm, show_in_archive: feed.show_in_archive, rss: { items },
      }).select('id').single());
      const result = await rpc<{ error?: string }>('mk_enqueue_campaign', { p_campaign: child.id });
      if (result.error) throw new Error(result.error);
      await must(service().from('mk_campaigns').update({ rss: { ...settings, last_guid: items[0].guid }, error: null }).eq('id', feed.id).select('id'));
      made++;
    } catch (error) {
      await service().from('mk_campaigns').update({ error: (error as Error).message.slice(0, 300) }).eq('id', feed.id);
    }
  }, (error) => service().from('mk_campaigns').update({ status: 'draft', schedule_at: null, error }).eq('id', feed.id));
  return made;
}

async function sendDue(left: () => number, each: Each): Promise<{ sent: number; failed: number }> {
  const total = { sent: 0, failed: 0 };
  const due = await rpc<{ workspace_id: string; room: number }[]>('mk_due_workspaces');
  // One batch each in turn, so a large list in one workspace cannot hold up the others.
  await inParallel(due.filter((w) => w.room > 0), 3, ({ workspace_id, room }) => each('messages of', workspace_id, async () => {
    if (left() < 3000) return;
    const messages = await rpc<Message[]>('mk_claim_messages', { ws: workspace_id, n: Math.min(room, 50) });
    if (!messages.length) return;
    const result = await deliverAll(messages, new Batch());
    total.sent += result.sent;
    total.failed += result.failed;
  }));
  return total;
}

/* ── Events: outgoing webhooks, journeys that start, contacts who were waiting ──────────────────────── */

async function processEvents(each: Each): Promise<number> {
  const events = await rpc<EventRow[]>('mk_claim_events', { n: 200 });
  if (!events.length) return 0;
  const workspaces = [...new Set(events.map((e) => e.workspace_id))];
  const people = [...new Set(events.map((e) => e.contact_id).filter((id): id is string => Boolean(id)))];
  const steps = [...new Set(events.map((e) => e.message_id).filter((id): id is string => Boolean(id)))];
  const [automations, hooks, waiting, messages] = await Promise.all([
    must<Automation[]>(service().from('mk_automations').select('*').eq('status', 'active').in('workspace_id', workspaces)),
    must<{ id: string; workspace_id: string; events: string[] }[]>(service().from('mk_webhooks').select('id, workspace_id, events').eq('is_active', true).in('workspace_id', workspaces)),
    people.length ? must<Run[]>(service().from('mk_runs').select('*').eq('status', 'active').not('waiting_for', 'is', null).in('contact_id', people)) : [],
    steps.length ? must<{ id: string; step_id: string | null; run_id: string | null }[]>(service().from('mk_messages').select('id, step_id, run_id').in('id', steps)) : [],
  ]);
  const contacts = new Map((people.length && hooks.length ? await must<Contact[]>(service().from('mk_contacts').select('*').in('id', people)) : []).map((c) => [c.id, c]));
  const from = new Map(messages.map((m) => [m.id, m]));

  const deliveries = events.flatMap((event) => hooks.filter((h) => h.workspace_id === event.workspace_id && (!h.events.length || h.events.includes(event.type))).map((h) => ({ workspace_id: event.workspace_id, webhook_id: h.id, event: event.type, body: { id: `evt_${event.id}`, event: event.type, created_at: event.created_at, contact: publicContact(contacts.get(event.contact_id ?? '')), campaign_id: event.campaign_id ?? null, data: event.data } })));
  if (deliveries.length) await must(service().from('mk_webhook_deliveries').insert(deliveries).select('id'));

  for (const event of events) {
    if (!event.contact_id) continue;
    for (const automation of automations) {
      if (automation.workspace_id !== event.workspace_id) continue;
      await each('journey', automation.id, async () => { if (triggerMatches(automation.trigger, event)) await rpc('mk_enter', { p_automation: automation.id, p_contact: event.contact_id, p_key: '', p_context: { _event: event.id, event: { ...event.data, type: event.type } } }); });
    }
    for (const run of waiting) {
      if (run.contact_id !== event.contact_id || new Date(event.created_at) < new Date((run.context._since as string) ?? 0)) continue;
      const message = from.get(event.message_id ?? '');
      if (!wakes(run.waiting_for as Waiting, event, { step: message?.run_id === run.id ? message.step_id : null })) continue;
      await service().from('mk_runs').update({ waiting_for: null, due_at: new Date().toISOString(), context: { ...run.context, _happened: true } }).eq('id', run.id).eq('status', 'active').not('waiting_for', 'is', null);
      run.waiting_for = null;
    }
  }
  // Only now are they done. If the worker stops before this line, another one handles them again after five minutes.
  await must(service().from('mk_events').update({ processed: true, locked_until: null }).in('id', events.map((e) => e.id)).select('id'));
  return events.length;
}

export function publicContact(c: Contact | undefined | null) {
  if (!c) return null;
  return { id: c.id, email: c.email, phone: c.phone, first_name: c.first_name, last_name: c.last_name, status: c.status, sms_status: c.sms_status, whatsapp_status: c.whatsapp_status, tags: c.tags, fields: Object.fromEntries(Object.entries(c.fields).filter(([k]) => !k.startsWith('_'))), language: c.language, country: c.country, city: c.city, birthday: c.birthday, score: c.score, lifecycle: c.lifecycle, total_spent: Number(c.total_spent), orders_count: c.orders_count, source: c.source, created_at: c.created_at, updated_at: c.updated_at };
}

const WEBHOOK_RETRY = [1, 5, 30, 120, 720];

async function deliverWebhooks(): Promise<number> {
  const due = await rpc<{ id: string; webhook_id: string; event: string; body: unknown; attempts: number }[]>('mk_claim_deliveries', { n: 50 });
  if (!due.length) return 0;
  const hooks = new Map((await must<{ id: string; url: string; secret_enc: string }[]>(service().from('mk_webhooks').select('id, url, secret_enc').in('id', [...new Set(due.map((d) => d.webhook_id))]))).map((h) => [h.id, h]));
  await inParallel(due, 6, async (delivery) => {
    const hook = hooks.get(delivery.webhook_id);
    if (!hook) return;
    const body = JSON.stringify(delivery.body);
    let status = 0;
    let error: string | null = null;
    try {
      const response = await safeFetch(hook.url, { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-marketing-event': delivery.event, 'x-marketing-delivery': delivery.id, 'x-marketing-signature': signWebhook(unseal<string>(hook.secret_enc) ?? '', body) }, maxBytes: 100_000 });
      status = response.status;
      if (status < 200 || status >= 300) error = `Answered ${status}`;
    } catch (e) { error = (e as Error).message; }
    const over = delivery.attempts > WEBHOOK_RETRY.length;
    await service().from('mk_webhook_deliveries').update({ status: !error ? 'delivered' : over ? 'failed' : 'queued', response_status: status || null, error: error?.slice(0, 300) ?? null, next_at: new Date(Date.now() + (WEBHOOK_RETRY[delivery.attempts - 1] ?? 720) * 60_000).toISOString() }).eq('id', delivery.id);
  });
  return due.length;
}

/* ── Journeys ───────────────────────────────────────────────────────────────────────────────────────── */

async function processRuns(): Promise<number> {
  const runs = await rpc<Run[]>('mk_claim_runs', { n: 100 });
  if (!runs.length) return 0;
  const batch = new Batch();
  await inParallel(runs, 6, async (run) => {
    try { await advance(run, batch); } catch (error) {
      const message = (error as Error).message.slice(0, 300);
      await service().from('mk_runs').update(run.attempts >= 5 ? { status: 'failed', error: message, finished_at: new Date().toISOString() } : { error: message, due_at: new Date(Date.now() + run.attempts * 5 * 60_000).toISOString() }).eq('id', run.id);
    }
  });
  return runs.length;
}

/** Walks one contact forward until a step says "wait" or the journey ends. */
async function advance(run: Run, batch: Batch): Promise<void> {
  const automation = await batch.automation(run.automation_id);
  const contact = await must<Contact | null>(service().from('mk_contacts').select('*').eq('id', run.contact_id).maybeSingle());
  const end = (status: 'completed' | 'exited') => must(service().from('mk_runs').update({ status, step_id: null, waiting_for: null, error: null, finished_at: new Date().toISOString() }).eq('id', run.id).select('id'));
  if (!contact) { await end('exited'); return; }
  const context = { ...run.context };
  let id = run.step_id;

  for (let guard = 0; guard < 60; guard++) {
    const step = findStep(automation.steps, id);
    if (!step) { await end('completed'); return; }
    if (automation.exit_rules?.rules?.length && (await rpc<boolean>('mk_contact_matches', { p_contact: contact.id, rules: automation.exit_rules }))) {
      await log(run, step, 'left early');
      await end('exited');
      return;
    }
    const result = await perform(step, run, contact, context, automation, batch);
    if (result.outcome) await log(run, step, result.outcome);
    if (result.stop) { await end(result.stop); return; }
    if (result.until) {
      await must(service().from('mk_runs').update({ step_id: step.id, due_at: result.until.toISOString(), waiting_for: result.waiting ?? null, context, attempts: 0, error: null }).eq('id', run.id).eq('status', 'active').select('id'));
      return;
    }
    id = result.next === undefined ? stepAfter(automation.steps, step.id) ?? null : result.next;
    for (const key of ['_at', '_since', '_happened']) delete context[key];
    // Progress is saved after every step: if the worker stops here, nothing that was done is done twice.
    await must(service().from('mk_runs').update(id ? { step_id: id, context, attempts: 0, error: null } : { context }).eq('id', run.id).select('id'));
    if (!id) { await end('completed'); return; }
  }
  await must(service().from('mk_runs').update({ due_at: new Date(Date.now() + 60_000).toISOString() }).eq('id', run.id).select('id'));
}

const log = (run: Run, step: Step, outcome: string) => must(service().from('mk_run_log').insert({ workspace_id: run.workspace_id, automation_id: run.automation_id, run_id: run.id, step_id: step.id, outcome: outcome.slice(0, 200) }).select('id'));

interface StepResult { outcome?: string; next?: string | null; until?: Date; waiting?: Waiting; stop?: 'completed' | 'exited' }

async function perform(step: Step, run: Run, contact: Contact, context: Record<string, unknown>, automation: Automation, batch: Batch): Promise<StepResult> {
  const c = step.config;
  const branch = (yes: boolean, outcome: string): StepResult => ({ outcome, next: branchStart(automation.steps, step, yes) });
  const arrived = context._at === step.id;
  const pause = (until: Date, waiting?: Waiting): StepResult => { Object.assign(context, { _at: step.id, _since: new Date().toISOString() }); return { until, waiting }; };
  const save = (values: Partial<Contact>) => { Object.assign(contact, values); return must(service().from('mk_contacts').update({ ...values, updated_at: new Date().toISOString() }).eq('id', contact.id).select('id')); };

  switch (step.type) {
    case 'email': case 'sms': case 'whatsapp': case 'push': {
      const address = step.type === 'email' ? contact.email : step.type === 'push' ? contact.id : contact.phone;
      const allowed = step.type === 'email' ? contact.status === 'subscribed' : step.type === 'sms' ? contact.sms_status === 'subscribed' : step.type === 'whatsapp' ? contact.whatsapp_status === 'subscribed' : true;
      if (!address || !allowed) return { outcome: 'skipped: no permission' };
      const { error } = await service().from('mk_messages').insert({ id: randomUUID(), workspace_id: run.workspace_id, contact_id: contact.id, automation_id: automation.id, run_id: run.id, step_id: step.id, channel: step.type, kind: 'marketing', address, priority: 3 });
      if (error && error.code !== '23505') throw new Error(error.message);
      return { outcome: 'queued' };
    }
    case 'wait': return arrived ? { outcome: 'waited' } : pause(new Date(Date.now() + waitMs(c)));
    case 'wait_time': {
      if (arrived) return { outcome: 'waited' };
      const workspace = await batch.workspace(run.workspace_id);
      return pause(nextLocal(new Date(), zoneOrUtc(contact.timezone || workspace.timezone), Number(c.hour) || 0, Number(c.minute) || 0, { weekdays: Array.isArray(c.weekdays) ? (c.weekdays as number[]).map(Number) : undefined }));
    }
    case 'wait_until':
      if (!arrived) return pause(new Date(Date.now() + waitMs(c)), { event: String(c.event), contains: c.contains ? String(c.contains) : undefined, campaign: c.message_step ? String(c.message_step) : undefined });
      return branch(Boolean(context._happened), context._happened ? 'yes' : 'no');
    case 'condition': { const yes = await rpc<boolean>('mk_contact_matches', { p_contact: contact.id, rules: c.rules as RuleGroup }); return branch(yes, yes ? 'yes' : 'no'); }
    case 'split': { const yes = Math.random() * 100 < (Number(c.percent) || 50); return branch(yes, yes ? 'yes' : 'no'); }
    case 'tag': {
      const tag = String(c.tag).trim();
      await rpc('mk_retag', { ws: run.workspace_id, p_ids: [contact.id], p_add: c.action === 'remove' ? [] : [tag], p_remove: c.action === 'remove' ? [tag] : [] });
      contact.tags = c.action === 'remove' ? contact.tags.filter((t) => t !== tag) : [...new Set([...contact.tags, tag])];
      return { outcome: 'done' };
    }
    case 'list': {
      const list = await must<{ id: string } | null>(service().from('mk_lists').select('id').eq('workspace_id', run.workspace_id).eq('id', String(c.list_id)).maybeSingle());
      if (!list) return { outcome: 'skipped: list was deleted' };
      const { error } = c.action === 'remove' ? await service().from('mk_list_members').delete().eq('list_id', list.id).eq('contact_id', contact.id) : await service().from('mk_list_members').upsert({ list_id: list.id, contact_id: contact.id, workspace_id: run.workspace_id }, { onConflict: 'list_id,contact_id', ignoreDuplicates: true });
      if (error) throw new Error(error.message);
      return { outcome: 'done' };
    }
    case 'field': {
      const value = mergeTags(String(c.value ?? ''), contactValues(contact), 'text');
      const key = String(c.field);
      const own = ['first_name', 'last_name', 'city', 'country', 'language', 'notes'];
      await save(own.includes(key) ? ({ [key]: value || null } as Partial<Contact>) : { fields: { ...contact.fields, [key.replace(/^field:/, '')]: value } });
      return { outcome: 'done' };
    }
    case 'score': { const points = Number(contact.fields._points ?? 0) + (Number(c.points) || 0); await save({ fields: { ...contact.fields, _points: String(points) }, score: Math.max(contact.score + (Number(c.points) || 0), 0) }); return { outcome: 'done' }; }
    case 'webhook': {
      const body = JSON.stringify({ event: 'journey', journey: { id: automation.id, name: automation.name }, contact: publicContact(contact), data: context.event ?? {} });
      const response = await safeFetch(String(c.url), { method: 'POST', body, headers: { 'content-type': 'application/json' }, maxBytes: 100_000 });
      if (response.status >= 500 || response.status === 429) throw new Error(`The webhook answered ${response.status}`);
      return { outcome: response.status < 300 ? 'done' : `answered ${response.status}` };
    }
    case 'notify': {
      const text = mergeTags(String(c.message || '{{name}} ({{email}}) reached this step.'), contactValues(contact), 'text');
      await queueMessage({ workspaceId: run.workspace_id, to: String(c.to).trim().toLowerCase(), kind: 'transactional', payload: { subject: `${automation.name}: ${contact.first_name || contact.email || 'a contact'}`, body: text } });
      return { outcome: 'done' };
    }
    case 'unsubscribe': await rpc('mk_opt_out', { p_contact: contact.id, p_channel: 'email', p_reason: 'unsubscribe', p_note: `Journey: ${automation.name}` }); contact.status = 'unsubscribed'; return { outcome: 'done' };
    case 'journey': await rpc('mk_enter', { p_automation: String(c.automation_id), p_contact: contact.id, p_key: '', p_context: { event: context.event ?? {} } }); return { outcome: 'done' };
    case 'exit': return { outcome: 'done', stop: 'completed' };
    default: return { outcome: 'skipped: unknown step' };
  }
}

/* ── Social posts, audiences, upkeep ────────────────────────────────────────────────────────────────── */

export async function publishDuePosts(): Promise<number> {
  const posts = await rpc<{ id: string; workspace_id: string; body: string; media_url: string | null; link_url: string | null; networks: string[]; results: Record<string, { id?: string; error?: string }> }[]>('mk_claim_posts', { n: 10 });
  for (const post of posts) {
    const results = { ...post.results };
    for (const network of post.networks) {
      if (results[network]?.id) continue; // already published before a retry
      try {
        const connection = await connectionFor(post.workspace_id, network);
        if (!connection) throw new Error('Not connected.');
        const id = await publishPost(network, connection.credentials, post);
        if (!id) throw new Error('The network did not confirm this post. Look there before you try again, so it is not published twice.');
        results[network] = { id };
      } catch (error) { results[network] = { error: (error as Error).message.slice(0, 300) }; }
    }
    const good = post.networks.filter((n) => results[n]?.id).length;
    await service().from('mk_social_posts').update({ results, status: good === post.networks.length ? 'published' : good ? 'partial' : 'failed', updated_at: new Date().toISOString() }).eq('id', post.id);
  }
  return posts.length;
}

export async function segmentHashes(workspaceId: string, segmentId: string): Promise<string[]> {
  const segment = await must<{ rules: RuleGroup }>(service().from('mk_segments').select('rules').eq('workspace_id', workspaceId).eq('id', segmentId).single());
  const hashes: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const people = await rpc<Contact[]>('mk_segment_contacts', { ws: workspaceId, rules: segment.rules, p_limit: 1000, p_offset: offset });
    // Only people who agreed to marketing may be used for advertising.
    hashes.push(...people.filter((x) => x.email && x.status === 'subscribed').map((x) => sha256(x.email!)));
    if (people.length < 1000) return hashes;
  }
}
export async function syncAudience(row: { id: string; workspace_id: string; name: string; segment_id: string; remote_id: string | null }): Promise<void> {
  try {
    const connection = await connectionFor(row.workspace_id, 'meta_ads');
    if (!connection) throw new Error('Meta Ads is not connected.');
    const hashes = await segmentHashes(row.workspace_id, row.segment_id);
    const remote = await syncMetaAudience(connection.credentials, { name: row.name, remoteId: row.remote_id }, hashes);
    await service().from('mk_ad_audiences').update({ remote_id: remote, last_count: hashes.length, last_synced_at: new Date().toISOString(), last_error: null }).eq('id', row.id);
  } catch (error) { await service().from('mk_ad_audiences').update({ last_error: (error as Error).message.slice(0, 300) }).eq('id', row.id); }
}

/** Runs at most once an hour: scores, reputation, audiences, and clearing out what is no longer needed. */
async function upkeep(each: Each): Promise<void> {
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const last = await must<{ ran_at: string } | null>(service().from('mk_heartbeat').select('ran_at').eq('id', 'upkeep').maybeSingle());
  if (last && last.ran_at > hourAgo) return;
  await service().from('mk_heartbeat').upsert({ id: 'upkeep', ran_at: new Date().toISOString() });
  await rpc('mk_guard_reputation');
  const workspaces = await must<{ id: string }[]>(service().from('mk_workspaces').select('id').eq('status', 'active').limit(1000));
  await inParallel(workspaces, 3, (w) => each('scores of', w.id, async () => { await rpc('mk_refresh_scores', { ws: w.id }); }));
  const day = new Date(Date.now() - 86400_000).toISOString();
  const audiences = await must<{ id: string; workspace_id: string; name: string; segment_id: string; remote_id: string | null }[]>(service().from('mk_ad_audiences').select('*').eq('provider', 'meta').not('segment_id', 'is', null).or(`last_synced_at.is.null,last_synced_at.lt.${day}`).limit(20));
  for (const audience of audiences) await syncAudience(audience);
  await Promise.all([
    service().from('mk_api_hits').delete().lt('minute', day),
    service().from('mk_oauth_codes').delete().lt('expires_at', day),
    service().from('mk_webhook_deliveries').delete().neq('status', 'queued').lt('created_at', new Date(Date.now() - 30 * 86400_000).toISOString()),
    service().from('mk_events').delete().eq('type', 'page_view').lt('created_at', new Date(Date.now() - 400 * 86400_000).toISOString()),
  ]);
}
