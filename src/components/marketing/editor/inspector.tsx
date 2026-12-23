'use client';

import { useState } from 'react';
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import { aiRewrite } from '@/app/actions/marketing-admin';
import { createBlock, FONTS } from '@/lib/marketing/design';
import type { Block, Theme } from '@/lib/marketing/types';
import { PictureField } from '../asset-picker';
import { useResources } from '../resources';
import { RuleBuilder } from '../rule-builder';
import { cash } from '../style';
import { AreaField, Btn, CheckField, ColorField, IconBtn, Segmented, SelectField, TextField, useAct } from '../ui';

const s = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const LINK_HINT = 'Start with https://, or use {{cart_url}} in a basket reminder.';

function Rewrite({ text, onChange }: { text: string; onChange: (text: string) => void }) {
  const { connected } = useResources();
  const [wish, setWish] = useState('');
  const { busy, run } = useAct();
  if (!connected.includes('ai')) return null;
  const go = (instruction: string) => run(() => aiRewrite(text, instruction), { then: onChange, done: 'Rewritten. Undo brings the old text back.' });
  return (
    <div className="space-y-2 rounded-xl bg-slate-50 p-3">
      <p className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-700"><Sparkles className="h-3.5 w-3.5" aria-hidden /> Rewrite</p>
      <div className="flex flex-wrap gap-1.5">{['Shorter', 'Warmer', 'Clearer', 'Fix spelling'].map((w) => <Btn key={w} small variant="secondary" busy={busy} disabled={text.replace(/<[^>]+>/g, '').trim().length < 3} onClick={() => go(`${w}. Keep any HTML tags and {{tags}} as they are.`)}>{w}</Btn>)}</div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); go(`${wish}. Keep any HTML tags and {{tags}} as they are.`); }}><div className="flex-1"><TextField hideLabel label="Your own instruction" placeholder="Or say how" value={wish} onChange={(e) => setWish(e.target.value)} /></div><Btn type="submit" small variant="secondary" busy={busy} disabled={wish.trim().length < 3}>Go</Btn></form>
    </div>
  );
}

export function Inspector({ block, onChange, onProps }: { block: Block; onChange: (block: Block) => void; onProps: (props: Record<string, unknown>) => void }) {
  const { products, forms, currency } = useResources();
  const x = block.props;
  const input = (key: string, label: string, hint?: string, type = 'text') => <TextField label={label} hint={hint} type={type} value={s(x[key])} onChange={(e) => onProps({ [key]: type === 'number' ? Number(e.target.value) : e.target.value })} />;
  const align = <div><p className="mb-1.5 text-[13px] font-semibold text-slate-700">Position</p><Segmented label="Position" value={(s(x.align) || 'left') as 'left'} onChange={(v) => onProps({ align: v })} options={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Middle' }, { value: 'right', label: 'Right' }] as { value: 'left'; label: string }[]} /></div>;
  const range = (key: string, label: string, min: number, max: number, unit: string, fallback: number) => (
    <label className="block text-[13px] font-semibold text-slate-700">{label}: {Number(x[key]) || fallback}{unit}<input type="range" min={min} max={max} value={Number(x[key]) || fallback} onChange={(e) => onProps({ [key]: Number(e.target.value) })} className="mt-2 w-full accent-slate-900" /></label>
  );
  return (
    <div className="space-y-4">
      {block.type === 'heading' && <>{<AreaField label="Text" value={s(x.text)} onChange={(e) => onProps({ text: e.target.value.replace(/\n/g, ' ') })} />}<div><p className="mb-1.5 text-[13px] font-semibold text-slate-700">Size</p><Segmented label="Size" value={s(x.level) || '1'} onChange={(v) => onProps({ level: Number(v) })} options={[{ value: '1', label: 'Large' }, { value: '2', label: 'Medium' }, { value: '3', label: 'Small' }]} /></div>{align}<Rewrite text={s(x.text)} onChange={(text) => onProps({ text: text.replace(/<[^>]+>/g, '') })} /></>}
      {block.type === 'text' && <><p className="text-sm text-slate-600">Type straight into the text on the left.</p>{align}<Rewrite text={s(x.html)} onChange={(html) => onProps({ html: /<\w/.test(html) ? html : html.split(/\n{2,}/).map((t) => `<p>${t.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`).join('') })} /></>}
      {block.type === 'image' && <><PictureField label="Picture" value={s(x.src)} onChange={(src, alt) => onProps({ src, ...(alt && !x.alt ? { alt } : {}) })} />{input('alt', 'Description', 'Read aloud to people who cannot see the picture, and shown when pictures are blocked.')}{input('href', 'Link', LINK_HINT)}{range('width', 'Width', 10, 100, '%', 100)}{align}</>}
      {block.type === 'logo' && <><PictureField label="Logo" value={s(x.src)} onChange={(src) => onProps({ src })} />{input('text', 'Name', 'Shown when there is no logo picture.')}{input('href', 'Link')}{range('width', 'Width', 30, 400, ' px', 140)}{align}</>}
      {block.type === 'button' && <>{input('text', 'Text on the button')}{input('href', 'Link', LINK_HINT)}{align}</>}
      {block.type === 'divider' && <ColorField label="Colour" value={s(x.color) || '#DDDDD8'} onChange={(color) => onProps({ color })} />}
      {block.type === 'spacer' && range('height', 'Height', 4, 200, ' px', 24)}
      {block.type === 'quote' && <><AreaField label="Quote" value={s(x.text)} onChange={(e) => onProps({ text: e.target.value })} />{input('by', 'Who said it')}</>}
      {block.type === 'video' && <><PictureField label="Still picture" value={s(x.thumbnail)} onChange={(thumbnail) => onProps({ thumbnail })} />{input('href', 'Link to the film', 'Mail programs cannot play films, so the picture opens it.')}{input('alt', 'Text below')}</>}
      {block.type === 'html' && <AreaField label="HTML" className="min-h-[260px] font-mono text-xs" value={s(x.html)} onChange={(e) => onProps({ html: e.target.value })} hint="Scripts, forms and frames are taken out before it is sent." />}
      {block.type === 'feed' && <><p className="text-sm text-slate-600">Used in campaigns that follow an RSS feed.</p>{range('count', 'Most posts', 1, 20, '', 3)}<CheckField label="Show pictures" checked={x.showImage !== false} onChange={(showImage) => onProps({ showImage })} /></>}
      {block.type === 'recommendations' && <>{input('heading', 'Heading')}{range('count', 'How many', 1, 4, '', 3)}<p className="text-sm text-slate-600">Chosen for each reader from what they looked at and bought, and otherwise what sells best.</p></>}
      {block.type === 'form' && <SelectField label="Form" value={s(x.form_id)} onChange={(e) => onProps({ form_id: e.target.value })} options={[{ value: '', label: forms.length ? 'Choose a form' : 'Make one under Forms first' }, ...forms.filter((f) => f.kind !== 'popup').map((f) => ({ value: f.id, label: f.name }))]} />}
      {block.type === 'product' && (
        <>
          <SelectField label="Fill in from the catalogue" value="" onChange={(e) => { const p = products.find((q) => q.id === e.target.value); if (p) onProps({ title: p.title, description: (p.description ?? '').slice(0, 160), price: p.price === null ? '' : cash(Number(p.price), p.currency || currency), image: p.image_url ?? '', href: p.url ?? '' }); }} options={[{ value: '', label: products.length ? 'Choose…' : 'No products yet' }, ...products.map((p) => ({ value: p.id, label: p.title }))]} />
          {input('title', 'Name')}{input('description', 'Description')}{input('price', 'Price')}<PictureField label="Picture" value={s(x.image)} onChange={(image) => onProps({ image })} />{input('href', 'Link', LINK_HINT)}{input('button', 'Text on the button')}
        </>
      )}
      {block.type === 'social' && (() => {
        const links = (Array.isArray(x.links) ? x.links : []) as { network: string; href: string }[];
        const set = (i: number, next: Partial<{ network: string; href: string }>) => onProps({ links: links.map((l, j) => (j === i ? { ...l, ...next } : l)) });
        return <>{links.map((l, i) => <div key={i} className="flex items-end gap-2"><div className="w-28"><TextField label={i ? undefined : 'Name'} aria-label="Name" value={l.network} onChange={(e) => set(i, { network: e.target.value })} /></div><div className="flex-1"><TextField label={i ? undefined : 'Link'} aria-label="Link" value={l.href} placeholder="https://" onChange={(e) => set(i, { href: e.target.value })} /></div><IconBtn label="Remove" onClick={() => onProps({ links: links.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" aria-hidden /></IconBtn></div>)}<Btn variant="secondary" small onClick={() => onProps({ links: [...links, { network: '', href: '' }] })}><Plus className="h-4 w-4" aria-hidden /> Add link</Btn>{align}</>;
      })()}
      {block.type === 'columns' && <SelectField label="Layout" value={s(x.layout)} onChange={(e) => { const n = e.target.value === '1-1-1' ? 3 : 2; const now = block.columns ?? []; const columns = n > now.length ? [...now, ...Array.from({ length: n - now.length }, () => [createBlock('text')])] : n < now.length ? [...now.slice(0, n - 1), now.slice(n - 1).flat()] : now; onChange({ ...block, props: { ...x, layout: e.target.value }, columns }); }} options={[{ value: '1-1', label: 'Two, equal' }, { value: '1-2', label: 'Narrow, wide' }, { value: '2-1', label: 'Wide, narrow' }, { value: '1-1-1', label: 'Three' }]} />}

      <details className="rounded-xl border border-slate-200 p-3" open={Boolean(block.show?.rules.length)}>
        <summary className="cursor-pointer text-sm font-semibold text-slate-800">Who sees this {block.show?.rules.length ? '(limited)' : '(everyone)'}</summary>
        <div className="mt-3"><RuleBuilder simple value={block.show ?? { match: 'all', rules: [] }} onChange={(show) => onChange({ ...block, show: show.rules.length ? show : null })} /></div>
      </details>
    </div>
  );
}

export function ThemePanel({ theme, page, onChange }: { theme: Theme; page: boolean; onChange: (theme: Theme) => void }) {
  const { brand } = useResources();
  const set = (next: Partial<Theme>) => onChange({ ...theme, ...next });
  return (
    <div className="space-y-4">
      {Object.keys(brand).some((k) => k !== 'logo_url') && <Btn variant="secondary" small onClick={() => { const { logo_url: _logo, ...colours } = brand; void _logo; set(colours); }}>Use my brand colours</Btn>}
      <SelectField label="Typeface" value={theme.font} onChange={(e) => set({ font: e.target.value })} options={FONTS.map((f) => ({ value: f.value, label: f.name }))} />
      <ColorField label="Background" value={theme.background} onChange={(background) => set({ background })} />
      <ColorField label="Paper" value={theme.surface} onChange={(surface) => set({ surface })} />
      <ColorField label="Text" value={theme.text} onChange={(text) => set({ text })} />
      <ColorField label="Buttons and links" value={theme.accent} onChange={(accent) => set({ accent })} />
      <ColorField label="Text on buttons" value={theme.accentText} onChange={(accentText) => set({ accentText })} />
      <label className="block text-[13px] font-semibold text-slate-700">Round corners: {theme.radius} px<input type="range" min={0} max={40} value={theme.radius} onChange={(e) => set({ radius: Number(e.target.value) })} className="mt-2 w-full accent-slate-900" /></label>
      <label className="block text-[13px] font-semibold text-slate-700">Width: {theme.width} px<input type="range" min={page ? 480 : 480} max={page ? 1200 : 700} step={10} value={theme.width} onChange={(e) => set({ width: Number(e.target.value) })} className="mt-2 w-full accent-slate-900" /></label>
    </div>
  );
}
