import { dayName, localDay, plusDays } from './format.ts';
import type { Job } from './jobs.ts';
import { dayNumber, isCurrent, isTime, minutes } from './painting.ts';
import { HIDDEN_STATUSES, type Snapshot, type Work } from './types.ts';

/** What the character says. It only ever speaks of what is really in the studio, and it never makes anything up. */

export interface Line { id: string; text: string; go?: { label: string; href: string }; mood?: 'sleepy' | 'happy' }

const first = (name: string) => name.trim().split(/\s+/)[0] || name;
const list = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const small = (day: string) => day.replace(/^(Today|Tomorrow|Yesterday)$/, (w) => w.toLowerCase());
/** "tomorrow", "Monday", "on 19 December". */
const on = (day: string, today: string) => small(dayName(day, today)).replace(/^(?=\d)/, 'on ');
/** "since yesterday", "since 19 December": nobody waits "since Today". */
const since = (day: string, today: string) => (day === today ? 'since this morning' : `since ${small(dayName(day, today))}`);

export function greeting(now: Date): string {
  const h = now.getHours();
  return h < 5 || h >= 22 ? '' : h < 12 ? 'Good morning.' : h < 18 ? 'Good afternoon.' : 'Good evening.';
}

/** The next useful things, the most pressing first. There is always at least one. */
export function lines(s: Snapshot, now = new Date(), waiting: { offline: boolean; unsent: number } = { offline: false, unsent: 0 }): Line[] {
  const today = localDay(now);
  const found: Line[] = [];
  const night = now.getHours() >= 22 || now.getHours() < 5;
  if (waiting.offline) found.push({ id: 'offline', text: waiting.unsent ? `There is no signal here. I am looking after ${waiting.unsent === 1 ? 'one change' : `${waiting.unsent} changes`} until it is back.` : 'There is no signal here. Go on as usual, I keep everything safe.' });
  if (night) found.push({ id: 'night', text: 'It is late. Everything here can wait until tomorrow. Sleep well.', mood: 'sleepy' });

  // Painting comes before paperwork.
  const current = s.paintings.filter(isCurrent);
  const open = (id?: string) => (id ? `#painting/${id}` : '#painting');
  const minute = now.getHours() * 60 + now.getMinutes();
  const missing = current.find((p) => !p.photos.some((x) => x.taken_on === today));
  if (isTime(s.times, now.getDay(), minute)) found.push({ id: 'time', text: `It is your painting time.${current[0] ? ` ${current[0].title} is waiting for you.` : ' What shall it be today?'}`, go: { label: current[0] ? 'Open it' : 'Start a painting', href: open(current[0]?.id) }, mood: 'happy' });

  // Whoever has waited longest comes first.
  const messages = s.enquiries.filter((e) => e.status === 'new' || e.status === 'follow_up').sort((a, b) => a.created_at.localeCompare(b.created_at));
  for (const e of messages.slice(0, 3)) {
    const work = s.works.find((w) => w.id === e.artwork_id);
    const day = localDay(new Date(e.created_at));
    found.push({ id: `message-${e.id}`, text: `${first(e.name)} wrote to you${work ? ` about ${work.title}` : ''}${day <= plusDays(-2, now) ? ` and has waited ${since(day, today)}` : ''}. Shall we answer?`, go: { label: `Answer ${first(e.name)}`, href: `#message/${e.id}` } });
  }
  const due = s.reminders.filter((r) => !r.done && r.due_date && r.due_date <= today).sort((a, b) => a.due_date!.localeCompare(b.due_date!));
  for (const r of due.slice(0, 3)) found.push({ id: `reminder-${r.id}`, text: `${r.due_date === today ? 'Today you wanted to remember this' : `This has been on your list ${since(r.due_date!, today)}`}: ${r.title.replace(/[.\s]+$/, '')}.`, ...(r.related_type === 'artwork' && r.related_id ? { go: { label: 'Open the work', href: `#work/${r.related_id}` } } : {}) });
  for (const i of s.invoices.filter((x) => x.due_date < today).slice(0, 2)) found.push({ id: `invoice-${i.id}`, text: `${i.who ? `${i.who} has` : `Invoice ${i.number} has`} not paid yet. It was due ${on(i.due_date, today)}. A friendly note often helps.`, go: { label: 'Open the invoice', href: `/studio/invoices/${i.id}` } });
  for (const x of s.shows.filter((x) => x.start_date && x.start_date >= today && x.start_date <= plusDays(21, now))) found.push({ id: `show-${x.id}`, text: `${x.title} opens ${on(x.start_date!, today)}${x.venue ? ` at ${x.venue}` : ''}. Is everything ready?`, go: { label: 'Open the exhibition', href: `/studio/exhibitions/${x.id}` } });

  // A photo at the end of the day's work: after painting time, or in the afternoon.
  if (missing && !night && minute >= (s.times.on && s.times.days.includes(now.getDay()) ? minutes(s.times.at) + 120 : 15 * 60)) found.push({ id: `day-${missing.id}`, text: `${missing.title} has no photo from today yet. Shall we take one?`, go: { label: 'Take it', href: open(missing.id) } });
  const full = current.find((p) => dayNumber(p, today) >= p.days && p.photos.length > 1);
  if (full) found.push({ id: `full-${full.id}`, text: `${full.days} days of ${full.title}! Shall we watch how it grew?`, go: { label: 'Watch it', href: open(full.id) }, mood: 'happy' });

  found.push(...tidying(s.works, today));
  const newest = s.works.reduce((latest, w) => (w.created_at > latest ? w.created_at : latest), '');
  if (!s.works.length) found.push({ id: 'first', text: 'Your archive is still empty. Shall we photograph the first painting?', go: { label: 'Add a painting', href: '#add' } });
  else if (localDay(new Date(newest)) <= plusDays(-30, now)) found.push({ id: 'new', text: `The last painting came in ${on(localDay(new Date(newest)), today)}. Is something new drying?`, go: { label: 'Add a painting', href: '#add' } });
  if (!found.some((l) => l.id !== 'night' && l.id !== 'offline')) found.push({ id: 'quiet', text: 'Nothing is waiting for you. A good day to paint.', mood: 'happy' });
  return found;
}

/** Small things that are missing. Two a day, and others tomorrow. */
function tidying(works: Work[], today: string): Line[] {
  const open = (w: Work, label: string) => ({ label, href: `#work/${w.id}` });
  const all = works.filter((w) => !HIDDEN_STATUSES.includes(w.status)).flatMap((w): Line[] => {
    if (!w.image_url) return [{ id: `photo-${w.id}`, text: `${w.title} has no photo yet. Is the light good today?`, go: open(w, 'Take one') }];
    const missing = [!w.dimensions && 'size', !w.medium && 'medium', !w.year && 'year'].filter(Boolean) as string[];
    if (w.is_public && missing.length) return [{ id: `details-${w.id}`, text: `${w.title} is on your website without its ${list(missing)}. Do you know ${missing.length > 1 ? 'them' : 'it'}?`, go: open(w, 'Fill it in') }];
    if (!w.is_public && w.status === 'Available') return [{ id: `public-${w.id}`, text: `${w.title} is for sale, but not on your website. Should people see it?`, go: open(w, 'Look at it') }];
    return [];
  });
  const from = all.length ? Math.floor(Date.parse(today) / 86_400_000) * 2 % all.length : 0;
  return [...all.slice(from), ...all.slice(0, from)].slice(0, 2);
}

/** What it says when Ilse has done something. null: nothing worth stopping for. before and after: the studio around the change. */
export function praise(job: Job, after: Pick<Snapshot, 'works' | 'enquiries' | 'reminders' | 'paintings'>, now = new Date()): { text: string; big: boolean } | null {
  const title = (id: string) => after.works.find((w) => w.id === id)?.title;
  if (job.kind === 'work') return job.fields ? { text: `${job.fields.title} is in your archive. I like it already.`, big: true } : { text: 'A new photo. Much better.', big: false };
  if (job.kind === 'day') {
    const p = after.paintings.find((x) => x.id === job.id);
    const n = p ? dayNumber(p, job.taken_on) : 0;
    if (p && p.photos.filter((x) => x.taken_on === job.taken_on).length > 1) return { text: `Another look at ${p.title}. I like this one too.`, big: false };
    return { text: !p ? 'I have the photo.' : n === 1 ? `The first day of ${p.title}. How exciting!` : n >= p.days ? `Day ${n} of ${p.title}. You really did it!` : `Day ${n} of ${p.title}. It is growing.`, big: !p || n === 1 || n >= p.days };
  }
  const c = job.change;
  switch (c.type) {
    case 'painting-finish': return c.date ? { text: `${after.paintings.find((p) => p.id === c.id)?.title ?? 'The painting'} is finished! Let me look at it for a while.`, big: true } : null;
    case 'sold': return { text: `Sold! ${title(c.id) ?? 'The painting'} has a new home.`, big: true };
    case 'work':
      if (c.fields.status === 'Sold') return { text: `Sold! ${title(c.id) ?? 'The painting'} has a new home.`, big: true };
      if (c.fields.is_public === true) return { text: `${title(c.id) ?? 'The painting'} is on its way to your website.`, big: false };
      return null;
    case 'reply': {
      const who = after.enquiries.find((e) => e.id === c.id);
      const left = after.enquiries.filter((e) => e.status === 'new' || e.status === 'follow_up').length;
      return { text: `${who ? `${first(who.name)} will be glad to hear from you.` : 'Well answered.'}${left ? '' : ' That was the last one.'}`, big: !left };
    }
    case 'reminder-done': {
      if (!c.done) return null;
      const today = localDay(now);
      const left = after.reminders.some((r) => !r.done && r.due_date && r.due_date <= today);
      return { text: left ? 'Done. One thing less to think about.' : 'Done, and nothing else for today. Well done!', big: !left };
    }
    default: return null;
  }
}

/** What people ask in the first weeks. */
export const QUESTIONS: { id: string; ask: string; answer: string; go?: { label: string; href: string } }[] = [
  { id: 'add', ask: 'How do I add a painting?', answer: 'Press the big pink cap at the bottom. Take a photo, pull the four corners onto the painting, and write down what you know. The rest can wait.', go: { label: 'Add one now', href: '#add' } },
  { id: 'diary', ask: 'How do I follow a painting for 30 days?', answer: 'Press Painting on Today and give it a name. Take one photo a day. Every photo fills a cap, and at the end you can watch it grow.', go: { label: 'Go there', href: '#painting' } },
  { id: 'time', ask: 'Can you remind me to paint?', answer: 'Yes. Choose your days and a time, and your phone tells you. You can also put it in your calendar.', go: { label: 'Choose a time', href: '#painting' } },
  { id: 'sold', ask: 'Somebody bought a painting. What now?', answer: 'Open the painting and press Sold. Write down the price and who bought it. On your website it then shows as sold.', go: { label: 'Go to the works', href: '#works' } },
  { id: 'show', ask: 'How do I show my work to somebody next to me?', answer: 'In Works, press “Show them to someone”. They see one painting at a time, without prices.', go: { label: 'Show them now', href: '#show' } },
  { id: 'price', ask: 'Who can see my prices?', answer: 'Only you, until you allow it. Open a painting, press “Change details”, and look for “Show the price there”.', go: { label: 'Go to the works', href: '#works' } },
  { id: 'answer', ask: 'How do I answer a message?', answer: 'Open it and write. One press adds the details of the painting. If you have no time now, let me remind you tomorrow.', go: { label: 'Go to the messages', href: '#messages' } },
  { id: 'signal', ask: 'What if there is no signal?', answer: 'Go on as usual. I keep your changes on this phone and send them as soon as the signal is back.' },
  { id: 'letter', ask: 'How do I send a newsletter?', answer: 'That is in the big studio, under Email and marketing. It is easier on a computer.', go: { label: 'Open it', href: '/studio/marketing' } },
  { id: 'money', ask: 'Where are my sales and invoices?', answer: 'In the big studio, under Sales and Invoices. When an invoice is late, I tell you.', go: { label: 'Open the sales', href: '/studio/sales' } },
];
