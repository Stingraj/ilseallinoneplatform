'use client';

import { useState } from 'react';
import { switchWorkspace } from '@/app/actions/marketing';
import { approveOauth } from '@/app/actions/marketing-admin';
import { Btn, SelectField, useAct } from '@/components/marketing/ui';

export function Consent({ request, workspaces, current }: { request: { client_id: string; redirect_uri: string; scope: string; state: string; code_challenge: string }; workspaces: { id: string; name: string }[]; current: string }) {
  const [workspace, setWorkspace] = useState(workspaces.some((w) => w.id === current) ? current : workspaces[0].id);
  const [error, setError] = useState('');
  const { busy, run } = useAct();
  const refuse = () => { const back = new URL(request.redirect_uri); back.searchParams.set('error', 'access_denied'); if (request.state) back.searchParams.set('state', request.state); window.location.href = back.href; };
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setError(''); run(async () => { await switchWorkspace(workspace); return approveOauth(request); }, { then: (url) => { window.location.href = url; }, failed: setError }); }}>
      <SelectField label="Workspace" value={workspace} onChange={(e) => setWorkspace(e.target.value)} options={workspaces.map((w) => ({ value: w.id, label: w.name }))} />
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-900">{error}</p>}
      <div className="flex gap-2"><Btn type="submit" busy={busy}>Allow</Btn><Btn variant="secondary" disabled={busy} onClick={refuse}>Do not allow</Btn></div>
    </form>
  );
}
