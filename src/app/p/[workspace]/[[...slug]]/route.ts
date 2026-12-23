import { must, rpc, service, siteUrl } from '@/lib/marketing/db';
import { productName } from '@/lib/marketing/engine/compose';
import { walk } from '@/lib/marketing/design';
import { formHtml, liveForm, missingPage, PAGE_HEADERS, pickVariant } from '@/lib/marketing/public';
import { renderPage } from '@/lib/marketing/render';
import { cleanHtml } from '@/lib/marketing/sanitize';
import { themeOf } from '@/lib/marketing/render';
import type { MkPage, Product, Workspace } from '@/lib/marketing/types';
import { isScanner } from '@/lib/marketing/ua';

export const dynamic = 'force-dynamic';

/** Landing pages: /p/<workspace>/<page>, or the root of a customer's own domain (rewritten to /p/_domain/… by next.config). */
export async function GET(request: Request, { params }: { params: Promise<{ workspace: string; slug?: string[] }> }) {
  const { workspace: key, slug } = await params;
  const host = (request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? '').split(':')[0].toLowerCase();
  const own = key === '_domain';
  let page: MkPage | null = null;
  let workspace: Workspace | null = null;
  if (own) {
    const domain = await must<{ id: string; workspace_id: string } | null>(service().from('mk_domains').select('id, workspace_id').eq('hostname', host).eq('kind', 'web').eq('status', 'verified').maybeSingle());
    if (!domain) return missingPage();
    const pages = await must<MkPage[]>(service().from('mk_pages').select('*').eq('domain_id', domain.id).eq('status', 'live').order('created_at'));
    page = slug?.length ? pages.find((p) => p.slug === slug[0]) ?? null : pages.find((p) => p.slug === 'home') ?? pages[0] ?? null;
    workspace = await must<Workspace>(service().from('mk_workspaces').select('*').eq('id', domain.workspace_id).single());
  } else if (slug?.length === 1) {
    workspace = await must<Workspace | null>(service().from('mk_workspaces').select('*').eq('slug', key).maybeSingle());
    if (workspace) page = await must<MkPage | null>(service().from('mk_pages').select('*').eq('workspace_id', workspace.id).eq('slug', slug[0]).eq('status', 'live').maybeSingle());
  }
  if (!page?.design || !workspace || workspace.status !== 'active') return missingPage();

  const site = siteUrl();
  const saved = new RegExp(`mkp_${page.id}=([ab])`).exec(request.headers.get('cookie') ?? '')?.[1];
  const variant = page.variant ? pickVariant(page.variant.split, saved) : 'a';
  const design = variant === 'b' && page.variant ? page.variant.design : page.design;

  const ids = new Set<string>();
  let wanted = 0;
  walk(design.blocks, (block) => {
    if (block.type === 'form' && block.props.form_id) ids.add(String(block.props.form_id));
    if (block.type === 'recommendations') wanted = Math.max(wanted, Number(block.props.count) || 3);
  });
  const theme = themeOf(design);
  const forms: Record<string, string> = {};
  for (const id of ids) {
    const found = await liveForm(id);
    if (!found || found.workspace.id !== workspace.id) continue;
    const pick = found.form.variant ? pickVariant(found.form.variant.split, undefined) : 'a';
    const themed = { ...found.form, content: { accent: theme.accent, accentText: theme.accentText, ...found.form.content } };
    // The hidden field lets the submission count as a conversion of this page and version.
    forms[id] = formHtml(themed, pick).replace(/(<form\b[^>]*>)/, `$1<input type="hidden" name="_page" value="${page.id}:${variant}">`);
    if (!isScanner(request.headers.get('user-agent'))) await rpc('mk_count', { ws: workspace.id, p_entity: found.form.id, p_variant: pick, p_views: 1, p_conversions: 0 });
  }
  const recommendations = wanted ? await must<Product[]>(service().from('mk_products').select('*').eq('workspace_id', workspace.id).eq('in_stock', true).order('updated_at', { ascending: false }).limit(wanted)) : undefined;
  if (!isScanner(request.headers.get('user-agent'))) await rpc('mk_count', { ws: workspace.id, p_entity: page.id, p_variant: variant, p_views: 1, p_conversions: 0 });

  const hidden = Boolean(workspace.white_label.hide_branding) || workspace.is_studio;
  const html = renderPage(design, {
    sanitize: cleanHtml, site, forms, recommendations, title: page.seo.title || page.name, description: page.seo.description, image: page.seo.image, noindex: page.seo.noindex,
    canonical: own ? `https://${host}/${slug?.[0] ?? ''}` : `${site}/p/${workspace.slug}/${page.slug}`, credit: hidden ? undefined : `Made with ${productName()}`,
    values: { company: workspace.name, year: String(new Date().getFullYear()) },
    script: `<script src="${site}/marketing/form.js" defer></script><script src="${site}/marketing/track.js" data-key="${workspace.tracking_key}" defer></script>`,
  });
  const headers = new Headers(PAGE_HEADERS);
  if (!page.seo.noindex) headers.delete('x-robots-tag');
  headers.set('referrer-policy', 'strict-origin-when-cross-origin');
  headers.set('content-security-policy', `default-src 'none'; style-src 'unsafe-inline'; img-src https: http: data:; script-src ${site}/marketing/; connect-src ${site}; form-action ${site}; base-uri 'none'; frame-ancestors 'self'`);
  if (page.variant) headers.append('set-cookie', `mkp_${page.id}=${variant}; Path=/; Max-Age=2592000; SameSite=Lax; Secure; HttpOnly`);
  return new Response(html, { headers });
}
