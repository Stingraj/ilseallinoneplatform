'use client';

import { useRouter } from 'next/navigation';
import { Cake, HeartHandshake, PackageCheck, Plus, RotateCcw, ShoppingCart, Sprout, UserRoundCheck, type LucideIcon } from 'lucide-react';
import { saveRow } from '@/app/actions/marketing';
import { useAct } from '@/components/marketing/ui';
import { JOURNEY_RECIPES, TRIGGER_INFO } from '@/lib/marketing/engine/automation';
import { emptyDesign } from '@/lib/marketing/design';
import { eachStep } from '@/lib/marketing/steps';
import type { Design, Theme } from '@/lib/marketing/types';

const ICONS: Record<string, LucideIcon> = { welcome: HeartHandshake, cart: ShoppingCart, birthday: Cake, winback: RotateCcw, thanks: PackageCheck, lead: Sprout, onboarding: UserRoundCheck };

export function NewJourney({ brand }: { brand: Partial<Theme> }) {
  const { busy, run } = useAct();
  const router = useRouter();
  const start = (recipe: (typeof JOURNEY_RECIPES)[number] | null) => run(() => {
    const made = recipe?.build() ?? { trigger: { type: 'subscribed' }, steps: [], reentry: 'once' };
    const steps = eachStep(made.steps, (s) => (s.type === 'email' && s.config.design ? { ...s, config: { ...s.config, design: { ...emptyDesign(brand), ...(s.config.design as Partial<Design>) } } } : s));
    return saveRow('automations', null, { name: recipe?.name ?? 'New journey', trigger: made.trigger, steps, reentry: made.reentry });
  }, { then: (r) => router.push(`/studio/marketing/journeys/${r.id}`) });
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {JOURNEY_RECIPES.map((r) => { const Icon = ICONS[r.id] ?? Sprout; const made = r.build(); return (
        <li key={r.id}><button type="button" disabled={busy} onClick={() => start(r)} className="studio-card flex h-full w-full flex-col items-start p-5 text-left transition-shadow hover:shadow-md">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-100 text-amber-900"><Icon className="h-5 w-5" aria-hidden /></span>
          <span className="mt-4 font-studio text-base font-semibold text-slate-900">{r.name}</span><span className="mt-1 flex-1 text-sm text-slate-600">{r.hint}</span>
          <span className="mt-4 text-xs text-slate-500">Starts when: {TRIGGER_INFO[made.trigger.type].name.toLowerCase()}</span>
        </button></li>
      ); })}
      <li><button type="button" disabled={busy} onClick={() => start(null)} className="flex h-full min-h-[11rem] w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 p-5 text-sm font-semibold text-slate-700 hover:border-slate-900"><Plus className="h-5 w-5" aria-hidden /> Start from nothing</button></li>
    </ul>
  );
}
