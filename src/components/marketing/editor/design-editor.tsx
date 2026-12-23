'use client';

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { DndContext, DragOverlay, PointerSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent, type DragMoveEvent } from '@dnd-kit/core';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, AlignLeft, Bookmark, Box, Code2, Columns2, Copy, Eye, FormInput, GripVertical, Heading, ImageIcon, Minus, Monitor, MousePointerClick, MoveVertical, Pencil, Quote, Redo2, Rss, Share2, Smartphone, Sparkles, Stamp, Trash2, Undo2, Video, type LucideIcon } from 'lucide-react';
import { deleteRow, saveRow } from '@/app/actions/marketing';
import { cn } from '@/lib/utils';
import { BLOCKS, copyBlock, createBlock } from '@/lib/marketing/design';
import { childrenOf, findBlock, fits, insertBlock, moveBlock, placeOf, removeBlock, replaceBlock, ROOT, type Place } from '@/lib/marketing/blocks';
import type { Block, BlockType, Design } from '@/lib/marketing/types';
import type { Result } from '@/lib/marketing/context';
import { useResources } from '../resources';
import { Btn, ConfirmBtn, IconBtn, Segmented, TextField, useAct } from '../ui';
import { Spinner } from '../asset-picker';
import { BlockView } from './block-view';
import { Inspector, ThemePanel } from './inspector';

const ICONS: Record<BlockType, LucideIcon> = { heading: Heading, text: AlignLeft, image: ImageIcon, button: MousePointerClick, divider: Minus, spacer: MoveVertical, columns: Columns2, product: Box, recommendations: Sparkles, social: Share2, video: Video, html: Code2, quote: Quote, feed: Rss, form: FormInput, logo: Stamp };
type Dragged = { kind: 'new'; type: BlockType } | { kind: 'saved'; block: Block } | { kind: 'block'; id: string; type: BlockType };
type Target = { block?: string; container?: string; columns?: boolean };

/** Only the canvas moves along while dragging. The page itself does so on small screens, where the canvas has no scrollbar of its own. */
const AUTO_SCROLL = { threshold: { x: 0, y: 0.12 }, canScroll: (el: Element) => el.hasAttribute('data-scroll-canvas') || (window.innerWidth < 1024 && el === document.scrollingElement) };

function PaletteItem({ id, data, icon: Icon, name, hint, onAdd }: { id: string; data: Dragged; icon: LucideIcon; name: string; hint?: string; onAdd: () => void }) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id, data });
  return (
    <button ref={setNodeRef} type="button" {...listeners} onClick={onAdd} title={hint ? `${name}: ${hint}` : name} className={cn('flex touch-none flex-col items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-1.5 py-3 text-center text-xs font-medium leading-tight text-slate-700 hover:border-slate-900 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-slate-900 max-lg:w-24 max-lg:shrink-0', isDragging && 'opacity-40')}>
      <Icon className="h-5 w-5" aria-hidden />{name}
    </button>
  );
}

const Line = () => <div aria-hidden className="pointer-events-none relative z-20 h-0"><div className="absolute inset-x-2 -top-[2px] h-1 rounded-full bg-sky-600" /></div>;

function DropColumn({ container, empty, children }: { container: string; empty: boolean; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `in:${container}`, data: { container } satisfies Target });
  return <div ref={setNodeRef} className={cn('min-h-[56px]', container !== ROOT && 'h-full')}>{children}{empty && <div className={cn('m-3 grid min-h-[90px] place-items-center rounded-xl border-2 border-dashed border-slate-300 p-4 text-center font-sans text-sm text-slate-500', isOver && 'border-sky-600 bg-sky-50 text-sky-900')}>{container === ROOT ? 'Drag a block here, or press one to add it' : 'Drop here'}</div>}</div>;
}

export interface DesignEditorProps {
  design: Design;
  onChange: (design: Design) => void;
  kind: 'email' | 'page';
  /** Renders the real thing on the server. */
  preview: (design: Design) => Promise<Result<{ html: string }>>;
  /** Extra controls next to undo, for example who to preview as. */
  previewBar?: ReactNode;
  /** Changes whenever the preview should be made again. */
  previewKey?: string;
}

export function DesignEditor({ design, onChange, kind, preview, previewBar, previewKey }: DesignEditorProps) {
  const { savedBlocks, canEdit } = useResources();
  const [selected, setSelected] = useState<string | null>(null);
  const [mode, setMode] = useState<'edit' | 'desktop' | 'mobile'>('edit');
  const [side, setSide] = useState<'block' | 'style'>('block');
  const [dragged, setDragged] = useState<Dragged | null>(null);
  const [target, setTarget] = useState<Place | null>(null);
  const [past, setPast] = useState<Design[]>([]);
  const [future, setFuture] = useState<Design[]>([]);
  const [naming, setNaming] = useState<string | null>(null);
  const [name, setName] = useState('');
  const dndId = useId();
  const stamp = useRef({ key: '', at: 0 });
  const { busy, run } = useAct();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  /** Quick changes to the same thing, such as typing, count as one step for undo. */
  const commit = useCallback((next: Design, key = '') => {
    const now = Date.now();
    if (!key || stamp.current.key !== key || now - stamp.current.at > 900) setPast((p) => [...p.slice(-60), design]);
    stamp.current = { key, at: now };
    setFuture([]);
    onChange(next);
  }, [design, onChange]);
  const step = useCallback((back: boolean) => {
    const from = back ? past : future;
    if (!from.length) return;
    const next = from[from.length - 1];
    (back ? setPast : setFuture)(from.slice(0, -1));
    (back ? setFuture : setPast)((list) => [...list, design]);
    stamp.current = { key: '', at: 0 };
    onChange(next);
  }, [past, future, design, onChange]);
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || (e.target as HTMLElement).closest('input, textarea, [contenteditable]')) return;
      e.preventDefault();
      step(!e.shiftKey);
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [step]);

  const blocks = design.blocks;
  const set = (next: Block[], key?: string) => commit({ ...design, blocks: next }, key);
  const block = selected ? findBlock(blocks, selected) : null;
  const add = (fresh: Block, place?: Place) => { const at = selected ? placeOf(blocks, selected) : null; const where = place ?? (at && fits(fresh, at.container) ? { ...at, index: at.index + 1 } : { container: ROOT, index: blocks.length }); set(insertBlock(blocks, where, fresh)); setSelected(fresh.id); setSide('block'); };
  const nudge = (id: string, by: -1 | 1) => { const at = placeOf(blocks, id); if (at) set(moveBlock(blocks, id, { container: at.container, index: by < 0 ? Math.max(at.index - 1, 0) : at.index + 2 })); };

  /** The innermost thing under the pointer wins, except near the edge of a column block, where the block itself does. */
  const pointerY = useRef(0);
  const collide: CollisionDetection = useCallback((args) => {
    const active = args.active.data.current as Dragged;
    const type = active.kind === 'saved' ? active.block.type : active.type;
    const y = args.pointerCoordinates?.y ?? 0;
    pointerY.current = y;
    const hits = pointerWithin(args).filter((hit) => { const t = hit.data?.droppableContainer.data.current as Target; const container = t.container ?? ''; return type !== 'columns' || container === ROOT; });
    const area = (hit: (typeof hits)[number]) => { const r = args.droppableRects.get(hit.id); return r ? r.width * r.height : Infinity; };
    const edge = hits.find((hit) => { const t = hit.data?.droppableContainer.data.current as Target; const r = args.droppableRects.get(hit.id); return t.columns && r && (y - r.top < 14 || r.bottom - y < 14); });
    return edge ? [edge] : hits.sort((a, b) => area(a) - area(b));
  }, []);
  const targetOf = (e: DragMoveEvent | DragEndEvent): Place | null => {
    const over = e.over;
    if (!over) return null;
    const t = over.data.current as Target;
    if (!t.block) return { container: t.container!, index: childrenOf(blocks, t.container!).length };
    const at = placeOf(blocks, t.block);
    return at && { container: at.container, index: at.index + (pointerY.current > over.rect.top + over.rect.height / 2 ? 1 : 0) };
  };
  const drop = (e: DragEndEvent) => {
    const place = targetOf(e);
    const what = e.active.data.current as Dragged;
    setDragged(null);
    setTarget(null);
    if (!place) return;
    if (what.kind === 'block') set(moveBlock(blocks, what.id, place));
    else add(what.kind === 'new' ? createBlock(what.type) : copyBlock(what.block), place);
  };

  const list = (container: string, items: Block[]) => (
    <DropColumn container={container} empty={!items.length}>
      {items.map((b, i) => (
        <div key={b.id}>
          {target?.container === container && target.index === i && <Line />}
          <CanvasBlock block={b} container={container} design={design} selected={selected === b.id} onSelect={() => { setSelected(b.id); setSide('block'); }} onProps={(props) => set(replaceBlock(blocks, b.id, (x) => ({ ...x, props: { ...x.props, ...props } })), `${b.id}:${Object.keys(props).join()}`)}
            renderColumn={(n) => list(`${b.id}:${n}`, b.columns?.[n] ?? [])} onMove={(by) => nudge(b.id, by)} first={i === 0} last={i === items.length - 1}
            onCopy={() => { const twin = copyBlock(b); set(insertBlock(blocks, { container, index: i + 1 }, twin)); setSelected(twin.id); }} onDelete={() => { set(removeBlock(blocks, b.id)); setSelected(null); }} onSave={() => { setNaming(b.id); setName(''); }} />
        </div>
      ))}
      {target?.container === container && target.index === items.length && items.length > 0 && <Line />}
    </DropColumn>
  );

  return (
    <DndContext id={dndId} sensors={sensors} collisionDetection={collide} autoScroll={AUTO_SCROLL} onDragStart={(e) => setDragged(e.active.data.current as Dragged)} onDragMove={(e) => setTarget(targetOf(e))} onDragEnd={drop} onDragCancel={() => { setDragged(null); setTarget(null); }}>
      <div className="studio-card overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-2">
          <Segmented label="View" value={mode} onChange={setMode} options={[{ value: 'edit', label: <><Pencil className="h-3.5 w-3.5" aria-hidden /> Edit</> }, { value: 'desktop', label: <><Monitor className="h-3.5 w-3.5" aria-hidden /> Computer</> }, { value: 'mobile', label: <><Smartphone className="h-3.5 w-3.5" aria-hidden /> Phone</> }]} />
          {mode === 'edit' && <><IconBtn label="Undo" disabled={!past.length} onClick={() => step(true)}><Undo2 className="h-4 w-4" aria-hidden /></IconBtn><IconBtn label="Redo" disabled={!future.length} onClick={() => step(false)}><Redo2 className="h-4 w-4" aria-hidden /></IconBtn></>}
          <div className="ml-auto flex flex-wrap items-center gap-2">{previewBar}</div>
        </div>
        {mode !== 'edit' ? <Preview key={`${mode}${previewKey}`} width={mode === 'mobile' ? 375 : kind === 'page' ? 1100 : 720} load={() => preview(design)} /> : (
          <div className="grid lg:h-[calc(100vh-11rem)] lg:min-h-[560px] lg:grid-cols-[212px_minmax(0,1fr)_304px]">
            <aside aria-label="Blocks" className="border-b border-slate-200 bg-slate-50 p-3 lg:overflow-y-auto lg:border-b-0 lg:border-r">
              <div className="flex gap-2 relative overflow-x-auto pb-1 lg:grid lg:grid-cols-2 lg:overflow-visible">
                {BLOCKS.filter((b) => b.for.includes(kind)).map((b) => <PaletteItem key={b.type} id={`new:${b.type}`} data={{ kind: 'new', type: b.type }} icon={ICONS[b.type]} name={b.name} hint={b.hint} onAdd={() => add(createBlock(b.type))} />)}
              </div>
              {savedBlocks.length > 0 && (
                <div className="mt-4">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Saved blocks</p>
                  <ul className="space-y-1.5">
                    {savedBlocks.map((s) => (
                      <li key={s.id} className="flex items-center gap-1">
                        <SavedItem id={s.id} name={s.name} block={s.block} onAdd={() => add(copyBlock(s.block))} />
                        {canEdit && <ConfirmBtn variant="ghost" small className="px-2" aria-label={`Delete ${s.name}`} title="Delete this saved block?" text="Emails that already use it keep their copy." confirm="Delete" onConfirm={() => run(() => deleteRow('saved_blocks', s.id), { done: 'Saved block deleted.' })}><Trash2 className="h-3.5 w-3.5" aria-hidden /></ConfirmBtn>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </aside>
            <div data-scroll-canvas className="min-h-[420px] overflow-y-auto p-4 sm:p-6" style={{ background: design.theme.background }} onClick={(e) => { if (e.target === e.currentTarget) setSelected(null); }}>
              <div className="mx-auto shadow-sm" style={{ maxWidth: design.theme.width, background: design.theme.surface, borderRadius: design.theme.radius }} data-canvas>
                {list(ROOT, blocks)}
              </div>
              <p className="mx-auto mt-4 max-w-md text-center font-sans text-xs" style={{ color: design.theme.text, opacity: 0.7 }}>{kind === 'email' ? 'Your address and the unsubscribe link are added below, on every marketing email.' : ''}</p>
            </div>
            <aside aria-label="Settings" className="border-t border-slate-200 p-4 lg:overflow-y-auto lg:border-l lg:border-t-0">
              <div className="mb-4"><Segmented label="What to change" value={side} onChange={setSide} options={[{ value: 'block', label: 'This block' }, { value: 'style', label: 'Colours & type' }]} /></div>
              {side === 'style' ? <ThemePanel theme={design.theme} page={kind === 'page'} onChange={(theme) => commit({ ...design, theme }, 'theme')} /> : block ? <><p className="mb-4 font-studio text-base font-semibold text-slate-900">{BLOCKS.find((b) => b.type === block.type)?.name}</p><Inspector key={block.id} block={block} onChange={(next) => set(replaceBlock(blocks, block.id, () => next))} onProps={(props) => set(replaceBlock(blocks, block.id, (x) => ({ ...x, props: { ...x.props, ...props } })), `${block.id}:${Object.keys(props).join()}`)} /></> : <p className="text-sm text-slate-500">Choose a block to change it.</p>}
              {naming && (
                <form className="mt-6 space-y-3 rounded-xl border border-slate-300 bg-slate-50 p-3" onSubmit={(e) => { e.preventDefault(); const it = findBlock(blocks, naming); if (it) run(() => saveRow('saved_blocks', null, { name, block: it }), { done: 'Saved. You find it under the blocks.', then: () => setNaming(null) }); }}>
                  <TextField label="Name for the saved block" autoFocus required value={name} onChange={(e) => setName(e.target.value)} />
                  <div className="flex gap-2"><Btn type="submit" small busy={busy}>Save block</Btn><Btn small variant="ghost" onClick={() => setNaming(null)}>Cancel</Btn></div>
                </form>
              )}
            </aside>
          </div>
        )}
      </div>
      {typeof document !== 'undefined' && createPortal(<DragOverlay dropAnimation={null}>{dragged && <div className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-xl"><GripVertical className="h-4 w-4" aria-hidden />{BLOCKS.find((b) => b.type === (dragged.kind === 'saved' ? dragged.block.type : dragged.type))?.name}</div>}</DragOverlay>, document.body)}
    </DndContext>
  );
}

function SavedItem({ id, name, block, onAdd }: { id: string; name: string; block: Block; onAdd: () => void }) {
  const { setNodeRef, listeners } = useDraggable({ id: `saved:${id}`, data: { kind: 'saved', block } satisfies Dragged });
  return <button ref={setNodeRef} type="button" {...listeners} onClick={onAdd} className="flex min-w-0 flex-1 touch-none items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:border-slate-900"><Bookmark className="h-3.5 w-3.5 shrink-0" aria-hidden /><span className="truncate">{name}</span></button>;
}

function CanvasBlock({ block, container, design, selected, first, last, onSelect, onProps, renderColumn, onMove, onCopy, onDelete, onSave }: { block: Block; container: string; design: Design; selected: boolean; first: boolean; last: boolean; onSelect: () => void; onProps: (props: Record<string, unknown>) => void; renderColumn: (index: number) => ReactNode; onMove: (by: -1 | 1) => void; onCopy: () => void; onDelete: () => void; onSave: () => void }) {
  const drag = useDraggable({ id: block.id, data: { kind: 'block', id: block.id, type: block.type } satisfies Dragged });
  const drop = useDroppable({ id: `over:${block.id}`, data: { block: block.id, container, columns: block.type === 'columns' } satisfies Target });
  const label = BLOCKS.find((b) => b.type === block.type)?.name ?? 'Block';
  const keys = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(); }
    if (e.altKey && e.key === 'ArrowUp' && !first) { e.preventDefault(); onMove(-1); }
    if (e.altKey && e.key === 'ArrowDown' && !last) { e.preventDefault(); onMove(1); }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); onDelete(); }
  };
  return (
    <div ref={(node) => { drag.setNodeRef(node); drop.setNodeRef(node); }} data-block={block.type} role="group" tabIndex={0} aria-label={`${label}${selected ? ', selected' : ''}`} onKeyDown={keys} onClick={(e) => { e.stopPropagation(); if (!selected) onSelect(); }}
      className={cn('group/block relative cursor-pointer outline-none ring-inset', selected ? 'z-10 cursor-auto ring-2 ring-sky-600' : 'hover:ring-1 hover:ring-sky-400 focus-visible:ring-2 focus-visible:ring-sky-600', drag.isDragging && 'opacity-30')}>
      {block.show?.rules.length ? <span className="absolute right-1 top-1 z-10 inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 font-sans text-[11px] font-semibold text-amber-900"><Eye className="h-3 w-3" aria-hidden /> Some readers</span> : null}
      <button type="button" aria-label={`Drag ${label}`} {...drag.listeners} tabIndex={-1} className={cn('absolute left-0 top-1/2 z-10 grid h-9 w-6 -translate-y-1/2 cursor-grab touch-none place-items-center rounded-r-lg bg-sky-600 text-white opacity-0 transition-opacity group-hover/block:opacity-100', selected && 'opacity-100')}><GripVertical className="h-4 w-4" aria-hidden /></button>
      <BlockView block={block} theme={design.theme} editing={selected} onProps={onProps} renderColumn={renderColumn} />
      {selected && (
        <div className="absolute -bottom-[18px] right-3 z-20 flex rounded-lg bg-slate-900 p-0.5 font-sans text-white shadow-lg" onClick={(e) => e.stopPropagation()}>
          {([['Move up', ArrowUp, () => onMove(-1), first], ['Move down', ArrowDown, () => onMove(1), last], ['Duplicate', Copy, onCopy, false], ['Save for later', Bookmark, onSave, false], ['Delete', Trash2, onDelete, false]] as [string, LucideIcon, () => void, boolean][]).map(([text, Icon, act, off]) => <button key={text} type="button" title={text} aria-label={text} disabled={off} onClick={act} className="grid h-8 w-8 place-items-center rounded-md hover:bg-slate-700 disabled:opacity-40"><Icon className="h-4 w-4" aria-hidden /></button>)}
        </div>
      )}
    </div>
  );
}

function Preview({ width, load }: { width: number; load: () => Promise<Result<{ html: string }>> }) {
  const [state, setState] = useState<{ html?: string; error?: string }>({});
  const fetcher = useRef(load);
  useEffect(() => { let on = true; fetcher.current().then((r) => { if (on) setState(r.ok ? { html: r.data.html } : { error: r.error }); }, () => on && setState({ error: 'The preview could not be made. Try again.' })); return () => { on = false; }; }, []);
  return (
    <div className="grid min-h-[70vh] justify-items-center bg-slate-200 p-4">
      {state.error ? <p className="self-center text-sm text-red-800">{state.error}</p> : state.html === undefined ? <span className="self-center"><Spinner /></span> : <iframe title="Preview" sandbox="" srcDoc={state.html} className="h-[75vh] max-w-full border-0 bg-white shadow-md" style={{ width, borderRadius: width === 375 ? 24 : 4 }} />}
    </div>
  );
}
