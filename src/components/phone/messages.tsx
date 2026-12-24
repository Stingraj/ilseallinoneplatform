'use client';

import { useState } from 'react';
import { Mail, Phone } from 'lucide-react';
import { dayName, localDay, moment, money, plusDays } from '@/lib/app/format';
import { subject, type Job } from '@/lib/app/jobs';
import { publicLink } from '@/lib/app/link';
import { attempt, pictureOf } from '@/lib/app/store';
import { type Enquiry, type EnquiryStatus, type Snapshot } from '@/lib/app/types';
import { cn } from '@/lib/utils';
import { isWaiting } from './today';
import { Btn, button, Heading, input, Notice, Picture, Title, useOne } from './ui';
import { BackButton, Refused } from './works';

const LABEL: Record<EnquiryStatus, string> = { new: 'New', replied: 'Answered', follow_up: 'Follow up', closed: 'Closed', spam: 'Spam' };

export function Messages({ studio, jobs }: { studio: Snapshot; jobs: Job[] }) {
  const [all, setAll] = useState(false);
  const open = studio.enquiries.filter((e) => isWaiting(e) || jobs.some((j) => j.error && subject(j) === e.id));
  const list = all ? studio.enquiries.filter((e) => e.status !== 'spam') : open;
  return (
    <div className="space-y-5 pt-2">
      <Title>Messages</Title>
      <div role="group" aria-label="Which messages" className="flex gap-2">
        {([[false, 'To answer'], [true, 'All']] as const).map(([key, label]) => <button key={label} type="button" aria-pressed={all === key} onClick={() => setAll(key)} className={cn('min-h-11 rounded-full border-2 px-4 text-[16px]', all === key ? 'border-ink bg-ink text-white' : 'border-[#DDD9D3]')}>{label}</button>)}
      </div>
      {list.length === 0 ? <p className="text-[17px] leading-snug text-stone">{studio.enquiries.length ? 'You have answered everything.' : 'Messages from your website arrive here.'}</p> : (
        <ul className="divide-y divide-[#DDD9D3]">
          {list.map((m) => {
            const work = studio.works.find((w) => w.id === m.artwork_id);
            return (
              <li key={m.id}>
                <a href={`#message/${m.id}`} className="flex gap-3.5 py-4">
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-3"><span className={cn('truncate text-[17px]', m.status === 'new' && 'font-bold')}>{m.name}</span><span className="shrink-0 text-[15px] text-stone">{moment(m.created_at)}</span></span>
                    {work && <span className="block truncate text-[15px] text-stone">About {work.title}</span>}
                    <span className="mt-0.5 line-clamp-2 text-[16px] leading-snug [overflow-wrap:anywhere]">{m.message}</span>
                    {m.status !== 'new' && <span className="mt-1 block text-[15px] text-stone">{LABEL[m.status]}</span>}
                  </span>
                  {work && <Picture src={pictureOf(work, true)} alt="" className="h-16 w-16 shrink-0 object-contain" />}
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function MessageScreen({ studio, id, jobs, offline }: { studio: Snapshot; id: string; jobs: Job[]; offline: boolean }) {
  const message = studio.enquiries.find((e) => e.id === id);
  if (!message) return <div className="space-y-4"><BackButton to="messages" label="Messages" /><Title>This message is not here</Title><p className="text-[17px] text-stone">{offline ? 'Your phone has no signal. The message appears as soon as it has one.' : 'It may still be on its way, or it was deleted.'}</p><Refused jobs={jobs} about={id} /></div>;
  return <OpenMessage key={message.id} message={message} studio={studio} jobs={jobs} />;
}

function OpenMessage({ message, studio, jobs }: { message: Enquiry; studio: Snapshot; jobs: Job[] }) {
  const [text, setText] = useState('');
  const [asked, setAsked] = useState(false);
  const [reminded, setReminded] = useState<string | null>(null);
  const work = studio.works.find((w) => w.id === message.artwork_id);
  const first = message.name.split(/\s+/)[0];
  const one = useOne();
  const status = (s: EnquiryStatus) => attempt({ kind: 'change', change: { type: 'enquiry', id: message.id, status: s } });
  // What was typed goes away only when the phone has it.
  const reply = (send: boolean) => one(async () => { if (await attempt({ kind: 'change', change: { type: 'reply', id: message.id, replyId: crypto.randomUUID(), text: text.trim(), send } })) { setText(''); setAsked(false); } });
  const remind = (day: string) => one(async () => {
    const kept = await attempt({ kind: 'change', change: { type: 'reminder', id: crypto.randomUUID(), title: `Answer ${message.name}${work ? ` about ${work.title}` : ''}`, due_date: day, related_type: message.contact_id ? 'contact' : null, related_id: message.contact_id } });
    if (!kept) return;
    if (message.status === 'new') await status('follow_up');
    setReminded(day);
  });
  const details = () => {
    if (!work) return;
    const facts = [work.title, [work.medium, work.dimensions, work.year].filter(Boolean).join(', '), work.price !== null && work.status === 'Available' ? money(work.price, work.currency) : work.status === 'Available' ? '' : work.status, publicLink(work) ?? ''];
    setText((t) => `${t.trimEnd()}${t.trim() ? '\n\n' : ''}${facts.filter(Boolean).join('\n')}\n`);
  };
  const sending = new Set(jobs.flatMap((j) => (!j.error && j.kind === 'change' && j.change.type === 'reply' ? [j.change.replyId] : [])));
  const mailto = `mailto:${encodeURIComponent(message.email)}?subject=${encodeURIComponent(work ? `Re: ${work.title}` : 'Re: your message')}&body=${encodeURIComponent(text)}`;

  return (
    <div className="space-y-7">
      <BackButton to="messages" label="Messages" />
      <header>
        <Title>{message.name}</Title>
        <div className="mt-3 flex flex-wrap gap-x-6">
          <a href={`mailto:${encodeURIComponent(message.email)}`} className="inline-flex min-h-11 items-center gap-2 text-[16px] underline underline-offset-4"><Mail className="h-5 w-5 shrink-0" aria-hidden /><span className="break-all">{message.email}</span></a>
          {message.phone && <a href={`tel:${message.phone.replace(/[^\d+]/g, '')}`} className="inline-flex min-h-11 items-center gap-2 text-[16px] underline underline-offset-4"><Phone className="h-5 w-5" aria-hidden />{message.phone}</a>}
        </div>
      </header>
      {work && <a href={`#work/${work.id}`} className="flex items-center gap-4"><Picture src={pictureOf(work, true)} alt="" className="h-20 w-20 shrink-0 object-contain" /><span><span className="block text-[15px] text-stone">About</span><span className="block text-[17px] font-medium">{work.title}</span><span className="text-[15px] text-stone">{work.price === null ? 'No price yet' : money(work.price, work.currency)}, {work.status.toLowerCase()}</span></span></a>}

      <div className="space-y-4">
        <div><p className="whitespace-pre-line text-[17px] leading-relaxed [overflow-wrap:anywhere]">{message.message}</p><p className="mt-1.5 text-[15px] text-stone">{moment(message.created_at)}</p></div>
        {message.replies.map((r) => <div key={r.id} className="ml-8 rounded-lg bg-[#F6F4F1] px-4 py-3"><p className="whitespace-pre-line text-[17px] leading-relaxed [overflow-wrap:anywhere]">{r.text}</p><p className="mt-1.5 text-[15px] text-stone">{sending.has(r.id) ? 'Waiting to be sent' : `You, ${moment(r.at)}`}</p></div>)}
        <Refused jobs={jobs} about={message.id} />
      </div>

      <section aria-labelledby="answer" className="space-y-3">
        <Heading id="answer">{message.replies.length ? 'Write again' : `Answer ${first}`}</Heading>
        <textarea aria-labelledby="answer" value={text} onChange={(e) => { setText(e.target.value); setAsked(false); }} rows={6} maxLength={10000} className={cn(input, 'leading-relaxed')} />
        {work && <Btn look="quiet" className="px-0" onClick={details}>Add the details of {work.title}</Btn>}
        {asked ? (
          <Notice><p>Did you send it? Then it is noted here, and the message counts as answered.</p><div className="mt-3 flex gap-3"><Btn look="main" onClick={() => void reply(false)}>Yes, I sent it</Btn><Btn look="quiet" onClick={() => setAsked(false)}>No</Btn></div></Notice>
        ) : studio.mail.ready ? (
          <div><Btn look="main" disabled={!text.trim()} onClick={() => void reply(true)} className="w-full">Send</Btn><p className="mt-2 text-[15px] text-stone">Goes out from {studio.mail.from}.</p></div>
        ) : (
          <a href={text.trim() ? mailto : undefined} aria-disabled={!text.trim()} onClick={() => { if (text.trim()) setAsked(true); }} className={cn(button('main'), 'w-full', !text.trim() && 'opacity-50')}>Open in your mail app</a>
        )}
      </section>

      <section aria-labelledby="later" className="space-y-3">
        <Heading id="later">Not now</Heading>
        {reminded ? <p role="status" className="text-[17px]">It is on your list for {dayName(reminded, localDay()).replace(/^T/, 't')}.</p> : <div className="flex flex-wrap gap-3"><Btn onClick={() => void remind(plusDays(1))}>Remind me tomorrow</Btn><Btn onClick={() => void remind(plusDays(7))}>In a week</Btn></div>}
        <div className="flex flex-wrap gap-x-6">
          {message.status === 'closed' ? <Btn look="quiet" className="px-0" onClick={() => void status('new')}>Open it again</Btn> : <Btn look="quiet" className="px-0" onClick={() => void status('closed')}>It needs no answer</Btn>}
          <Btn look="quiet" className="px-0" onClick={() => void status('spam').then((kept) => { if (kept) window.location.hash = 'messages'; })}>It is spam</Btn>
        </div>
      </section>
    </div>
  );
}
