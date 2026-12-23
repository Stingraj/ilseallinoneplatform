'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { createRecoveryCode, turnOffTwoStep } from '@/app/actions/account';
import { Badge, Btn, CheckField, CopyText, Panel, TextField, useAct } from '@/components/marketing/ui';
import { codeProblem } from '@/lib/auth/code-errors';
import { createClient } from '@/lib/supabase/client';

type Step = { name: 'start' } | { name: 'scan'; factor: string; picture: string; secret: string } | { name: 'confirm'; what: 'off' | 'code' } | { name: 'recovery'; code: string } | { name: 'unsaved' };
const APP = 'Two-step sign-in';

export function TwoStep({ since, recovery, issuer }: { since: string | null; recovery: string | null; issuer: string }) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [step, setStep] = useState<Step>({ name: 'start' });
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [kept, setKept] = useState(false);
  const { busy, run } = useAct();
  const on = Boolean(since) || step.name === 'recovery' || step.name === 'unsaved';
  const show = (next: Step) => { setStep(next); setCode(''); setError(''); setKept(false); };
  const finish = () => { show({ name: 'start' }); router.refresh(); };
  const failed = (text: string) => { setError(text); setCode(''); };

  const begin = () => { setError(''); run(async () => {
    // An attempt that was not finished is in the way of a new one.
    const { data: old } = await supabase.auth.mfa.listFactors();
    for (const f of old?.all ?? []) if (f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: APP, issuer });
    return error ? { ok: false as const, error: codeProblem(error) } : { ok: true as const, data };
  }, { failed: setError, then: (d) => show({ name: 'scan', factor: d.id, picture: d.totp.qr_code, secret: d.totp.secret }) }); };

  const enter = async (factorId: string | undefined) => {
    if (!factorId) return { ok: false as const, error: 'Your authenticator app was not found. Reload the page.' };
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\D/g, '') });
    return error ? { ok: false as const, error: codeProblem(error) } : { ok: true as const, data: undefined };
  };
  const makeRecovery = () => run(createRecoveryCode, { failed: (text) => { setStep({ name: 'unsaved' }); setError(text); }, then: (made) => show({ name: 'recovery', code: made }) });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (step.name === 'scan') run(() => enter(step.factor), { failed, then: makeRecovery });
    if (step.name === 'confirm') run(async () => {
      const { data } = await supabase.auth.mfa.listFactors();
      const entered = await enter(data?.totp[0]?.id);
      return entered.ok && step.what === 'off' ? turnOffTwoStep() : entered;
    }, { failed, done: step.what === 'off' ? 'Two-step sign-in is off.' : undefined, then: step.what === 'off' ? finish : makeRecovery });
  };
  const cancel = () => { if (step.name === 'scan') void supabase.auth.mfa.unenroll({ factorId: step.factor }); show({ name: 'start' }); };

  const problem = error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-900">{error}</p>;
  const form = (button: string, intro: ReactNode) => (
    <form onSubmit={submit} className="space-y-4">
      {intro}
      {problem}
      <TextField label="Code from the app" value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" pattern="\s*(\d\s*){6}" title="6 digits" maxLength={12} required className="max-w-48" />
      <div className="flex flex-wrap gap-2"><Btn type="submit" busy={busy}>{button}</Btn><Btn variant="secondary" onClick={cancel} disabled={busy}>Cancel</Btn></div>
    </form>
  );

  return (
    <Panel title="Two-step sign-in" actions={<Badge tone={on ? 'green' : 'gray'}>{on ? 'On' : 'Off'}</Badge>}>
      {step.name === 'start' && (
        <div className="space-y-4">
          {problem}
          {since ? (
            <>
              <p className="text-sm text-slate-600">On since {since}. After your password, you enter a code from the authenticator app on your phone.</p>
              {recovery ? <p className="text-sm text-slate-600">Your recovery code was made on {recovery}. It is the way in if you lose your phone.</p> : <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">You have no recovery code. If you lose your phone, you cannot get in. Make one now.</p>}
              <div className="flex flex-wrap gap-2"><Btn variant={recovery ? 'secondary' : 'primary'} onClick={() => show({ name: 'confirm', what: 'code' })}>{recovery ? 'Make a new recovery code' : 'Make a recovery code'}</Btn><Btn variant="secondary" onClick={() => show({ name: 'confirm', what: 'off' })}>Turn off</Btn></div>
            </>
          ) : (
            <>
              <p className="text-sm text-slate-600">Protects your account if someone learns your password. After the password, you also enter a code from an app on your phone, such as Google Authenticator, Microsoft Authenticator or 1Password.</p>
              <Btn onClick={begin} busy={busy}>Turn on</Btn>
            </>
          )}
        </div>
      )}
      {step.name === 'scan' && form('Turn on', (
        <ol className="list-decimal space-y-4 pl-5 text-sm text-slate-700">
          <li>
            <p>Open the authenticator app on your phone and scan this picture.</p>
            {/* eslint-disable-next-line @next/next/no-img-element -- drawn by Supabase Auth, as a data address */}
            <img src={step.picture} alt="QR code for your authenticator app" width={248} height={248} className="mt-3 rounded-xl border border-slate-200 bg-white p-2" />
            <details className="mt-2"><summary className="cursor-pointer py-1 text-slate-600">You cannot scan it?</summary><p className="mb-2 mt-1 text-slate-600">Type this key into the app instead:</p><CopyText value={step.secret} label="Copy the key" block /></details>
          </li>
          <li>Enter the 6 digits the app shows. Your other devices will ask for a code too.</li>
        </ol>
      ))}
      {step.name === 'confirm' && form(step.what === 'off' ? 'Turn off' : 'Continue', <p className="text-sm text-slate-600">{step.what === 'off' ? 'After this, your password alone is enough to sign in. Your recovery code stops working too.' : 'To make sure it is you, enter a code first. The old recovery code stops working.'}</p>)}
      {step.name === 'unsaved' && <div className="space-y-4">{problem}<p className="text-sm text-slate-600">Two-step sign-in is on, but your recovery code could not be saved. Without one, a lost phone locks you out.</p><Btn onClick={makeRecovery} busy={busy}>Try again</Btn></div>}
      {step.name === 'recovery' && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">Two-step sign-in is on. This is your recovery code. <strong className="text-slate-900">It is shown only now.</strong> Keep it away from your phone, for example in a password manager or on paper. If you lose your phone, it lets you in.</p>
          <CopyText value={step.code} label="Copy the recovery code" block />
          <CheckField label="I have saved my recovery code" checked={kept} onChange={setKept} />
          <Btn onClick={finish} disabled={!kept}>Done</Btn>
        </div>
      )}
    </Panel>
  );
}
