'use client';

import { useState } from 'react';
import { CheckCircle2, Circle, Globe, Plus, Trash2 } from 'lucide-react';
import { addDomain, cancelInvite, changeMember, checkDomain, inviteMember, removeDomain, saveWorkspace, suppressAddress } from '@/app/actions/marketing-admin';
import { PictureField } from '@/components/marketing/asset-picker';
import { useFilters } from '@/components/marketing/list-tools';
import { buttonClass, day, when } from '@/components/marketing/style';
import { AreaField, Badge, Btn, CheckField, ColorField, ConfirmBtn, CopyText, Panel, Segmented, SelectField, Status, TextField, useAct } from '@/components/marketing/ui';
import { DEFAULT_THEME, FONTS } from '@/lib/marketing/design';
import type { DnsCheck } from '@/lib/marketing/dns';
import type { Role, Workspace } from '@/lib/marketing/types';

export interface Member { user_id: string; email: string; role: Role; created_at: string }
export interface Invite { id: string; email: string; role: Role; expires_at: string }
export interface Domain { id: string; hostname: string; kind: 'sending' | 'web'; status: string; verify_token: string; checks: { records?: DnsCheck[]; found?: string; proven?: boolean } | null; checked_at: string | null }
export interface LogRow { id: string; actor_email: string | null; action: string; target: string | null; created_at: string }
interface Props { workspace: Omit<Workspace, 'tracking_key'>; trackingKey: string; role: Role; me: string; site: string; emailService: string | null; whiteLabel: boolean; members: Member[]; invites: Invite[]; domains: Domain[]; log: LogRow[]; timezones: string[] }
const TABS = [['general', 'General'], ['brand', 'Brand'], ['rules', 'Sending rules'], ['domains', 'Domains'], ['team', 'Team'], ['website', 'Website'], ['privacy', 'Privacy'], ['log', 'Activity']] as const;
const ROLES = [{ value: 'admin', label: 'Admin: everything except billing' }, { value: 'editor', label: 'Editor: content, contacts and sending' }, { value: 'viewer', label: 'Viewer: look only' }];

export function SettingsTabs(p: Props) {
  const { get, set } = useFilters();
  const tab = TABS.some(([k]) => k === get('tab')) ? get('tab') : 'general';
  const mayEdit = p.role === 'owner' || p.role === 'admin';
  return (
    <div className="space-y-6">
      <Segmented label="Settings" value={tab} onChange={(t) => set({ tab: t })} options={TABS.filter(([k]) => k !== 'log' || mayEdit).map(([value, label]) => ({ value, label }))} />
      {!mayEdit && <p className="text-sm text-slate-600">You can look at these settings. Only admins can change them.</p>}
      <fieldset disabled={!mayEdit} className="min-w-0 border-0 p-0">
        {tab === 'general' && <General {...p} />}{tab === 'brand' && <Brand {...p} />}{tab === 'rules' && <Rules {...p} />}{tab === 'domains' && <Domains {...p} />}{tab === 'team' && <Team {...p} />}{tab === 'website' && <Website {...p} />}{tab === 'privacy' && <Privacy />}
        {tab === 'log' && <Panel title="Who did what"><ul className="divide-y divide-slate-100 text-sm">{p.log.map((l) => <li key={l.id} className="flex flex-wrap justify-between gap-x-4 py-2.5"><span><strong className="font-semibold text-slate-900">{l.action}</strong>{l.target && ` · ${l.target}`}</span><span className="text-slate-500">{l.actor_email ?? 'System'}, {when(l.created_at, p.workspace.timezone)}</span></li>)}{!p.log.length && <li className="text-slate-500">Nothing yet.</li>}</ul></Panel>}
      </fieldset>
    </div>
  );
}

function General({ workspace: w, timezones }: Props) {
  const [v, setV] = useState({ name: w.name, timezone: w.timezone, currency: w.currency, from_name: w.from_name ?? '', from_email: w.from_email ?? '', reply_to: w.reply_to ?? '', postal_address: w.postal_address ?? '' });
  const { busy, run } = useAct();
  const on = (key: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [key]: e.target.value });
  return (
    <Panel>
      <form className="grid gap-5 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run(() => saveWorkspace({ ...v, currency: v.currency.toUpperCase() }), { done: 'Settings saved.' }); }}>
        <TextField label="Name of the workspace" value={v.name} onChange={on('name')} required /><SelectField label="Time zone" value={v.timezone} onChange={on('timezone')} options={timezones.includes(v.timezone) ? timezones : [v.timezone, ...timezones]} />
        <TextField label="Sender name" value={v.from_name} onChange={on('from_name')} placeholder={v.name} hint="What people see in their inbox." /><TextField label="Sender address" type="email" value={v.from_email} onChange={on('from_email')} placeholder="studio@example.com" hint="Must be on a domain you have proven under Domains." />
        <TextField label="Replies go to" type="email" value={v.reply_to} onChange={on('reply_to')} placeholder="The sender address" /><TextField label="Currency" value={v.currency} maxLength={3} onChange={on('currency')} hint="Three letters, such as EUR or NOK." />
        <div className="sm:col-span-2"><AreaField label="Postal address" value={v.postal_address} onChange={on('postal_address')} hint="Shown at the bottom of every marketing email. The law in most countries asks for it." /></div>
        <div className="sm:col-span-2"><Btn type="submit" busy={busy}>Save settings</Btn></div>
      </form>
    </Panel>
  );
}

function Brand({ workspace: w, whiteLabel }: Props) {
  const [b, setB] = useState({ ...DEFAULT_THEME, logo_url: '', ...w.brand });
  const [l, setL] = useState({ product_name: '', logo_url: '', hide_branding: false, ...w.white_label });
  const { busy, run } = useAct();
  return (
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); const { width: _width, ...brand } = b; void _width; run(() => saveWorkspace({ brand, ...(whiteLabel ? { white_label: l } : {}) }), { done: 'Brand saved.' }); }}>
      <Panel title="Colours and type">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <SelectField label="Typeface" value={b.font} onChange={(e) => setB({ ...b, font: e.target.value })} options={FONTS.map((f) => ({ value: f.value, label: f.name }))} />
          {([['background', 'Background'], ['surface', 'Paper'], ['text', 'Text'], ['accent', 'Buttons and links'], ['accentText', 'Text on buttons']] as const).map(([k, label]) => <ColorField key={k} label={label} value={b[k]} onChange={(c) => setB({ ...b, [k]: c })} />)}
          <PictureField label="Logo" value={b.logo_url ?? ''} onChange={(logo_url) => setB({ ...b, logo_url })} />
        </div>
        <p className="mt-4 text-sm text-slate-600">New emails, forms and pages start with these. In the editor, press “Use my brand colours” to apply them to an existing one.</p>
      </Panel>
      <Panel title="Your own product name" actions={!whiteLabel && <Badge tone="amber">Premium plan</Badge>}>
        <fieldset disabled={!whiteLabel} className="space-y-4 border-0 p-0">
          <TextField label="Name shown in this workspace" value={l.product_name ?? ''} onChange={(e) => setL({ ...l, product_name: e.target.value })} />
          <CheckField label="Leave out “Sent with” at the bottom of emails and pages" checked={Boolean(l.hide_branding)} disabled={!whiteLabel} onChange={(hide_branding) => setL({ ...l, hide_branding })} />
        </fieldset>
      </Panel>
      <Btn type="submit" busy={busy}>Save brand</Btn>
    </form>
  );
}

function Rules({ workspace: w }: Props) {
  const s = w.settings;
  const [v, setV] = useState({ double_opt_in: s.double_opt_in ?? true, capped: Boolean(s.frequency_cap), max: s.frequency_cap?.max ?? 3, days: s.frequency_cap?.days ?? 7, rate_per_minute: s.rate_per_minute ?? 300, attribution_days: s.attribution_days ?? 5, cart_minutes: s.cart_minutes ?? 60, archive_public: s.archive_public ?? false });
  const { busy, run } = useAct();
  const n = (key: 'max' | 'days' | 'rate_per_minute' | 'attribution_days' | 'cart_minutes', label: string, hint?: string) => <TextField label={label} hint={hint} type="number" min={1} required value={v[key]} onChange={(e) => setV({ ...v, [key]: Number(e.target.value) })} />;
  return (
    <Panel>
      <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); const { capped, max, days, ...rest } = v; run(() => saveWorkspace({ settings: { ...rest, frequency_cap: capped ? { max, days } : null } }), { done: 'Rules saved.' }); }}>
        <CheckField label="Ask new subscribers to confirm" hint="They get an email with a link first. This keeps wrong addresses out and proves consent." checked={v.double_opt_in} onChange={(double_opt_in) => setV({ ...v, double_opt_in })} />
        <CheckField label="Limit how often one person hears from you" hint="Campaigns and journeys together. Messages above the limit are skipped. Receipts are not counted." checked={v.capped} onChange={(capped) => setV({ ...v, capped })} />
        {v.capped && <div className="grid max-w-md grid-cols-2 gap-4 pl-7">{n('max', 'At most')}{n('days', 'in this many days')}</div>}
        <CheckField label="Public archive" hint="A page with past campaigns that you marked as public." checked={v.archive_public} onChange={(archive_public) => setV({ ...v, archive_public })} />
        <div className="grid gap-5 sm:grid-cols-3">{n('rate_per_minute', 'Messages per minute', 'Start low with a new domain, for example 50, and raise it over a few weeks.')}{n('attribution_days', 'Count sales for … days', 'After a message was opened or clicked.')}{n('cart_minutes', 'Basket counts as left after … minutes')}</div>
        <Btn type="submit" busy={busy}>Save rules</Btn>
      </form>
    </Panel>
  );
}

function Domains({ domains, site, emailService, role }: Props) {
  const [host, setHost] = useState('');
  const [kind, setKind] = useState<'sending' | 'web'>('sending');
  const { busy, run } = useAct();
  const target = new URL(site).hostname;
  return (
    <div className="space-y-6">
      <Panel title="Add a domain">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(async () => { const added = await addDomain(host, kind); if (added.ok) await checkDomain(added.data); return added; }, { done: 'Added. Now publish the records below.', then: () => setHost('') }); }}>
          <Segmented label="Use" value={kind} onChange={setKind} options={[{ value: 'sending', label: 'For sending email' }, { value: 'web', label: 'For landing pages' }]} />
          <div className="flex flex-wrap items-end gap-3"><div className="min-w-[14rem] flex-1"><TextField label="Domain" value={host} onChange={(e) => setHost(e.target.value)} placeholder={kind === 'sending' ? 'example.com' : 'news.example.com'} required /></div><Btn type="submit" busy={busy}><Plus className="h-4 w-4" aria-hidden /> Add domain</Btn></div>
        </form>
      </Panel>
      {domains.map((d) => (
        <Panel key={d.id} title={d.hostname} actions={<div className="flex items-center gap-2"><Status value={d.status} />{(role === 'owner' || role === 'admin') && <><Btn small variant="secondary" busy={busy} onClick={() => run(() => checkDomain(d.id), { done: (ok) => (ok ? `${d.hostname} is ready.` : 'Not everything is in place yet. DNS changes can take a few hours.') })}>Check again</Btn><ConfirmBtn small variant="ghost" title={`Remove ${d.hostname}?`} text={d.kind === 'sending' ? 'Emails from this domain can no longer be sent.' : 'Landing pages are no longer shown there.'} confirm="Remove" aria-label={`Remove ${d.hostname}`} onConfirm={() => run(() => removeDomain(d.id), { done: 'Removed.' })}><Trash2 className="h-4 w-4" aria-hidden /></ConfirmBtn></>}</div>}>
          {d.kind === 'sending' ? (
            <div className="space-y-4">
              <p className="text-sm text-slate-600">Add these at the company where you manage {d.hostname}.</p>
              {(d.checks?.records ?? []).map((r) => (
                <div key={r.name} className="rounded-xl border border-slate-200 p-4">
                  <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">{r.ok ? <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-label="In place" /> : <Circle className="h-4 w-4 text-slate-400" aria-label="Missing" />}{r.name} <Badge>{r.type}</Badge>{!r.required && <Badge>Recommended</Badge>}</p>
                  <p className="mb-3 mt-1 text-xs text-slate-600">{r.help}</p>
                  <div className="space-y-2"><CopyText value={r.host} label="Copy the name" /><CopyText value={r.value} label="Copy the value" block /></div>
                  {!r.ok && r.found && <p className="mt-2 break-all text-xs text-amber-900">Found now: {r.found}</p>}
                </div>
              ))}
              {!d.checks?.records && <p className="text-sm text-slate-600">Press “Check again” to see the records.</p>}
              {emailService && !['smtp', 'test'].includes(emailService) && <p className="text-sm text-slate-600">DKIM is set up at {({ resend: 'Resend', ses: 'Amazon SES', postal: 'Postal', n8n_email: 'the service your workflow uses' } as Record<string, string>)[emailService] ?? emailService}. Add their records too.</p>}
            </div>
          ) : (
            <div className="space-y-3 text-sm text-slate-700"><p>1. Add this domain to the project at your hosting company (in Vercel: Settings, Domains).</p><p>2. Point it there with a CNAME record:</p><CopyText value={`${d.hostname}  CNAME  ${target}`} />{d.checks?.found && <p className="text-xs text-slate-500">Found now: {d.checks.found}</p>}<p className="flex items-center gap-2">3. Prove that it is yours with a TXT record:{d.checks?.proven && <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-label="In place" />}</p><CopyText value={`_mk-verify.${d.hostname}`} label="Copy the name" /><CopyText value={d.verify_token} label="Copy the value" /><p className="flex items-center gap-1.5"><Globe className="h-4 w-4" aria-hidden /> Press “Check again”, then choose this domain in the settings of a landing page.</p></div>
          )}
        </Panel>
      ))}
    </div>
  );
}

function Team({ workspace: w, members, invites, me, role }: Props) {
  const [email, setEmail] = useState('');
  const [as, setAs] = useState<'admin' | 'editor' | 'viewer'>('editor');
  const [link, setLink] = useState('');
  const { busy, run } = useAct();
  return (
    <div className="space-y-6">
      <Panel title="Invite someone">
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); run(() => inviteMember(email, as), { done: (r) => (r.sent ? `Invitation sent to ${email}.` : 'Invitation made. Send the link yourself.'), then: (r) => { setLink(r.link); setEmail(''); } }); }}>
          <div className="min-w-[14rem] flex-1"><TextField label="Email address" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div className="w-full sm:w-72"><SelectField label="Role" value={as} onChange={(e) => setAs(e.target.value as 'editor')} options={ROLES} /></div>
          <Btn type="submit" busy={busy}>Invite</Btn>
        </form>
        {link && <div className="mt-4"><p className="mb-1.5 text-sm text-slate-600">Only the invited person should get this link. It works once, for seven days.</p><CopyText value={link} /></div>}
      </Panel>
      <Panel title="People">
        <ul className="divide-y divide-slate-100">
          {members.map((x) => (
            <li key={x.user_id} className="flex flex-wrap items-center gap-3 py-3">
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-900">{x.email}{x.user_id === me && ' (you)'}</span><span className="text-xs text-slate-500">Since {day(x.created_at, w.timezone)}</span></span>
              {x.role === 'owner' ? <Badge tone="blue">Owner</Badge> : <><select aria-label={`Role of ${x.email}`} value={x.role} disabled={busy || (x.role === 'admin' && role !== 'owner' && x.user_id !== me)} onChange={(e) => run(() => changeMember(x.user_id, e.target.value as 'editor'), { done: 'Role changed.' })} className="h-9 rounded-lg border border-slate-300 bg-white px-2 pr-7 text-sm">{ROLES.map((r) => <option key={r.value} value={r.value}>{r.label.split(':')[0]}</option>)}</select><ConfirmBtn small variant="ghost" title={`Remove ${x.email}?`} text="They lose access right away. Their work stays." confirm="Remove" aria-label={`Remove ${x.email}`} onConfirm={() => run(() => changeMember(x.user_id, 'remove'), { done: 'Removed.' })}><Trash2 className="h-4 w-4" aria-hidden /></ConfirmBtn></>}
            </li>
          ))}
          {invites.map((x) => <li key={x.id} className="flex flex-wrap items-center gap-3 py-3 text-sm"><span className="min-w-0 flex-1 truncate text-slate-700">{x.email} <span className="text-slate-500">invited as {x.role}, until {day(x.expires_at, w.timezone)}</span></span><Btn small variant="ghost" busy={busy} onClick={() => run(() => cancelInvite(x.id), { done: 'Invitation withdrawn.' })}>Withdraw</Btn></li>)}
        </ul>
      </Panel>
    </div>
  );
}

function Website({ workspace: w, trackingKey, site }: Props) {
  const [hosts, setHosts] = useState((w.settings.site_hosts ?? []).join('\n'));
  const { busy, run } = useAct();
  return (
    <div className="space-y-6">
      <Panel title="Tracking script">
        <p className="mb-3 text-sm text-slate-600">Put this on your website, just before <code>&lt;/body&gt;</code>. Visits then appear in the history of people who came from one of your messages, and can start journeys. Nobody else is followed. If you use a cookie banner, add <code>data-consent=&quot;wait&quot;</code> and let the banner call <code>mk.consent(true)</code> once someone agrees.</p>
        <CopyText block value={`<script async src="${site}/marketing/track.js" data-key="${trackingKey}"></script>`} />
        <form className="mt-5 space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => saveWorkspace({ settings: { site_hosts: hosts.split(/[\s,]+/).map((h) => h.replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter(Boolean) } }), { done: 'Websites saved.' }); }}>
          <AreaField label="Your websites" value={hosts} onChange={(e) => setHosts(e.target.value)} placeholder={'example.com\nshop.example.com'} hint="One per line. Links to these sites carry a visitor code, so a click in an email is recognised on the site." />
          <Btn type="submit" busy={busy}>Save websites</Btn>
        </form>
      </Panel>
      <Panel title="Public pages"><div className="space-y-3"><CopyText value={`${site}/n/${w.slug}`} />{!w.settings.archive_public && <p className="text-sm text-slate-600">The archive of past campaigns. It is off until you switch it on under Sending rules.</p>}<CopyText value={`${site}/p/${w.slug}/your-page`} /><p className="text-sm text-slate-600">Landing pages.</p></div></Panel>
    </div>
  );
}

function Privacy() {
  const [address, setAddress] = useState('');
  const { busy, run } = useAct();
  return (
    <div className="space-y-6">
      <Panel title="Do not contact">
        <p className="mb-4 text-sm text-slate-600">People who unsubscribe, bounce or complain are put here by themselves, and stay blocked even when they are imported again.</p>
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); run(() => suppressAddress(address, true), { done: `${address} will not be contacted.`, then: () => setAddress('') }); }}><div className="min-w-[14rem] flex-1"><TextField label="Email address" type="email" required value={address} onChange={(e) => setAddress(e.target.value)} /></div><Btn type="submit" busy={busy}>Block address</Btn><Btn variant="secondary" busy={busy} disabled={!address} onClick={() => run(() => suppressAddress(address, false), { done: 'Unblocked.', then: () => setAddress('') })}>Unblock</Btn></form>
      </Panel>
      <Panel title="Data requests">
        <p className="mb-4 text-sm text-slate-600">Open a contact to download everything stored about them, or to erase them. You can also download everything in this workspace.</p>
        <a className={buttonClass('secondary')} href="/studio/marketing/export?what=workspace">Download all data</a>
      </Panel>
    </div>
  );
}
