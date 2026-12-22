import type { Metadata } from 'next';
import Link from 'next/link';
import { ArtworkImage } from '@/components/site/artwork-image';
import { SITE } from '@/lib/site/config';
import { getPublicProfile } from '@/lib/website/public-artwork-service';

export const metadata: Metadata = { title: 'About', description: `Biography and artist statement of ${SITE.artistName}.` };
export const revalidate = 300;

function Paragraphs({ text }: { text: string }) {
  return (
    <>
      {text.split(/\n\s*\n/).map((paragraph, index) => (
        <p key={index}>{paragraph.trim()}</p>
      ))}
    </>
  );
}

export default async function AboutPage() {
  const profile = await getPublicProfile();
  const name = profile?.fullName && profile.fullName !== 'Elsa' ? profile.fullName : SITE.artistName;

  return (
    <div className="pb-28 pt-8 sm:pt-14">
      <div className="site-container grid gap-14 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <h1 className="display-xl">{name}</h1>
          {(profile?.location || profile?.nationality) && (
            <p className="mt-4 text-stone">{[profile.nationality, profile.location].filter(Boolean).join(' · ')}</p>
          )}
          {profile?.photoUrl && (
            <div className="relative mt-12 aspect-[4/5] max-w-md overflow-hidden">
              <ArtworkImage src={profile.photoUrl} alt={`Portrait of ${name}`} sizes="(min-width: 1024px) 40vw, 100vw" eager />
            </div>
          )}
        </div>

        <div className="space-y-16 lg:col-span-6 lg:col-start-7 lg:pt-6">
          {profile?.statement && (
            <section aria-labelledby="statement">
              <h2 id="statement" className="eyebrow mb-6">Statement</h2>
              <div className="space-y-6 font-display text-lg leading-relaxed sm:text-xl sm:leading-relaxed">
                <Paragraphs text={profile.statement} />
              </div>
            </section>
          )}
          {profile?.bio && (
            <section aria-labelledby="biography">
              <h2 id="biography" className="eyebrow mb-6">Biography</h2>
              <div className="space-y-5 text-[16px] leading-8 text-ink">
                <Paragraphs text={profile.bio} />
              </div>
            </section>
          )}
          {!profile?.bio && !profile?.statement && (
            <p className="text-stone">The biography is being updated.</p>
          )}
          <Link href="/contact" className="site-button">
            Write to the studio
          </Link>
        </div>
      </div>
    </div>
  );
}
