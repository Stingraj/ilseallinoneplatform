'use client';

import { useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { ImageIcon } from 'lucide-react';
import type { Block, Theme } from '@/lib/marketing/types';
import { cash } from '../style';
import { useResources } from '../resources';
import { RichText, safeForCanvas } from './rich-text';

const HEADING = [34, 25, 19];
const s = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

const never = () => () => {};
/** Cleaning needs the browser's own parser. The server leaves the text out, because React does not repair inner HTML that differs. */
function SafeHtml({ html, empty = '' }: { html: string; empty?: string }) {
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  return inBrowser ? <div className="mk-canvas-text" dangerouslySetInnerHTML={{ __html: safeForCanvas(html) || empty }} /> : <div className="mk-canvas-text min-h-6" />;
}
function Empty({ children }: { children: ReactNode }) {
  return <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-slate-400 bg-white/70 px-4 py-8 text-center font-sans text-sm text-slate-600">{children}</div>;
}
/* eslint-disable @next/next/no-img-element -- email pictures come from anywhere and are shown at their own size */
function Card({ title, image, price, description, button, theme }: { title: string; image: string; price: string; description: string; button: string; theme: Theme }) {
  return (
    <div style={{ textAlign: 'left' }}>
      {image ? <img src={image} alt="" style={{ width: '100%', display: 'block' }} /> : <Empty><ImageIcon className="h-4 w-4" aria-hidden /> Picture</Empty>}
      <div style={{ paddingTop: 12, fontSize: 17, fontWeight: 700, lineHeight: 1.35 }}>{title || 'Name'}</div>
      {description && <div style={{ paddingTop: 4, fontSize: 14, opacity: 0.8 }}>{description}</div>}
      {price && <div style={{ paddingTop: 4, fontSize: 15 }}>{price}</div>}
      {button && <div style={{ paddingTop: 12 }}><Pill theme={theme}>{button}</Pill></div>}
    </div>
  );
}
const Pill = ({ theme, children }: { theme: Theme; children: ReactNode }) => <span style={{ display: 'inline-block', background: theme.accent, color: theme.accentText, borderRadius: theme.radius, padding: '13px 26px', fontWeight: 700, fontSize: 16, lineHeight: 1.2 }}>{children}</span>;

/** How a block looks on the canvas. It follows src/lib/marketing/render.ts, which makes the real email or page. */
export function BlockView({ block, theme, editing, onProps, renderColumn }: { block: Block; theme: Theme; editing: boolean; onProps: (props: Record<string, unknown>) => void; renderColumn: (index: number) => ReactNode }) {
  const { products, forms } = useResources();
  const x = block.props;
  const box: CSSProperties = { padding: '10px 28px', textAlign: (['left', 'center', 'right'].includes(s(x.align)) ? s(x.align) : 'left') as CSSProperties['textAlign'], fontFamily: theme.font, color: theme.text };
  const field = (value: string, key: string, label: string, style: CSSProperties) => (
    <textarea aria-label={label} rows={1} value={value} autoFocus onKeyDown={(e) => e.stopPropagation()} onChange={(e) => onProps({ [key]: e.target.value.replace(/\n/g, ' ') })} className="block w-full resize-none overflow-hidden bg-transparent outline-none [field-sizing:content]" style={{ ...style, textAlign: box.textAlign }} />
  );
  switch (block.type) {
    case 'heading': {
      const style: CSSProperties = { margin: 0, fontSize: HEADING[Math.min(Math.max(Number(x.level) || 1, 1), 3) - 1], lineHeight: 1.22, fontWeight: 700 };
      return <div style={box}>{editing ? field(s(x.text), 'text', 'Heading text', style) : <div style={style}>{s(x.text) || 'Heading'}</div>}</div>;
    }
    case 'text':
      return <div style={{ ...box, fontSize: 16, lineHeight: 1.6 }}>{editing ? <RichText html={s(x.html)} onChange={(html) => onProps({ html })} /> : <SafeHtml html={s(x.html)} empty="<p>Text</p>" />}</div>;
    case 'image':
      return <div style={box}>{s(x.src) ? <img src={s(x.src)} alt="" style={{ width: `${Number(x.width) || 100}%`, display: 'inline-block' }} /> : <Empty><ImageIcon className="h-4 w-4" aria-hidden /> Choose a picture on the right</Empty>}</div>;
    case 'logo':
      return <div style={box}>{s(x.src) ? <img src={s(x.src)} alt="" style={{ width: Number(x.width) || 140, display: 'inline-block' }} /> : <span style={{ fontSize: 18, fontWeight: 700 }}>{s(x.text) || 'Your name'}</span>}</div>;
    case 'button':
      return <div style={box}><Pill theme={theme}>{s(x.text) || 'Button'}</Pill>{!s(x.href) && <span className="ml-3 font-sans text-xs text-amber-800">No link yet</span>}</div>;
    case 'divider':
      return <div style={{ ...box, paddingTop: 14, paddingBottom: 14 }}><div style={{ borderTop: `1px solid ${s(x.color) || '#ddd'}` }} /></div>;
    case 'spacer':
      return <div style={{ height: Number(x.height) || 24 }} className="bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgb(148_163_184/.12)_6px_12px)]" />;
    case 'quote':
      return <div style={box}><div style={{ borderLeft: `3px solid ${theme.accent}`, padding: '4px 0 4px 18px', fontSize: 20, lineHeight: 1.45, fontStyle: 'italic', textAlign: 'left' }}>{editing ? field(s(x.text), 'text', 'Quote', { fontSize: 20, fontStyle: 'italic', lineHeight: 1.45 }) : s(x.text)}{s(x.by) && <div style={{ fontSize: 14, fontStyle: 'normal', paddingTop: 8, opacity: 0.75 }}>{s(x.by)}</div>}</div></div>;
    case 'video':
      return <div style={box}>{s(x.thumbnail) ? <img src={s(x.thumbnail)} alt="" style={{ width: '100%' }} /> : <Empty>Choose a still picture of the film</Empty>}<div style={{ paddingTop: 10, color: theme.accent, fontSize: 15 }}>▶ {s(x.alt) || 'Watch the video'}</div></div>;
    case 'social': {
      const links = (Array.isArray(x.links) ? x.links : []) as { network?: string; href?: string }[];
      return <div style={box}>{links.length ? links.map((l, i) => <span key={i} style={{ color: theme.accent, fontSize: 15, opacity: l.href ? 1 : 0.5 }}>{i > 0 && ' · '}<u>{l.network || 'Link'}</u></span>) : <Empty>Add your links on the right</Empty>}</div>;
    }
    case 'product':
      return <div style={box}><Card theme={theme} title={s(x.title)} image={s(x.image)} price={s(x.price)} description={s(x.description)} button={s(x.href) ? s(x.button) : ''} /></div>;
    case 'recommendations': {
      const count = Math.min(Math.max(Number(x.count) || 3, 1), 4);
      const shown = products.filter((p) => p.in_stock).slice(0, count);
      return (
        <div style={box}>
          {s(x.heading) && <div style={{ fontSize: 20, fontWeight: 700, paddingBottom: 10 }}>{s(x.heading)}</div>}
          {shown.length ? <div style={{ display: 'grid', gridTemplateColumns: `repeat(${shown.length}, 1fr)`, gap: 16 }}>{shown.map((p) => <Card key={p.id} theme={theme} title={p.title} image={p.image_url ?? ''} price={p.price === null ? '' : cash(Number(p.price), p.currency)} description="" button="" />)}</div> : <Empty>Fills itself once you have products under Shop</Empty>}
          <p className="mt-2 font-sans text-xs text-slate-500">Examples. Every reader gets their own choice.</p>
        </div>
      );
    }
    case 'feed':
      return <div style={box}>{[1, 2].map((n) => <div key={n} style={{ paddingBottom: 14 }}><div style={{ fontSize: 21, fontWeight: 700 }}>{n === 1 ? 'Your newest post' : 'The post before that'}</div><div style={{ fontSize: 15, opacity: 0.8 }}>The first lines of the post.</div></div>)}<p className="font-sans text-xs text-slate-500">Up to {Number(x.count) || 3} posts from your feed.</p></div>;
    case 'form': {
      const form = forms.find((f) => f.id === x.form_id);
      return <div style={box}><Empty>{form ? <>Form: <strong>{form.name}</strong>{form.status !== 'live' && ' (switch it on before you publish)'}</> : 'Choose a form on the right'}</Empty></div>;
    }
    case 'html':
      return <div style={box}>{s(x.html) ? <SafeHtml html={s(x.html)} /> : <Empty>Paste your HTML on the right</Empty>}</div>;
    case 'columns': {
      const widths = ({ '1-1': '1fr 1fr', '1-2': '1fr 2fr', '2-1': '2fr 1fr', '1-1-1': '1fr 1fr 1fr' } as Record<string, string>)[s(x.layout)] ?? '1fr 1fr';
      return <div style={{ display: 'grid', gridTemplateColumns: widths }}>{(block.columns ?? []).map((_, i) => <div key={i} className="min-w-0">{renderColumn(i)}</div>)}</div>;
    }
    default:
      return null;
  }
}
