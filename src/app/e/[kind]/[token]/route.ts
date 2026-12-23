import { must, rpc, service, siteUrl } from '@/lib/marketing/db';
import { compose } from '@/lib/marketing/engine/compose';
import { Batch, contentOf } from '@/lib/marketing/engine/send';
import { escapeHtml as esc } from '@/lib/marketing/merge';
import { countryOf, kick, missingPage, PAGE_HEADERS, publicPage, readBody } from '@/lib/marketing/public';
import { sign, verify } from '@/lib/marketing/tokens';
import type { Contact, Message, Workspace } from '@/lib/marketing/types';
import { deviceOf, isScanner } from '@/lib/marketing/ua';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Everything a link inside a message can do. o: open pixel, c: click, u: unsubscribe, p: preferences, v: view in
 * browser, d: confirm a subscription. Tokens are signed for one purpose, and nothing changes on a plain visit, because
 * mail scanners open every link before people do.
 */
const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const pixel = () => new Response(PIXEL, { headers: { 'content-type': 'image/gif', 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff' } });
const form = (action: string, inner: string) => `<form method="post"><input type="hidden" name="action" value="${action}">${inner}</form>`;
const workspaceOf = (id: string) => must<Workspace>(service().from('mk_workspaces').select('*').eq('id', id).single());
const contactById = (id: string) => (/^[0-9a-f-]{36}$/.test(id) ? must<Contact | null>(service().from('mk_contacts').select('*').eq('id', id).maybeSingle()) : null);

export async function GET(request: Request, { params }: { params: Promise<{ kind: string; token: string }> }) {
  const { kind, token } = await params;
  if (token === 'preview') return publicPage({ title: 'This is a preview', body: '<p>In the email that is really sent, this link belongs to the person who receives it.</p>' });
  const parts = verify(kind, token);
  const agent = request.headers.get('user-agent');

  if (kind === 'o') {
    if (parts && !isScanner(agent)) await rpc('mk_track', { p_message: parts[0], p_kind: 'open', p_data: { device: deviceOf(agent), country: countryOf(request) } }).catch((e) => console.error(e));
    return pixel();
  }
  if (!parts) return missingPage();

  if (kind === 'c') {
    let target = parts[1];
    if (!isScanner(agent)) {
      try {
        const message = await rpc<Message | null>('mk_track', { p_message: parts[0], p_kind: 'click', p_data: { url: target, device: deviceOf(agent), country: countryOf(request) } });
        if (message?.id) {
          target = await withVisitor(target, message);
          kick();
        }
      } catch (error) { console.error(error); } // the reader gets to the page even when counting fails
    }
    return new Response(null, { status: 302, headers: { location: target, 'cache-control': 'no-store, private', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex' } });
  }

  if (kind === 'v') {
    const message = await must<Message | null>(service().from('mk_messages').select('*').eq('id', parts[0]).maybeSingle());
    if (!message || message.channel !== 'email') return missingPage();
    const [workspace, contact] = await Promise.all([workspaceOf(message.workspace_id), message.contact_id ? contactById(message.contact_id) : null]);
    const batch = new Batch();
    try {
      const run = message.run_id ? await must<{ context: Record<string, unknown> } | null>(service().from('mk_runs').select('context').eq('id', message.run_id).maybeSingle()) : null;
      const page = await compose({ workspace, content: await contentOf(message, workspace, contact, batch), contact, message, context: run?.context, data: message.payload?.data, forWeb: true });
      return new Response(page.html, { headers: { ...PAGE_HEADERS, 'content-security-policy': "default-src 'none'; img-src https: http: data:; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'self'" } });
    } catch { return missingPage(); }
  }

  const contact = await contactById(kind === 'u' ? parts[1] : parts[0]);
  if (!contact) return publicPage({ title: 'You are not on this list', body: '<p>We hold no details for this address any more, and you will not hear from us.</p>' });
  const workspace = await workspaceOf(contact.workspace_id);
  const who = esc(contact.email ?? contact.phone ?? 'this address');

  if (kind === 'd') return contact.status === 'subscribed'
    ? publicPage({ title: 'You are subscribed', body: `<p>${who} is confirmed. Thank you.</p>`, workspace })
    : publicPage({ title: 'Confirm your subscription', body: `<p>Would you like to receive emails at <strong>${who}</strong>?</p>${form('confirm', '<button>Yes, subscribe me</button>')}`, workspace });

  if (kind === 'u') {
    const channel = parts[2] || 'email';
    const off = channel === 'email' ? contact.status !== 'subscribed' : contact[channel === 'sms' ? 'sms_status' : 'whatsapp_status'] !== 'subscribed';
    if (off) return publicPage({ title: 'You are unsubscribed', body: `<p>${who} will not receive ${channel === 'email' ? 'marketing emails' : 'messages'} from us.</p>`, workspace });
    return publicPage({ title: 'Unsubscribe', body: `<p>Stop all ${channel === 'email' ? 'marketing emails' : 'messages'} to <strong>${who}</strong>?</p>${form('unsubscribe', `<label for="r">Would you tell us why? (optional)</label><select id="r" name="reason"><option value="">No reason given</option><option>Too many messages</option><option>Not relevant to me</option><option>I never signed up</option><option>Other</option></select><button>Unsubscribe</button>`)}<p style="margin-top:1em"><a href="${siteUrl()}/e/p/${sign('p', [contact.id, parts[0]])}">Choose what you receive instead</a></p>`, workspace });
  }
  if (kind === 'p') return preferences(contact, workspace, false);
  return missingPage();
}

export async function POST(request: Request, { params }: { params: Promise<{ kind: string; token: string }> }) {
  const { kind, token } = await params;
  const parts = verify(kind, token);
  if (!parts || !['u', 'p', 'd'].includes(kind)) return missingPage();
  const contact = await contactById(kind === 'u' ? parts[1] : parts[0]);
  if (!contact) return missingPage();
  const workspace = await workspaceOf(contact.workspace_id);
  const body = await readBody(request).catch(() => ({}) as Record<string, string>);
  const messageId = kind === 'u' ? parts[0] : kind === 'p' ? parts[1] : null;

  if (kind === 'd') {
    if (!(await rpc<boolean>('mk_confirm', { p_contact: contact.id }))) return missingPage();
    kick();
    return publicPage({ title: 'You are subscribed', body: '<p>Thank you for confirming. Your first message is on its way when there is news.</p>', workspace });
  }
  if (kind === 'u') {
    const channel = ['sms', 'whatsapp'].includes(parts[2]) ? parts[2] : 'email';
    if (body.action === 'resubscribe') {
      await rpc('mk_subscribe', { ws: workspace.id, p: { email: contact.email ?? '', phone: contact.phone ?? '', consent: channel === 'email', sms: channel !== 'email', source: 'Unsubscribe page' } });
      return publicPage({ title: 'Welcome back', body: '<p>You are subscribed again.</p>', workspace });
    }
    const active = channel === 'email' ? contact.status === 'subscribed' : contact[channel === 'sms' ? 'sms_status' : 'whatsapp_status'] === 'subscribed';
    if (active) await rpc('mk_opt_out', { p_contact: contact.id, p_channel: channel, p_reason: 'unsubscribe', p_message: messageId, p_note: body.reason?.slice(0, 100) || null });
    kick();
    return publicPage({ title: 'You are unsubscribed', body: `<p>You will not receive any more ${channel === 'email' ? 'marketing emails' : 'messages'} from us.</p>${form('resubscribe', '<button class="quiet">That was a mistake, subscribe me again</button>')}`, workspace });
  }

  // Preferences
  if (body.action === 'stop') {
    if (contact.status === 'subscribed') await rpc('mk_opt_out', { p_contact: contact.id, p_channel: 'email', p_reason: 'unsubscribe', p_message: messageId, p_note: 'Preferences page' });
    kick();
    return publicPage({ title: 'You are unsubscribed', body: '<p>You will not receive any more marketing emails from us.</p>', workspace });
  }
  const lists = await publicLists(workspace.id);
  const wanted = new Set((body.lists ?? '').split(', '));
  for (const list of lists) {
    if (wanted.has(list.id)) await must(service().from('mk_list_members').upsert({ list_id: list.id, contact_id: contact.id, workspace_id: workspace.id }, { onConflict: 'list_id,contact_id', ignoreDuplicates: true }).select('list_id'));
    else await must(service().from('mk_list_members').delete().eq('list_id', list.id).eq('contact_id', contact.id).select('list_id'));
  }
  const text = (value: string | undefined, max: number) => value?.trim().slice(0, max) || null;
  const language = /^[a-z]{2}(-[a-z]{2})?$/i.test(body.language ?? '') ? body.language.toLowerCase() : contact.language;
  await must(service().from('mk_contacts').update({ first_name: text(body.first_name, 80), last_name: text(body.last_name, 80), language, updated_at: new Date().toISOString() }).eq('id', contact.id).select('id'));
  if (contact.sms_status === 'subscribed' && body.sms !== 'yes') await rpc('mk_opt_out', { p_contact: contact.id, p_channel: 'sms', p_reason: 'unsubscribe', p_note: 'Preferences page' });
  return preferences({ ...contact, first_name: text(body.first_name, 80), last_name: text(body.last_name, 80), language, sms_status: contact.sms_status === 'subscribed' && body.sms !== 'yes' ? 'unsubscribed' : contact.sms_status }, workspace, true);
}

const publicLists = (workspaceId: string) => must<{ id: string; name: string; description: string | null }[]>(service().from('mk_lists').select('id, name, description').eq('workspace_id', workspaceId).eq('is_public', true).order('name'));

async function preferences(contact: Contact, workspace: Workspace, saved: boolean): Promise<Response> {
  const [lists, mine] = await Promise.all([publicLists(workspace.id), must<{ list_id: string }[]>(service().from('mk_list_members').select('list_id').eq('contact_id', contact.id))]);
  const on = new Set(mine.map((m) => m.list_id));
  const names = new Intl.DisplayNames(['en'], { type: 'language' });
  const languages = ['en', 'da', 'de', 'es', 'fr', 'it', 'nl', 'no', 'pl', 'pt', 'sv', 'ja', 'zh'];
  return publicPage({
    title: 'What you receive', workspace,
    body: `${saved ? '<p role="status"><strong>Saved.</strong></p>' : ''}<p>For <strong>${esc(contact.email ?? contact.phone ?? '')}</strong>.</p>${form('save', `${lists.length ? `<fieldset><legend>Send me</legend>${lists.map((l) => `<label class="opt"><input type="checkbox" name="lists" value="${l.id}"${on.has(l.id) ? ' checked' : ''}><span>${esc(l.name)}${l.description ? `<br><small>${esc(l.description)}</small>` : ''}</span></label>`).join('')}</fieldset>` : ''}${contact.sms_status === 'subscribed' ? '<label class="opt"><input type="checkbox" name="sms" value="yes" checked><span>Text messages</span></label>' : ''}<label for="fn">First name</label><input id="fn" type="text" name="first_name" maxlength="80" autocomplete="given-name" value="${esc(contact.first_name ?? '')}"><label for="ln">Last name</label><input id="ln" type="text" name="last_name" maxlength="80" autocomplete="family-name" value="${esc(contact.last_name ?? '')}"><label for="lg">Language</label><select id="lg" name="language"><option value="">No preference</option>${languages.map((l) => `<option value="${l}"${contact.language?.startsWith(l) ? ' selected' : ''}>${names.of(l)}</option>`).join('')}</select><button>Save</button>`)}${contact.status === 'subscribed' ? form('stop', '<button class="quiet">Unsubscribe from everything</button>') : ''}`,
  });
}

/** On the workspace's own websites, the visitor script learns who clicked, so visits and purchases can be linked. */
async function withVisitor(url: string, message: Message): Promise<string> {
  if (!message.contact_id || message.kind === 'test') return url;
  const target = new URL(url);
  const workspace = await must<{ is_studio: boolean; settings: { site_hosts?: string[] } }>(service().from('mk_workspaces').select('is_studio, settings').eq('id', message.workspace_id).single());
  const hosts = [...(workspace.settings.site_hosts ?? []), ...(workspace.is_studio ? [new URL(siteUrl()).host] : [])];
  if (!hosts.includes(target.host)) return url;
  target.searchParams.set('mk', sign('w', [message.contact_id, message.id]));
  return target.href;
}
