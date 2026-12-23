'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createWorkspace } from '@/app/actions/marketing-admin';
import { Btn, TextField, useAct } from '@/components/marketing/ui';

export function StartForm({ studio }: { studio: boolean }) {
  const [name, setName] = useState(studio ? 'Ilse Sørensen Murdock' : '');
  const { busy, run } = useAct();
  const router = useRouter();
  return (
    <form className="studio-card space-y-5 p-6" onSubmit={(e) => { e.preventDefault(); run(() => createWorkspace(name), { then: () => router.push('/studio/marketing') }); }}>
      <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} hint={studio ? 'This is the studio’s own workspace. Your collectors and artworks are linked to it, and it has no limits.' : 'People see this name as the sender.'} />
      <Btn type="submit" busy={busy}>Create workspace</Btn>
    </form>
  );
}
