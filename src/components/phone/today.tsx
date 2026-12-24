'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { ChevronRight, X } from 'lucide-react';
import { dayName, localDay, moment, money } from '@/lib/app/format';
import { attempt, pictureOf } from '@/lib/app/store';
import { HIDDEN_STATUSES, type Reminder, type Snapshot } from '@/lib/app/types';
import { cn } from '@/lib/utils';
import { PaintingToday } from './painting';
import { Btn, Cap, Field, Heading, Picture, Title, useOne } from './ui';

export const isWaiting = (e: Snapshot['enquiries'][number]) => e.status === 'new' || e.status === 'follow_up';

/** One of the paintings hangs above the day. Another one every day. */
function Hanging({ studio, today }: { studio: Snapshot; today: string }) {
  const works = studio.works.filter((w) => w.image_url && !HIDDEN_STATUSES.includes(w.status));
  if (!works.length) return null;
  const work = works[Math.floor(Date.parse(today) / 86_400_000) % works.length];
  return (
    <a href={`#work/${work.id}`} className="relative -mt-[calc(env(safe-area-inset-top)+1.25rem)] block w-[42%] shrink-0 pt-[calc(env(safe-area-inset-top)+4.5rem)]">
      <svg aria-hidden viewBox="0 0 100 60" preserveAspectRatio="none" className="absolute inset-x-0 top-0 h-[calc(env(safe-area-inset-top)+4.75rem)] w-full text-ink">
        <path d="M20 60C34 34 47 10 50 0c3 10 17 35 30 60" fill="none" stroke="currentColor" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
      </svg>
      <Picture src={pictureOf(work)} alt={`${work.title}. Open this work.`} eager className="relative mx-auto max-h-44 w-full object-contain object-top" />
    </a>
  );
}

function Task({ task, today }: { task: Reminder; today: string }) {
  const late = Boolean(task.due_date && task.due_date < today);
  return (
    <li className="flex items-start gap-1">
      <button type="button" role="checkbox" aria-checked={task.done} aria-label={task.title} onClick={() => void attempt({ kind: 'change', change: { type: 'reminder-done', id: task.id, done: !task.done } })} className="-ml-2.5 grid h-12 w-12 shrink-0 place-items-center">
        <span className={cn('grid h-7 w-7 place-items-center rounded-full border-2', task.done ? 'border-transparent' : 'border-ink')}>{task.done && <Cap color="#2E8F57" className="h-8 w-8" ><path d="M22 33l7 7 13-15" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /></Cap>}</span>
      </button>
      <div className="min-w-0 flex-1 py-3">
        <p className={cn('text-[17px] leading-snug', task.done && 'text-stone line-through')}>{task.title}</p>
        {task.due_date && !task.done && <p className={cn('text-[15px]', late ? 'text-signal' : 'text-stone')}>{late ? `Since ${dayName(task.due_date, today).replace(/^Y/, 'y')}` : dayName(task.due_date, today)}</p>}
      </div>
      {task.done && <button type="button" aria-label={`Remove ${task.title}`} onClick={() => void attempt({ kind: 'change', change: { type: 'reminder-remove', id: task.id } })} className="grid h-12 w-12 shrink-0 place-items-center text-stone"><X className="h-5 w-5" aria-hidden /></button>}
    </li>
  );
}

function NewTask({ today, onDone }: { today: string; onDone: () => void }) {
  const [title, setTitle] = useState('');
  const [day, setDay] = useState(today);
  const one = useOne();
  const add = () => one(async () => { if (title.trim() && await attempt({ kind: 'change', change: { type: 'reminder', id: crypto.randomUUID(), title: title.trim(), due_date: day || null, related_type: null, related_id: null } })) onDone(); });
  return (
    <form className="space-y-4 rounded-lg bg-[#F6F4F1] p-4" onSubmit={(e) => { e.preventDefault(); void add(); }}>
      <Field label="What do you want to remember?" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} autoFocus enterKeyHint="done" />
      <Field label="When?" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
      <div className="flex gap-3"><Btn type="submit" look="main" disabled={!title.trim()}>Add</Btn><Btn look="quiet" onClick={onDone}>Cancel</Btn></div>
    </form>
  );
}

export function Today({ studio, helper }: { studio: Snapshot; helper: ReactNode }) {
  const today = localDay();
  const [adding, setAdding] = useState(false);
  const [all, setAll] = useState(false);
  const messages = studio.enquiries.filter(isWaiting);
  const tasks = useMemo(() => [...studio.reminders].sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999')), [studio.reminders]);
  const soon = tasks.filter((t) => t.due_date && t.due_date <= today);
  const shown = all ? tasks : [...soon, ...tasks.filter((t) => !soon.includes(t)).slice(0, Math.max(0, 4 - soon.length))];
  const late = studio.invoices.filter((i) => i.due_date < today);
  const shows = studio.shows.filter((s) => !s.end_date || s.end_date >= today);
  const quiet = !messages.length && !soon.some((t) => !t.done) && !late.length;
  const [weekday, date] = [new Intl.DateTimeFormat('en-GB', { weekday: 'long' }).format(new Date()), new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' }).format(new Date())];

  return (
    <div className="space-y-9">
      <header className="flex min-h-44 items-start justify-between gap-4">
        <div className="pt-2">
          <Title className="text-[35px] leading-none">{weekday}<br />{date}</Title>
          {quiet && !helper && <p className="mt-3 max-w-[18ch] text-[17px] leading-snug text-stone">Nothing is waiting for you. A good day to paint.</p>}
        </div>
        <Hanging studio={studio} today={today} />
      </header>

      {helper}

      <PaintingToday studio={studio} />

      {messages.length > 0 && (
        <section aria-labelledby="waiting">
          <Heading id="waiting">{messages.length === 1 ? 'One message to answer' : `${messages.length} messages to answer`}</Heading>
          <ul className="mt-2 divide-y divide-[#DDD9D3]">
            {messages.slice(0, 3).map((m) => (
              <li key={m.id}>
                <a href={`#message/${m.id}`} className="flex items-center gap-3 py-3">
                  <span className="min-w-0 flex-1"><span className="flex justify-between gap-3"><span className="truncate text-[17px] font-medium">{m.name}</span><span className="shrink-0 text-[15px] text-stone">{moment(m.created_at)}</span></span><span className="line-clamp-2 text-[16px] leading-snug text-stone">{m.message}</span></span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-stone" aria-hidden />
                </a>
              </li>
            ))}
          </ul>
          {messages.length > 3 && <a href="#messages" className="inline-flex min-h-12 items-center text-[17px] underline underline-offset-4">Show all messages</a>}
        </section>
      )}

      <section aria-labelledby="todo">
        <Heading id="todo">To do</Heading>
        {shown.length ? <ul className="mt-1">{shown.map((t) => <Task key={t.id} task={t} today={today} />)}</ul> : <p className="mt-2 text-[16px] text-stone">Framer, varnish, a call to a gallery: write it here, and your phone reminds you in the morning.</p>}
        <div className="mt-2">{adding ? <NewTask today={today} onDone={() => setAdding(false)} /> : <div className="flex flex-wrap gap-x-5 gap-y-2"><Btn onClick={() => setAdding(true)}>Add something to do</Btn>{tasks.length > shown.length && <Btn look="quiet" onClick={() => setAll(true)}>Show all {tasks.length}</Btn>}</div>}</div>
      </section>

      {late.length > 0 && (
        <section aria-labelledby="unpaid">
          <Heading id="unpaid">{late.length === 1 ? 'One invoice is late' : `${late.length} invoices are late`}</Heading>
          <ul className="mt-2 divide-y divide-[#DDD9D3]">{late.map((i) => (
            <li key={i.id}><a href={`/studio/invoices#${i.id}`} className="flex items-center justify-between gap-3 py-3"><span className="min-w-0"><span className="block truncate text-[17px] font-medium">{i.who ?? `Invoice ${i.number}`}</span><span className="text-[15px] text-stone">{i.who ? `Invoice ${i.number}, due ${dayName(i.due_date, today)}` : `Due ${dayName(i.due_date, today)}`}</span></span><span className="shrink-0 text-[17px]">{money(i.amount, i.currency)}</span></a></li>
          ))}</ul>
        </section>
      )}

      {shows.length > 0 && (
        <section aria-labelledby="shows">
          <Heading id="shows">Exhibitions</Heading>
          <ul className="mt-2 divide-y divide-[#DDD9D3]">{shows.map((s) => (
            <li key={s.id}><a href={`/studio/exhibitions/${s.id}`} className="block py-3"><span className="block text-[17px] font-medium">{s.title}</span><span className="text-[15px] text-stone">{[s.venue, s.start_date && (s.start_date > today ? `opens ${dayName(s.start_date, today)}` : s.end_date ? `open until ${dayName(s.end_date, today)}` : 'open now')].filter(Boolean).join(', ')}</span></a></li>
          ))}</ul>
        </section>
      )}
    </div>
  );
}
