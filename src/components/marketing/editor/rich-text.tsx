'use client';

import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Bold, Italic, Link2, List, ListOrdered, Underline } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useResources } from '../resources';

export function useMergeTags() {
  const { fields } = useResources();
  return [{ tag: '{{first_name|friend}}', label: 'First name' }, { tag: '{{last_name}}', label: 'Last name' }, { tag: '{{name|friend}}', label: 'Full name' }, { tag: '{{email}}', label: 'Email' }, { tag: '{{city}}', label: 'City' }, ...fields.map((f) => ({ tag: `{{field.${f.key}}}`, label: f.label })), { tag: '{{company}}', label: 'Your name' }, { tag: '{{date}}', label: 'Today’s date' }];
}
export function MergeMenu({ onPick, className }: { onPick: (tag: string) => void; className?: string }) {
  const tags = useMergeTags();
  return (
    <select aria-label="Insert a personal detail" value="" onChange={(e) => { if (e.target.value) onPick(e.target.value); }} className={cn('h-8 rounded-lg border border-slate-300 bg-white px-2 pr-6 text-xs font-medium text-slate-700', className)}>
      <option value="">Personalise…</option>
      {tags.map((t) => <option key={t.tag} value={t.tag}>{t.label}</option>)}
    </select>
  );
}

/** Only for showing text inside the editor. Whatever is sent or published is cleaned again on the server. */
export function safeForCanvas(html: string): string {
  if (typeof document === 'undefined') return '';
  const allowed = new Set(['P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'A', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'BLOCKQUOTE', 'SPAN', 'DIV', 'HR', 'CODE', 'SMALL']);
  const source = new DOMParser().parseFromString(html, 'text/html');
  const copy = (from: Node, to: Node) => from.childNodes.forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) to.appendChild(document.createTextNode(node.textContent ?? ''));
    else if (node instanceof Element) { if (allowed.has(node.tagName)) { const el = document.createElement(node.tagName); copy(node, el); to.appendChild(el); } else if (!/^(SCRIPT|STYLE|IFRAME|OBJECT)$/.test(node.tagName)) copy(node, to); }
  });
  const holder = document.createElement('div');
  copy(source.body, holder);
  return holder.innerHTML;
}

export function RichText({ html, onChange }: { html: string; onChange: (html: string) => void }) {
  const [link, setLink] = useState<string | null>(null);
  const last = useRef(html);
  const editor = useEditor({
    extensions: [StarterKit.configure({ heading: { levels: [2, 3] }, codeBlock: false, link: { openOnClick: false, autolink: true, protocols: ['mailto', 'tel'], isAllowedUri: (url, ctx) => /^\{\{/.test(url) || ctx.defaultValidate(url) } })],
    content: html, immediatelyRender: false, autofocus: 'end',
    editorProps: { attributes: { class: 'outline-none', 'aria-label': 'Text', role: 'textbox', 'aria-multiline': 'true' } },
    onUpdate: ({ editor: e }) => { last.current = e.getHTML(); onChange(last.current); },
  });
  useEffect(() => { if (editor && html !== last.current) { last.current = html; editor.commands.setContent(html, { emitUpdate: false }); } }, [editor, html]); // undo, or a rewrite
  const state = useEditorState({ editor, selector: ({ editor: e }) => (e ? { bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), bullet: e.isActive('bulletList'), ordered: e.isActive('orderedList'), link: e.isActive('link') } : null) });
  if (!editor) return null;
  const tool = (label: string, on: boolean | undefined, Icon: typeof Bold, act: () => void) => (
    <button type="button" aria-label={label} title={label} aria-pressed={on} onMouseDown={(e) => e.preventDefault()} onClick={act} className={cn('grid h-8 w-8 place-items-center rounded-lg text-slate-700 hover:bg-slate-100', on && 'bg-slate-900 text-white hover:bg-slate-700')}><Icon className="h-4 w-4" aria-hidden /></button>
  );
  return (
    <div onKeyDown={(e) => e.stopPropagation()}>
      <div role="toolbar" aria-label="Text formatting" className="mb-2 flex flex-wrap items-center gap-0.5 rounded-xl border border-slate-200 bg-white p-1 shadow-sm" style={{ fontFamily: 'var(--font-sans, sans-serif)' }}>
        {tool('Bold', state?.bold, Bold, () => editor.chain().focus().toggleBold().run())}
        {tool('Italic', state?.italic, Italic, () => editor.chain().focus().toggleItalic().run())}
        {tool('Underline', state?.underline, Underline, () => editor.chain().focus().toggleUnderline().run())}
        {tool('Bullet list', state?.bullet, List, () => editor.chain().focus().toggleBulletList().run())}
        {tool('Numbered list', state?.ordered, ListOrdered, () => editor.chain().focus().toggleOrderedList().run())}
        {tool('Link', state?.link, Link2, () => setLink(link === null ? (editor.getAttributes('link').href as string | undefined) ?? '' : null))}
        <MergeMenu className="ml-1" onPick={(tag) => editor.chain().focus().insertContent(tag).run()} />
        {link !== null && (
          <form className="flex w-full gap-1 p-1" onSubmit={(e) => { e.preventDefault(); const href = link.trim(); if (href) editor.chain().focus().extendMarkRange('link').setLink({ href: /^(https?:|mailto:|tel:|\/|\{\{)/i.test(href) ? href : `https://${href}` }).run(); else editor.chain().focus().extendMarkRange('link').unsetLink().run(); setLink(null); }}>
            <input autoFocus aria-label="Link address" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://… (empty removes the link)" className="h-8 min-w-0 flex-1 rounded-lg border border-slate-300 px-2 text-xs" />
            <button type="submit" className="h-8 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white">Set</button>
          </form>
        )}
      </div>
      <EditorContent editor={editor} className="mk-canvas-text" />
    </div>
  );
}
