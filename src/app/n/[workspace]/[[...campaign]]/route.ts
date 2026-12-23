import { must, service, siteUrl } from '@/lib/marketing/db';
import { campaignContent, compose } from '@/lib/marketing/engine/compose';
import { escapeHtml as esc } from '@/lib/marketing/merge';
import { missingPage, PAGE_HEADERS, publicPage } from '@/lib/marketing/public';
import type { Campaign, Workspace } from '@/lib/marketing/types';

export const dynamic = 'force-dynamic';

/** The public archive of sent newsletters, when a workspace has switched it on. */
export async function GET(_: Request, { params }: { params: Promise<{ workspace: string; campaign?: string[] }> }) {
  const { workspace: slug, campaign } = await params;
  const workspace = await must<Workspace | null>(service().from('mk_workspaces').select('*').eq('slug', slug).eq('status', 'active').maybeSingle());
  if (!workspace?.settings.archive_public) return missingPage();
  const shown = () => service().from('mk_campaigns').select('*').eq('workspace_id', workspace.id).eq('channel', 'email').eq('status', 'sent').eq('show_in_archive', true);
  if (campaign?.length) {
    if (!/^[0-9a-f-]{36}$/.test(campaign[0])) return missingPage();
    const row = await must<Campaign | null>(shown().eq('id', campaign[0]).maybeSingle());
    if (!row) return missingPage();
    const { html } = await compose({ workspace, content: campaignContent(row, workspace, row.ab?.winner ?? null, null), contact: null, forWeb: true });
    return new Response(html, { headers: { ...PAGE_HEADERS, 'content-security-policy': "default-src 'none'; img-src https: http: data:; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'self'" } });
  }
  const rows = await must<Pick<Campaign, 'id' | 'subject' | 'finished_at'>[]>(shown().order('finished_at', { ascending: false }).limit(100));
  const date = (value: string | null) => (value ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(value)) : '');
  return publicPage({ title: `${workspace.name}: past letters`, workspace, body: rows.length ? rows.map((r) => `<p><a href="${siteUrl()}/n/${workspace.slug}/${r.id}">${esc(r.subject.replace(/\{\{[^}|]*\|?([^}]*)\}\}/g, '$1').trim() || 'Letter')}</a><br><small>${date(r.finished_at)}</small></p>`).join('') : '<p>Nothing has been sent yet.</p>' });
}
