'use server';

import { cookies } from 'next/headers';
import { getOwnerClient } from '@/lib/auth/require-owner';
import { literal } from '@/lib/app/mail';
import { WORKSPACE_COOKIE } from '@/lib/marketing/context';
import { createBlock, emptyDesign } from '@/lib/marketing/design';
import { escapeHtml } from '@/lib/marketing/merge';
import type { Workspace } from '@/lib/marketing/types';
import { ownPicture } from '@/lib/pdf/images';
import { SITE } from '@/lib/site/config';
import { EXTRAS_HINT, isMissingSchema } from '@/lib/studio/data';
import { worksOfShow } from '@/lib/studio/exhibitions';
import { formatExhibitionDates } from '@/lib/website/dates';

type Invitation = { success: boolean; error?: string | null; campaign?: string };
const PICTURES = 3;

/** Writes the invitation as a draft campaign in the studio's own marketing. Sending it is a step of its own, over there. */
export async function writeInvitationAction(id: string): Promise<Invitation> {
  const { client, error } = await getOwnerClient();
  if (!client) return { success: false, error };
  const [{ data: show, error: missing }, spaces] = await Promise.all([
    client.from('exhibitions').select('*').eq('id', id).maybeSingle(),
    client.from('mk_workspaces').select('*').eq('is_studio', true).eq('status', 'active').limit(1),
  ]);
  if (!show) return { success: false, error: missing?.message ?? 'This exhibition was deleted in the meantime.' };
  if (!('invitation_campaign_id' in show)) return { success: false, error: EXTRAS_HINT };
  const workspace = spaces.data?.[0] as Workspace | undefined;
  if (!workspace) return { success: false, error: spaces.error && !isMissingSchema(spaces.error) ? spaces.error.message : 'Open Marketing once first, to set up your studio there. Then come back.' };

  // Everybody can open these pictures and pages, so only works that are on the website go into an email.
  const works = await worksOfShow(client, id);
  const { data: open } = works.length ? await client.from('website_artworks').select('id').in('id', works.map((w) => w.id)) : { data: [] };
  const shown = works.filter((w) => open?.some((o) => o.id === w.id));
  const cover = ownPicture(show.cover_image_url) && !works.some((w) => w.image_url === show.cover_image_url && !shown.includes(w)) ? show.cover_image_url : null;
  const pictures = shown.filter((w) => ownPicture(w.image_url) && w.image_url !== cover).slice(0, cover ? PICTURES - 1 : PICTURES);

  const say = (text: string) => literal(escapeHtml(text));
  const when = formatExhibitionDates({ startDate: show.start_date, endDate: show.end_date });
  const where = [show.venue, show.location].filter(Boolean).join(', ');
  const page = show.is_published && show.slug ? `${SITE.url}/exhibitions/${show.slug}` : show.external_url ?? `${SITE.url}/exhibitions`;
  const design = {
    ...emptyDesign(workspace.brand ?? {}),
    blocks: [
      ...(cover ? [createBlock('image', { src: cover, alt: show.title, href: page })] : []),
      createBlock('heading', { text: literal(show.title), align: 'center' }),
      createBlock('text', { align: 'center', html: [when && `<p><strong>${say(when)}</strong></p>`, where && `<p>${say(where)}</p>`].filter(Boolean).join('') || '<p>Day, time and place</p>' }),
      ...(show.description?.trim() ? [createBlock('text', { html: String(show.description).trim().split(/\n\s*\n/).map((p: string) => `<p>${say(p.trim()).replace(/\n/g, '<br>')}</p>`).join('') })] : []),
      ...pictures.map((w) => createBlock('image', { src: w.image_url, alt: w.title, href: page })),
      createBlock('button', { text: 'See the exhibition', href: page, align: 'center' }),
    ],
  };
  const { data: campaign, error: problem } = await client.from('mk_campaigns').insert({
    workspace_id: workspace.id, name: `Invitation: ${show.title}`.slice(0, 200), channel: 'email', kind: 'regular', design,
    subject: literal(`You are invited: ${show.title}`).slice(0, 300), preheader: literal([when, where].filter(Boolean).join(', ')).slice(0, 300),
  }).select('id').single();
  if (problem) return { success: false, error: problem.message };
  const { error: link } = await client.from('exhibitions').update({ invitation_campaign_id: campaign.id }).eq('id', id);
  if (link) console.error('Invitation written, but not remembered with the exhibition', link.message);
  return openInvitationAction(campaign.id);
}

/** The campaign belongs to the studio's own workspace, so that one has to be the open one. */
export async function openInvitationAction(campaign: string): Promise<Invitation> {
  const { client, error } = await getOwnerClient();
  if (!client) return { success: false, error };
  const { data } = await client.from('mk_campaigns').select('workspace_id').eq('id', campaign).maybeSingle();
  if (!data) return { success: false, error: 'This invitation was deleted under Marketing. Reload the page to write a new one.' };
  (await cookies()).set(WORKSPACE_COOKIE, data.workspace_id, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 31_536_000, secure: process.env.NODE_ENV === 'production' });
  return { success: true, campaign };
}
