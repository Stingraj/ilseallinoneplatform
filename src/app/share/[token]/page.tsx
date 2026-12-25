import type { Metadata } from 'next';
import Link from 'next/link';
import { PasscodeForm } from '@/components/site/passcode-form';
import { PrivateShell } from '@/components/site/private-shell';
import { SITE } from '@/lib/site/config';
import { openShare } from '@/lib/shares/server';
import { dayIn, longDay } from '@/lib/studio/dates';
import { formatBytes } from '@/lib/tools/format';
import { unlockShare } from './actions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Files for you', robots: { index: false, follow: false }, referrer: 'no-referrer' };

const CLOSED = { not_found: 'This link is not valid', expired: 'This link has expired', revoked: 'This link was withdrawn', unavailable: 'The files are not available right now' };

export default async function SharePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ missing?: string }> }) {
  const [{ token }, { missing }] = await Promise.all([params, searchParams]);
  const share = await openShare(token);
  if (share.kind === 'passcode') {
    return (
      <PrivateShell label="Files for you">
        <h1 className="display-lg max-w-3xl">{share.title}</h1>
        <p className="mt-6 max-w-md leading-7">Please enter the passcode you received with this link.</p>
        <PasscodeForm action={unlockShare.bind(null, token)} />
      </PrivateShell>
    );
  }
  if (share.kind !== 'open') {
    return (
      <PrivateShell label="Files for you">
        <h1 className="display-lg max-w-3xl">{CLOSED[share.kind]}</h1>
        <p className="mt-6 max-w-md leading-7">If you were expecting files here, please ask the studio for a new link.</p>
        <Link href="/contact" className="site-button mt-8">Write to the studio</Link>
      </PrivateShell>
    );
  }
  return (
    <PrivateShell label="Files for you">
      <h1 className="display-lg max-w-3xl">{share.title}</h1>
      {share.message && <p className="mt-6 max-w-2xl whitespace-pre-line leading-7">{share.message}</p>}
      {missing && <p role="alert" className="mt-6 text-signal">That file could not be found. Please ask the studio to send it again.</p>}
      <ul className="mt-10 max-w-3xl divide-y divide-ink/15 border-y border-ink/15">
        {share.items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-4">
            <span className="min-w-0">
              <span className="block break-words">{item.name}</span>
              <span className="text-sm text-stone">{item.artwork ? 'Picture of the work' : formatBytes(item.size ?? NaN)}</span>
            </span>
            {/* Not a Next.js link: it answers with a file. */}
            <a href={`/share/${token}/${item.id}`} className="site-button h-10 px-5">Download</a>
          </li>
        ))}
      </ul>
      {!share.items.length && <p className="mt-6">There are no files here yet.</p>}
      {share.expiresAt && <p className="mt-6 text-sm text-stone">Available until {longDay(dayIn('UTC', share.expiresAt))}.</p>}
      <p className="mt-4 max-w-xl text-sm leading-6 text-stone">Pictures © {SITE.artistName}. Please name the artist, and ask before using them for anything else.</p>
    </PrivateShell>
  );
}
