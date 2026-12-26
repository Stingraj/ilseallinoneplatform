import { ExternalLink } from 'lucide-react';
import { PageHeader } from '@/components/studio/page-header';
import { SetupNotice } from '@/components/studio/setup-notice';
import { Button } from '@/components/ui/button';
import { SITE } from '@/lib/site/config';
import { EXTRAS_HINT, isMissingSchema, requireOwnerPage } from '@/lib/studio/data';
import { Links } from './links';

export const dynamic = 'force-dynamic';

export default async function LinksPage() {
  const client = await requireOwnerPage();
  const { data, error } = await client.from('website_links').select('id, label, url, is_visible').order('sort_order').order('created_at');
  return (
    <div className="space-y-6">
      <PageHeader
        title="Link in bio"
        description={`One page for your Instagram profile: ${SITE.url.replace(/^https?:\/\//, '')}/links. Your own links come first. Works, exhibitions, contact and the newsletter are always there.`}
        actions={<Button asChild variant="outline"><a href="/links" target="_blank" rel="noreferrer"><ExternalLink className="mr-2 h-4 w-4" aria-hidden />See the page</a></Button>}
      />
      {error ? <SetupNotice title="Your own links are not ready yet">{isMissingSchema(error) ? EXTRAS_HINT : error.message}</SetupNotice> : <Links rows={data} />}
    </div>
  );
}
