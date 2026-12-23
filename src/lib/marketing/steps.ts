import type { Step, StepType } from './types.ts';

/** Moves in the tree of a journey. Every function returns a new tree. A place is a gap: before the step at `index`. */
export interface Gap { parent: string | null; branch: 'yes' | 'no'; index: number }
const BRANCHING: StepType[] = ['condition', 'split', 'wait_until'];
export const hasBranches = (type: StepType) => BRANCHING.includes(type);

const START: Partial<Record<StepType, Record<string, unknown>>> = {
  email: { subject: '', preheader: '' }, wait: { amount: 1, unit: 'days' }, wait_until: { event: 'click', amount: 3, unit: 'days' }, wait_time: { hour: 9, minute: 0 }, condition: { rules: { match: 'all', rules: [] } }, split: { percent: 50 },
  tag: { action: 'add', tag: '' }, list: { action: 'add', list_id: '' }, field: { field: '', value: '' }, score: { points: 10 }, notify: { to: '', message: '' }, webhook: { url: '' },
};
const freshId = () => `s${Math.random().toString(36).slice(2, 10)}`;
export const createStep = (type: StepType): Step => ({ id: freshId(), type, config: structuredClone(START[type] ?? {}), ...(hasBranches(type) ? { yes: [], no: [] } : {}) });
/** A copy with new ids inside as well, so that no two steps ever share one. References between copied steps follow along. */
export function copyStep(step: Step): Step {
  const ids = new Map<string, string>();
  const copy = (s: Step): Step => { const id = freshId(); ids.set(s.id, id); return { ...structuredClone(s), id, ...(s.yes ? { yes: s.yes.map(copy) } : {}), ...(s.no ? { no: s.no.map(copy) } : {}) }; };
  const relink = (s: Step): Step => { const to = ids.get(String(s.config.message_step ?? '')); return { ...s, config: to ? { ...s.config, message_step: to } : s.config, ...(s.yes ? { yes: s.yes.map(relink) } : {}), ...(s.no ? { no: s.no.map(relink) } : {}) }; };
  return relink(copy(step));
}

const eachList = (steps: Step[], change: (list: Step[], parent: string | null, branch: 'yes' | 'no') => Step[], parent: string | null = null, branch: 'yes' | 'no' = 'yes'): Step[] =>
  change(steps, parent, branch).map((s) => ({ ...s, ...(s.yes ? { yes: eachList(s.yes, change, s.id, 'yes') } : {}), ...(s.no ? { no: eachList(s.no, change, s.id, 'no') } : {}) }));

export function insertStep(steps: Step[], at: Gap, step: Step): Step[] {
  let done = false;
  return eachList(steps, (list, parent, branch) => {
    if (done || parent !== at.parent || (parent !== null && branch !== at.branch)) return list;
    done = true;
    return [...list.slice(0, at.index), step, ...list.slice(at.index)];
  });
}
export const removeStep = (steps: Step[], id: string): Step[] => eachList(steps, (list) => (list.some((s) => s.id === id) ? list.filter((s) => s.id !== id) : list));
export const replaceStep = (steps: Step[], id: string, change: (step: Step) => Step): Step[] => eachList(steps, (list) => list.map((s) => (s.id === id ? change(s) : s)));

export function gapOf(steps: Step[], id: string, parent: string | null = null, branch: 'yes' | 'no' = 'yes'): Gap | null {
  const index = steps.findIndex((s) => s.id === id);
  if (index >= 0) return { parent, branch, index };
  for (const s of steps) { const found = gapOf(s.yes ?? [], id, s.id, 'yes') ?? gapOf(s.no ?? [], id, s.id, 'no'); if (found) return found; }
  return null;
}
const contains = (step: Step, id: string): boolean => step.id === id || [...(step.yes ?? []), ...(step.no ?? [])].some((s) => contains(s, id));

/** Puts a step in another gap. A step cannot go inside itself; then nothing changes. */
export function moveStep(steps: Step[], id: string, to: Gap): Step[] {
  const from = gapOf(steps, id);
  let step: Step | undefined;
  eachList(steps, (list) => { step ??= list.find((s) => s.id === id); return list; });
  if (!from || !step || (to.parent && contains(step, to.parent))) return steps;
  const same = from.parent === to.parent && (from.parent === null || from.branch === to.branch);
  if (same && (to.index === from.index || to.index === from.index + 1)) return steps;
  return insertStep(removeStep(steps, id), same && to.index > from.index ? { ...to, index: to.index - 1 } : to, step);
}
export const eachStep = (steps: Step[], change: (step: Step) => Step): Step[] => eachList(steps, (list) => list.map(change));
