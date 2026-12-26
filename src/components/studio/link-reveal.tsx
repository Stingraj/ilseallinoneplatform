'use client';

import { Copy } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/** A private link right after it was made. Only its hash is stored, so this is the one time it can be shown. */
export function LinkReveal({ link, note, onDone }: { link: string; note?: string; onDone: () => void }) {
  const copy = () => navigator.clipboard.writeText(link).then(() => toast.success('Link copied'), () => toast.error('Select the link and copy it by hand.'));
  return (
    <div role="status" className="w-full space-y-3 rounded-2xl bg-[#FFF3EB] p-4">
      <p className="text-sm font-semibold text-slate-900">Copy this link now. For security it is shown only once.</p>
      <div className="flex gap-2">
        <Input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Private link" />
        <Button type="button" variant="outline" onClick={copy}><Copy className="h-4 w-4" aria-hidden /><span className="sr-only">Copy</span></Button>
      </div>
      {note && <p className="text-sm text-red-700">{note}</p>}
      <Button type="button" size="sm" variant="ghost" onClick={onDone}>Done</Button>
    </div>
  );
}
