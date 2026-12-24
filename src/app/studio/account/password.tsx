'use client';

import { useState } from 'react';
import { Panel } from '@/components/marketing/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { createClient } from '@/lib/supabase/client';

/** Sets a password, also for somebody who always used links by email, or who came here because they forgot theirs. */
export function Password({ asked, email }: { asked: boolean; email: string }) {
  const [open, setOpen] = useState(asked);
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ good: boolean; text: string } | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (password.length < 10) { setMessage({ good: false, text: 'Use at least 10 characters. A few words in a row are easy to remember.' }); return; }
    setBusy(true);
    setMessage(null);
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password });
    if (error) setMessage({ good: false, text: /reauthenticat|recent/i.test(error.message) ? 'Sign out, sign in again, and then set your new password.' : error.message });
    else {
      // Whoever may have known the old password is out as well.
      await supabase.auth.signOut({ scope: 'others' }).catch(() => undefined);
      setPassword('');
      setOpen(false);
      setMessage({ good: true, text: 'Your new password is saved. Other devices have to sign in again.' });
    }
    setBusy(false);
  }

  return (
    <Panel title="Password">
      <div className="space-y-4">
        {message && <p role={message.good ? 'status' : 'alert'} className={message.good ? 'rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900' : 'rounded-xl bg-red-50 p-3 text-sm text-red-800'}>{message.text}</p>}
        {!open ? (
          <><p className="text-sm text-slate-600">You need one to sign in to the app on your phone. If you always sign in with a link by email, set one here.</p><Button type="button" variant="outline" onClick={() => { setOpen(true); setMessage(null); }}>Set a new password</Button></>
        ) : (
          <form onSubmit={save} className="space-y-4">
            <input type="hidden" name="username" autoComplete="username" value={email} readOnly />
            <div className="space-y-2">
              <Label htmlFor="new-password">New password</Label>
              <Input id="new-password" type={shown ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus={asked} required />
              <label className="flex min-h-8 items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} className="h-4 w-4" /> Show it</label>
            </div>
            <Button type="submit" disabled={busy}>Save the password</Button>
          </form>
        )}
      </div>
    </Panel>
  );
}
