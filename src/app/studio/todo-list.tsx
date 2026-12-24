'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { celebrate } from '@/components/studio/studio-helper';
import { dayName, localDay } from '@/lib/app/format';
import { praise } from '@/lib/app/helper';
import type { Change, Reminder } from '@/lib/app/types';
import { sendChange } from './enquiries/reply-box';

/** The same list as in the phone app, which also reminds of it in the morning. */
export function TodoList({ tasks: first }: { tasks: Reminder[] }) {
  const [tasks, setTasks] = useState(first);
  const [title, setTitle] = useState('');
  const [day, setDay] = useState('');
  const today = localDay();

  async function save(change: Change, next: Reminder[]) {
    const before = tasks;
    setTasks(next);
    const result = await sendChange(change);
    if (!result.ok) { setTasks(before); toast.error(result.error ?? 'That was not saved.'); }
    else celebrate(praise({ kind: 'change', change, key: '', at: new Date().toISOString() }, { works: [], enquiries: [], paintings: [], reminders: next }));
  }
  function add(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    const task = { id: crypto.randomUUID(), title: title.trim(), due_date: day || null, related_type: null, related_id: null };
    void save({ type: 'reminder', ...task }, [...tasks, { ...task, done: false }]);
    setTitle('');
    setDay('');
  }
  return (
    <>
      {tasks.length === 0 ? <p className="text-sm text-slate-500">Nothing on your list.</p> : (
        <ul className="space-y-1">
          {tasks.map((task) => (
            <li key={task.id}>
              <label className="flex min-h-10 cursor-pointer items-start gap-3 rounded-lg py-2 text-sm">
                <input type="checkbox" checked={task.done} onChange={() => void save({ type: 'reminder-done', id: task.id, done: !task.done }, tasks.map((t) => (t.id === task.id ? { ...t, done: !t.done } : t)))} className="mt-0.5 h-5 w-5 shrink-0 accent-slate-900" />
                <span className="min-w-0 flex-1"><span className={task.done ? 'text-slate-500 line-through' : 'text-slate-800'}>{task.title}</span>{task.due_date && !task.done && <span suppressHydrationWarning className={`block text-xs ${task.due_date < today ? 'font-semibold text-red-700' : 'text-slate-500'}`}>{dayName(task.due_date, today)}</span>}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="mt-4 flex flex-wrap gap-2">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Something to do" aria-label="Something to do" maxLength={300} className="min-w-40 flex-1" />
        <Input type="date" value={day} onChange={(e) => setDay(e.target.value)} aria-label="When" className="w-40" />
        <Button type="submit" variant="outline" disabled={!title.trim()}>Add</Button>
      </form>
    </>
  );
}
