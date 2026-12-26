import { Share2 } from 'lucide-react';
import { EmptyState } from '@/components/studio/empty-state';
import { Badge } from '@/components/studio/field';
import { PageHeader } from '@/components/studio/page-header';
import { SetupNotice } from '@/components/studio/setup-notice';
import { ownPicture } from '@/lib/pdf/images';
import { EXTRAS_HINT, isMissingSchema, requireOwnerPage } from '@/lib/studio/data';
import { dayIn, longDay } from '@/lib/studio/dates';
import { studioSettings } from '@/lib/studio/settings';
import { roomState } from '@/lib/viewing-rooms/tokens';
import { NewShare, ShareActions } from './shares';

export const dynamic = 'force-dynamic';

const STATE = { open: ['good', 'Open'], expired: ['quiet', 'Expired'], revoked: ['quiet', 'Withdrawn'], inactive: ['quiet', 'Closed'] } as const;
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export default async function SharesPage() {
  const client = await requireOwnerPage();
  const [shares, artworks, contacts, settings] = await Promise.all([
    client.from('file_shares').select('id, title, created_at, expires_at, revoked_at, passcode, contacts(name), file_share_items(file_name), file_share_downloads(created_at)').order('created_at', { ascending: false }),
    client.from('artworks').select('id, title, image_url').not('image_url', 'is', null).order('title'),
    client.from('contacts').select('id, name').order('name'),
    studioSettings(client),
  ]);
  const day = (at: string) => longDay(dayIn(settings.timezone, at), settings.locale);

  return (
    <div className="space-y-6">
      <PageHeader title="Share files" description="Send pictures, a press kit or documents with a private link. It can end on a day you choose, ask for a passcode, and be withdrawn at any time." />
      {shares.error && <SetupNotice title="File sharing is not ready yet">{isMissingSchema(shares.error) ? EXTRAS_HINT : shares.error.message}</SetupNotice>}
      {!shares.error && (
        <div className="grid gap-6 xl:grid-cols-5">
          <section className="studio-card h-fit p-6 xl:col-span-2" aria-labelledby="new-share">
            <h2 id="new-share" className="mb-5 font-studio text-lg font-semibold">New link</h2>
            <NewShare artworks={(artworks.data ?? []).filter((a) => ownPicture(a.image_url))} contacts={contacts.data ?? []} />
          </section>
          <section className="xl:col-span-3" aria-labelledby="shares">
            <h2 id="shares" className="sr-only">Links</h2>
            {shares.data.length === 0 ? (
              <EmptyState icon={Share2} title="Nothing shared yet">Choose some files, and send the link to a gallery, a journalist or a collector.</EmptyState>
            ) : (
              <ul className="space-y-3">
                {shares.data.map((s) => {
                  const state = roomState({ is_active: true, revoked_at: s.revoked_at, expires_at: s.expires_at });
                  const downloads = s.file_share_downloads.map((d) => d.created_at).sort();
                  const contact = s.contacts as unknown as { name: string } | null;
                  return (
                    <li key={s.id} className="studio-card flex flex-col gap-3 p-4">
                      <div>
                        <p className="font-semibold text-slate-900">{s.title} <Badge tone={STATE[state][0]}>{STATE[state][1]}</Badge></p>
                        <p className="text-xs text-slate-500">{[contact?.name, count(s.file_share_items.length, 'file'), day(s.created_at), s.expires_at && `until ${day(s.expires_at)}`, s.passcode && `passcode: ${s.passcode}`].filter(Boolean).join(' · ')}</p>
                        <p className="mt-1 text-xs text-slate-500">{downloads.length ? `${count(downloads.length, 'download')}, the last on ${day(downloads.at(-1)!)}` : 'Not downloaded yet'}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2"><ShareActions id={s.id} title={s.title} open={state === 'open'} /></div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
