'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

/** Runs something on the server, says how it went, and shows the new state. */
export function useAct() {
  const router = useRouter();
  const [busy, start] = useTransition();
  const act = <T extends { success: boolean; error?: string | null }>(work: () => Promise<T>, done: string, then?: (result: T) => void) =>
    start(async () => {
      const result = await work().catch(() => null);
      if (!result?.success) return void toast.error(result ? result.error ?? 'That did not work. Please try again.' : 'No answer from the studio. Check the connection and try again.');
      toast.success(done);
      then?.(result);
      router.refresh();
    });
  return { act, busy };
}
