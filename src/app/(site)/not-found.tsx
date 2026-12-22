import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="site-container flex flex-1 flex-col items-center justify-center py-24 text-center">
      <h1 className="display-lg">This page could not be found.</h1>
      <Link href="/artworks" className="mt-8 py-2 font-display text-[13px] font-bold uppercase underline underline-offset-4">See the works</Link>
    </div>
  );
}
