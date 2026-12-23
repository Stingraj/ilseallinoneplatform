'use client';

import Link from 'next/link';
import { useCallback, useId, useMemo, useState, type ReactNode } from 'react';
import { DndContext, DragOverlay, PointerSensor, closestCenter, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection } from '@dnd-kit/core';
import { AlertTriangle, ArrowLeft, Bell, Clock, Copy, Flag, GitBranch, GripVertical, Hourglass, ListPlus, Mail, MailX, MessageCircle, MessageSquare, Pause, PencilLine, Play, Plus, Shuffle, Sunrise, Tag, Trash2, TrendingUp, UserRound, Webhook, Workflow, Zap, type LucideIcon } from 'lucide-react';
import { saveRow, setJourney } from '@/app/actions/marketing';
import { SaveState, useAutosave } from '@/components/marketing/autosave';
import { useResources, type Resources } from '@/components/marketing/resources';
import { cash, compact, percent, personName, when } from '@/components/marketing/style';
import { Btn, ConfirmBtn, IconBtn, Panel, Segmented, Status, useAct } from '@/components/marketing/ui';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { findStep, flatten, journeyProblems, STEP_INFO, TRIGGER_INFO } from '@/lib/marketing/engine/automation';
import { copyStep, createStep, gapOf, insertStep, moveStep, removeStep, replaceStep, type Gap } from '@/lib/marketing/steps';
import type { Automation, Step, StepType } from '@/lib/marketing/types';
import { cn } from '@/lib/utils';
import { RulesPanel, StepPanel, TriggerPanel } from './step-panel';

export interface JourneyStats { entered: number; active: number; completed: number; exited: number; failed: number; revenue: number; steps: Record<string, number>; waiting: Record<string, number>; messages: Record<string, { sent: number; opened: number; clicked: number }> }
interface Person { id: string; status: string; step_id: string | null; due_at: string; entered_at: string; error: string | null; mk_contacts: { id: string; email: string | null; first_name: string | null; last_name: string | null } | null }
type Draft = Pick<Automation, 'name' | 'trigger' | 'steps' | 'reentry' | 'exit_rules'>;
type Dragged = { kind: 'new'; type: StepType } | { kind: 'step'; id: string; type: StepType };

const ICONS: Record<StepType, LucideIcon> = { email: Mail, sms: MessageSquare, whatsapp: MessageCircle, push: Bell, wait: Clock, wait_until: Hourglass, wait_time: Sunrise, condition: GitBranch, split: Shuffle, tag: Tag, list: ListPlus, field: PencilLine, score: TrendingUp, unsubscribe: MailX, notify: UserRound, webhook: Webhook, journey: Workflow, exit: Flag };
const TONES: Record<string, string> = { Messages: 'bg-sky-100 text-sky-900', Timing: 'bg-amber-100 text-amber-900', Decisions: 'bg-violet-100 text-violet-900', Contact: 'bg-emerald-100 text-emerald-900', Connect: 'bg-slate-200 text-slate-800' };
const GROUPS = ['Messages', 'Timing', 'Decisions', 'Contact', 'Connect'] as const;
const typesIn = (group: string) => (Object.keys(STEP_INFO) as StepType[]).filter((t) => STEP_INFO[t].group === group);

/** One line that says what a step will do. */
function summary(s: Step, r: Resources, steps: Step[]): string {
  const c = s.config;
  const text = (k: string) => String(c[k] ?? '').trim();
  const span = () => `${text('amount') || '?'} ${Number(c.amount) === 1 ? text('unit').replace(/s$/, '') : text('unit')}`;
  switch (s.type) {
    case 'email': return text('subject') || 'No subject yet';
    case 'sms': case 'push': return text('body') || 'No message yet';
    case 'whatsapp': return text('template') || 'No template yet';
    case 'wait': return span();
    case 'wait_time': return `${text('hour').padStart(2, '0')}:${(text('minute') || '0').padStart(2, '0')}`;
    case 'wait_until': { const from = c.message_step ? findStep(steps, text('message_step')) : null; return `${({ open: 'Opens', click: 'Clicks', order: 'Orders', form: 'Sends a form', page_view: 'Visits a page', custom: 'Your event' } as Record<string, string>)[text('event')] ?? '?'}${from ? ` “${String(from.config.subject ?? '').slice(0, 30)}”` : ''}, for up to ${span()}`; }
    case 'condition': { const n = (c.rules as { rules?: unknown[] } | undefined)?.rules?.length ?? 0; return n ? `${n} ${n === 1 ? 'rule' : 'rules'}` : 'No rules yet'; }
    case 'split': return `${text('percent') || 50}% take path A`;
    case 'tag': return `${c.action === 'remove' ? 'Remove' : 'Add'} “${text('tag') || '?'}”`;
    case 'list': return `${c.action === 'remove' ? 'Leave' : 'Join'} ${r.lists.find((l) => l.id === c.list_id)?.name ?? '?'}`;
    case 'field': return `${text('field').replace(/^field:/, '').replace(/_/g, ' ') || '?'} becomes “${text('value')}”`;
    case 'score': return `${Number(c.points) >= 0 ? '+' : ''}${text('points') || 0} points`;
    case 'notify': return text('to') || 'No address yet';
    case 'webhook': return text('url').replace(/^https?:\/\//, '') || 'No address yet';
    case 'journey': return r.journeys.find((j) => j.id === c.automation_id)?.name ?? 'None chosen';
    default: return '';
  }
}

export function JourneyEditor({ journey, stats, people, me }: { journey: Automation; stats: JourneyStats; people: Person[]; me: string }) {
  const resources = useResources();
  const { canEdit, currency, timezone } = resources;
  const [d, setDraft] = useState<Draft>({ name: journey.name, trigger: journey.trigger, steps: journey.steps, reentry: journey.reentry, exit_rules: journey.exit_rules });
  const set = (next: Partial<Draft>) => setDraft((now) => ({ ...now, ...next }));
  const save = useCallback((v: Draft) => saveRow('automations', journey.id, v as unknown as Record<string, unknown>), [journey.id]);
  const auto = useAutosave(d, save, canEdit);
  const [selected, setSelected] = useState<string>('trigger'); // "trigger", "rules" or the id of a step
  const [view, setView] = useState<'build' | 'people'>('build');
  const [dragged, setDragged] = useState<Dragged | null>(null);
  const { busy, run } = useAct();
  const dndId = useId();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const problems = useMemo(() => journeyProblems(d.trigger, d.steps), [d.trigger, d.steps]);
  const step = findStep(d.steps, selected);
  const active = journey.status === 'active';

  const add = (type: StepType, at: Gap) => { const fresh = createStep(type); if (type === 'notify') fresh.config.to = me; set({ steps: insertStep(d.steps, at, fresh) }); setSelected(fresh.id); };
  const after = (): Gap => { const at = step ? gapOf(d.steps, step.id) : null; return at ? { ...at, index: at.index + 1 } : { parent: null, branch: 'yes', index: d.steps.length }; };
  const nudge = (id: string, by: -1 | 1) => { const at = gapOf(d.steps, id); if (at) set({ steps: moveStep(d.steps, id, { ...at, index: by < 0 ? Math.max(at.index - 1, 0) : at.index + 2 }) }); };
  /** Anywhere over the canvas counts: the nearest gap takes the step. */
  const collide: CollisionDetection = useCallback((args) => {
    const canvas = args.droppableContainers.filter((c) => c.id === 'canvas');
    return pointerWithin({ ...args, droppableContainers: canvas }).length && args.pointerCoordinates
      ? closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((c) => c.id !== 'canvas'), collisionRect: { left: args.pointerCoordinates.x, right: args.pointerCoordinates.x, top: args.pointerCoordinates.y, bottom: args.pointerCoordinates.y, width: 0, height: 0 } }) : [];
  }, []);

  const lane = (steps: Step[], parent: string | null, branch: 'yes' | 'no'): ReactNode => (
    <div className="flex flex-col items-center">
      <GapDrop gap={{ parent, branch, index: 0 }} dragging={dragged !== null} canEdit={canEdit} onAdd={add} />
      {steps.map((s, i) => (
        <div key={s.id} className="flex flex-col items-center">
          <StepCard step={s} text={summary(s, resources, d.steps)} selected={selected === s.id} problem={problems.find((p) => p.step === s.id)?.text} waiting={stats.waiting[s.id]} message={stats.messages[s.id]} passed={stats.steps[s.id]} canEdit={canEdit} onSelect={() => setSelected(s.id)} onMove={(by) => nudge(s.id, by)}
            onCopy={() => { const twin = copyStep(s); set({ steps: insertStep(d.steps, { parent, branch, index: i + 1 }, twin) }); setSelected(twin.id); }} onDelete={() => { set({ steps: removeStep(d.steps, s.id) }); setSelected('trigger'); }} />
          {STEP_INFO[s.type].branches && (
            <div className="mt-0 flex items-start gap-6 border-t-0">
              {(['yes', 'no'] as const).map((side, n) => (
                <div key={side} className="relative flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white/50 px-4 pb-3 pt-7">
                  <span className="absolute -top-3 rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-700">{STEP_INFO[s.type].branches![n]}</span>
                  {lane(s[side] ?? [], s.id, side)}
                </div>
              ))}
            </div>
          )}
          <GapDrop gap={{ parent, branch, index: i + 1 }} dragging={dragged !== null} canEdit={canEdit} onAdd={add} />
        </div>
      ))}
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/studio/marketing/journeys" aria-label="Back to journeys" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-300 bg-white hover:bg-slate-50"><ArrowLeft className="h-4 w-4" aria-hidden /></Link>
        <input aria-label="Journey name" value={d.name} disabled={!canEdit} maxLength={200} onChange={(e) => set({ name: e.target.value })} className="min-w-0 flex-1 rounded-lg bg-transparent px-1 font-studio text-2xl font-bold tracking-tight text-slate-900 outline-offset-4" />
        <Status value={journey.status} />
        {canEdit && <SaveState state={auto.state} error={auto.error} retry={auto.flush} />}
        {canEdit && (active
          ? <Btn variant="secondary" busy={busy} onClick={() => run(() => setJourney(journey.id, 'paused'), { done: 'Paused. People stay where they are.' })}><Pause className="h-4 w-4" aria-hidden /> Pause</Btn>
          : <Btn busy={busy} disabled={problems.length > 0} onClick={async () => { if (await auto.flush()) run(() => setJourney(journey.id, 'active'), { done: 'Switched on. New people enter from now on.' }); }}><Play className="h-4 w-4" aria-hidden /> Switch on</Btn>)}
      </div>
      {!active && problems.length > 0 && <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><ul>{problems.slice(0, 5).map((p, i) => <li key={i}>{p.step ? <button type="button" className="text-left underline-offset-2 hover:underline" onClick={() => { setView('build'); setSelected(p.step!); }}>{p.text}</button> : p.text}</li>)}{problems.length > 5 && <li>And {problems.length - 5} more.</li>}</ul></div>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented label="View" value={view} onChange={setView} options={[{ value: 'build', label: 'Steps' }, { value: 'people', label: `People (${compact(stats.entered)})` }]} />
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">{[['In it now', compact(stats.active)], ['Finished', compact(stats.completed)], ['Left early', compact(stats.exited)], ['Failed', compact(stats.failed)], ['Sales', cash(Number(stats.revenue), currency)]].map(([k, v]) => <div key={k} className="flex gap-1.5"><dt className="text-slate-500">{k}</dt><dd className="font-semibold tabular-nums text-slate-900">{v}</dd></div>)}</dl>
      </div>

      {view === 'people' ? (
        <Panel>{!people.length ? <p className="text-sm text-slate-500">Nobody has entered this journey yet.</p> : (
          <div className="relative overflow-x-auto"><table className="w-full min-w-[620px] text-sm"><thead className="text-left text-xs text-slate-600"><tr>{['Person', 'Status', 'Where they are', 'Next step at', 'Entered'].map((h) => <th key={h} scope="col" className="py-2 pr-4 font-semibold">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">{people.map((p) => { const at = findStep(d.steps, p.step_id); return <tr key={p.id}><td className="py-2.5 pr-4 font-medium">{p.mk_contacts ? <Link className="hover:underline" href={`/studio/marketing/audience/${p.mk_contacts.id}`}>{personName(p.mk_contacts)}</Link> : 'Erased'}</td><td className="pr-4"><Status value={p.status} /></td><td className="pr-4 text-slate-600">{p.error ?? (p.status === 'active' ? (at ? STEP_INFO[at.type].name : 'Starting') : '')}</td><td className="pr-4 text-slate-600">{p.status === 'active' ? when(p.due_at, timezone) : ''}</td><td className="text-slate-600">{when(p.entered_at, timezone)}</td></tr>; })}</tbody></table></div>
        )}</Panel>
      ) : (
        <DndContext id={dndId} sensors={sensors} collisionDetection={collide} autoScroll={AUTO_SCROLL} onDragStart={(e) => setDragged(e.active.data.current as Dragged)} onDragCancel={() => setDragged(null)}
          onDragEnd={(e) => { setDragged(null); const gap = e.over?.data.current?.gap as Gap | undefined; const what = e.active.data.current as Dragged; if (gap) { if (what.kind === 'new') add(what.type, gap); else set({ steps: moveStep(d.steps, what.id, gap) }); } }}>
          <div className={cn('studio-card grid overflow-hidden lg:h-[calc(100vh-9rem)] lg:min-h-[560px]', canEdit ? 'lg:grid-cols-[200px_minmax(0,1fr)_320px]' : 'lg:grid-cols-[minmax(0,1fr)_320px]')}>
            {canEdit && <aside aria-label="Steps you can add" className="hidden border-r border-slate-200 bg-slate-50 p-3 lg:block lg:overflow-y-auto">{GROUPS.map((g) => <div key={g} className="mb-4"><p className="mb-1.5 text-xs font-semibold text-slate-500">{g}</p><div className="space-y-1">{typesIn(g).map((t) => <PaletteStep key={t} type={t} onAdd={() => add(t, after())} />)}</div></div>)}</aside>}
            <Canvas>
              <div className="mx-auto flex w-max min-w-full flex-col items-center p-8 pb-24">
                <button type="button" onClick={() => setSelected('trigger')} aria-pressed={selected === 'trigger'} className={cn('w-72 rounded-2xl border-2 bg-slate-900 p-4 text-left text-white', selected === 'trigger' ? 'border-sky-500' : 'border-slate-900')}><span className="flex items-center gap-2 text-xs font-semibold text-amber-300"><Zap className="h-3.5 w-3.5" aria-hidden /> Starts when</span><span className="mt-1 block text-sm font-semibold">{TRIGGER_INFO[d.trigger.type]?.name ?? 'Choose what starts it'}</span></button>
                {lane(d.steps, null, 'yes')}
                <button type="button" onClick={() => setSelected('rules')} aria-pressed={selected === 'rules'} className={cn('rounded-full border-2 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700', selected === 'rules' ? 'border-sky-600' : 'border-slate-300')}>End{d.exit_rules?.rules.length ? ', or when they match your goal' : ''}</button>
              </div>
            </Canvas>
            <aside aria-label="Settings" className="border-t border-slate-200 p-5 lg:overflow-y-auto lg:border-l lg:border-t-0">
              <fieldset disabled={!canEdit} className="min-w-0 border-0 p-0">
                {step ? <StepPanel key={step.id} step={step} steps={d.steps} journeyId={journey.id} onChange={(config) => set({ steps: replaceStep(d.steps, step.id, (s) => ({ ...s, config: { ...s.config, ...config } })) })} />
                  : selected === 'rules' ? <RulesPanel reentry={d.reentry} exit={d.exit_rules} onChange={set} /> : <TriggerPanel trigger={d.trigger} onChange={(trigger) => set({ trigger })} journeyId={journey.id} />}
              </fieldset>
            </aside>
          </div>
          <DragOverlay dropAnimation={null}>{dragged && <div className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-xl"><GripVertical className="h-4 w-4" aria-hidden />{STEP_INFO[dragged.type].name}</div>}</DragOverlay>
        </DndContext>
      )}
    </div>
  );
}

const AUTO_SCROLL = { threshold: { x: 0.08, y: 0.12 }, canScroll: (el: Element) => el.hasAttribute('data-scroll-canvas') };
function Canvas({ children }: { children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id: 'canvas' });
  return <div ref={setNodeRef} data-scroll-canvas className="min-h-[420px] overflow-auto bg-[radial-gradient(rgb(148_163_184/.35)_1px,transparent_1px)] [background-size:18px_18px]">{children}</div>;
}
function GapDrop({ gap, dragging, canEdit, onAdd }: { gap: Gap; dragging: boolean; canEdit: boolean; onAdd: (type: StepType, at: Gap) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: `gap:${gap.parent}:${gap.branch}:${gap.index}`, data: { gap } });
  return (
    <div ref={setNodeRef} data-gap={`${gap.parent ?? 'root'}:${gap.branch}:${gap.index}`} className="relative flex h-12 w-10 items-center justify-center">
      <span aria-hidden className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-slate-300" />
      {dragging ? <span aria-hidden className={cn('relative rounded-full transition-all', isOver ? 'h-3 w-56 bg-sky-600' : 'h-3 w-3 bg-slate-400')} /> : canEdit && (
        <DropdownMenu>
          <DropdownMenuTrigger aria-label="Add a step here" className="relative grid h-6 w-6 place-items-center rounded-full border border-slate-400 bg-white text-slate-600 hover:border-slate-900 hover:text-slate-900"><Plus className="h-3.5 w-3.5" aria-hidden /></DropdownMenuTrigger>
          <DropdownMenuContent className="max-h-[60vh] w-64 overflow-y-auto">
            {GROUPS.map((g) => <div key={g}><DropdownMenuLabel className="text-xs text-slate-500">{g}</DropdownMenuLabel>{typesIn(g).map((t) => { const Icon = ICONS[t]; return <DropdownMenuItem key={t} onSelect={() => onAdd(t, gap)}><Icon className="mr-2 h-4 w-4" aria-hidden />{STEP_INFO[t].name}</DropdownMenuItem>; })}</div>)}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
function PaletteStep({ type, onAdd }: { type: StepType; onAdd: () => void }) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: `new:${type}`, data: { kind: 'new', type } satisfies Dragged });
  const Icon = ICONS[type];
  return <button ref={setNodeRef} type="button" {...listeners} onClick={onAdd} title={STEP_INFO[type].hint} className={cn('flex w-full touch-none items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-left text-xs font-medium text-slate-800 hover:border-slate-900', isDragging && 'opacity-40')}><Icon className="h-4 w-4 shrink-0" aria-hidden />{STEP_INFO[type].name}</button>;
}
function StepCard({ step, text, selected, problem, waiting, passed, message, canEdit, onSelect, onMove, onCopy, onDelete }: { step: Step; text: string; selected: boolean; problem?: string; waiting?: number; passed?: number; message?: { sent: number; opened: number; clicked: number }; canEdit: boolean; onSelect: () => void; onMove: (by: -1 | 1) => void; onCopy: () => void; onDelete: () => void }) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: step.id, data: { kind: 'step', id: step.id, type: step.type } satisfies Dragged, disabled: !canEdit });
  const Icon = ICONS[step.type];
  const info = STEP_INFO[step.type];
  const inside = flatten([step]).length - 1;
  return (
    <div ref={setNodeRef} data-step={step.type} className={cn('w-72 rounded-2xl border-2 bg-white shadow-sm', selected ? 'border-sky-600' : problem ? 'border-amber-400' : 'border-transparent', isDragging && 'opacity-40')}>
      <div className="flex items-start gap-3 p-3">
        <button type="button" {...listeners} onClick={onSelect} aria-pressed={selected} aria-label={`${info.name}: ${text || info.hint}`} onKeyDown={(e) => { if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); onMove(e.key === 'ArrowUp' ? -1 : 1); } }} className="flex min-w-0 flex-1 touch-none items-start gap-3 text-left">
          <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-xl', TONES[info.group])}><Icon className="h-4 w-4" aria-hidden /></span>
          <span className="min-w-0"><span className="block text-xs font-medium text-slate-500">{info.name}</span><span className="line-clamp-2 break-words text-sm font-semibold text-slate-900">{text || info.hint}</span></span>
        </button>
        {selected && canEdit && <span className="-mr-1 flex shrink-0"><IconBtn label="Duplicate step" className="h-7 w-7" onClick={onCopy}><Copy className="h-3.5 w-3.5" aria-hidden /></IconBtn>{inside ? <ConfirmBtn small variant="ghost" className="h-7 w-7 px-0" aria-label="Delete step" title="Delete this step?" text={`The ${inside} ${inside === 1 ? 'step' : 'steps'} on its two paths go with it.`} confirm="Delete" onConfirm={onDelete}><Trash2 className="h-3.5 w-3.5" aria-hidden /></ConfirmBtn> : <IconBtn label="Delete step" className="h-7 w-7" onClick={onDelete}><Trash2 className="h-3.5 w-3.5" aria-hidden /></IconBtn>}</span>}
      </div>
      {(waiting || passed || message?.sent) ? <p className="flex flex-wrap gap-x-3 border-t border-slate-100 px-3 py-1.5 text-xs text-slate-600">{message?.sent ? <><span>{compact(message.sent)} sent</span><span>{percent(message.opened, message.sent)} opened</span><span>{percent(message.clicked, message.sent)} clicked</span></> : passed ? <span>{compact(passed)} passed</span> : null}{waiting ? <span className="font-semibold text-amber-900">{compact(waiting)} waiting here</span> : null}</p> : null}
    </div>
  );
}
