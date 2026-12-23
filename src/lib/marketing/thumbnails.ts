import 'server-only';
import { walk } from './design';
import { money, renderEmail, renderPage } from './render';
import { cleanHtml } from './sanitize';
import type { Design, Product, Workspace } from './types';

type Example = Pick<Product, 'title' | 'image_url' | 'price' | 'currency' | 'url'>;
/** The real rendering of a design, for small previews on template cards. Empty picture places show the workspace's own products. */
export function thumbnail(original: Design, workspace: Workspace, kind: 'email' | 'page' = 'email', examples: Example[] = []): string {
  const design = structuredClone(original);
  const pictures = examples.filter((p) => p.image_url);
  let n = 0;
  if (pictures.length) walk(design.blocks, (b) => {
    if (b.type === 'image' && !b.props.src) b.props.src = pictures[n++ % pictures.length].image_url;
    if (b.type === 'product' && !b.props.image) { const p = pictures[n++ % pictures.length]; Object.assign(b.props, { image: p.image_url, title: b.props.title || p.title, price: b.props.price || (p.price === null ? '' : money(p.price, p.currency)) }); }
  });
  const values = { first_name: 'Alex', name: 'Alex Morgan', company: workspace.name, year: String(new Date().getFullYear()) };
  return kind === 'page' ? renderPage(design, { sanitize: cleanHtml, site: '', title: '', values, forms: {}, recommendations: pictures.slice(0, 3) }) : renderEmail(design, { sanitize: cleanHtml, site: '', subject: '', preheader: '', values, recommendations: pictures.slice(0, 3), footer: { company: workspace.name, address: workspace.postal_address ?? '' } });
}
