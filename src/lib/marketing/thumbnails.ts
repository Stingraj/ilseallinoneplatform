import 'server-only';
import { renderEmail, renderPage } from './render';
import { cleanHtml } from './sanitize';
import type { Design, Workspace } from './types';

/** The real rendering of a design, for small previews on template cards. */
export function thumbnail(design: Design, workspace: Workspace, kind: 'email' | 'page' = 'email'): string {
  const values = { first_name: 'Alex', name: 'Alex Morgan', company: workspace.name, year: String(new Date().getFullYear()) };
  const branded = { ...design, theme: { ...design.theme } };
  return kind === 'page' ? renderPage(branded, { sanitize: cleanHtml, site: '', title: '', values, forms: {} }) : renderEmail(branded, { sanitize: cleanHtml, site: '', subject: '', preheader: '', values, footer: { company: workspace.name, address: workspace.postal_address ?? '' } });
}
