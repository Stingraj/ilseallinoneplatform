import type { ReactNode } from 'react';

/** The plain page around everything that happens before someone is inside a workspace: joining, signing up, giving an app access. */
export function Door({ title, children, wide, name }: { title: string; children: ReactNode; wide?: boolean; name?: string }) {
  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 px-4 py-12 text-slate-900">
      <main className={wide ? 'w-full max-w-lg' : 'w-full max-w-md'}>
        <p className="mb-6 text-center font-studio text-lg font-bold tracking-tight">{name ?? (process.env.NEXT_PUBLIC_PLATFORM_NAME || 'Linnet')}</p>
        <div className="studio-card space-y-5 p-7"><h1 className="font-studio text-2xl font-bold tracking-tight">{title}</h1>{children}</div>
      </main>
    </div>
  );
}
