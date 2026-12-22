'use client';

import { useActionState } from 'react';
import { subscribeNewsletter } from '@/app/(site)/actions';
import { initialFormState } from '@/lib/website/forms';
import { FormGuards } from './form-guards';

export function NewsletterForm() {
  const [state, action, pending] = useActionState(subscribeNewsletter, initialFormState);

  if (state.status === 'success') {
    return <p role="status" className="font-display text-lg">{state.message}</p>;
  }

  return (
    <form key={state.values?.email ?? ''} action={action} className="relative max-w-md space-y-4" noValidate>
      <FormGuards />
      <div className="flex items-end gap-4">
        <label htmlFor="newsletter-email" className="sr-only">Email address</label>
        <input
          id="newsletter-email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="Email address"
          defaultValue={state.values?.email ?? ''}
          required
          className="min-w-0 flex-1 border-0 border-b border-ink/40 bg-transparent px-0 py-3 text-base text-ink placeholder:text-stone focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink"
        />
        <button type="submit" disabled={pending} className="shrink-0 py-3 font-display text-[13px] font-bold uppercase underline-offset-4 hover:underline disabled:opacity-60">
          {pending ? '…' : 'Subscribe'}
        </button>
      </div>
      <label className="flex items-start gap-3 text-xs text-stone">
        <input type="checkbox" name="consent" className="mt-0.5 h-4 w-4 rounded-none" required />
        <span>I would like to receive news about new works and exhibitions, and can unsubscribe at any time.</span>
      </label>
      {state.status === 'error' && <p role="alert" className="text-sm text-signal">{state.message}</p>}
    </form>
  );
}
