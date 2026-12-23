import type { Rule, RuleGroup, Step, StepType, Trigger } from '../types.ts';

/** The journey machine: a tree of steps. Pure functions; the worker supplies the database and the outside world. */

export const STEP_INFO: Record<StepType, { name: string; group: 'Messages' | 'Timing' | 'Decisions' | 'Contact' | 'Connect'; hint: string; branches?: [string, string] }> = {
  email: { name: 'Send email', group: 'Messages', hint: 'An email from this journey' },
  sms: { name: 'Send text message', group: 'Messages', hint: 'To people who agreed to texts' },
  whatsapp: { name: 'Send WhatsApp', group: 'Messages', hint: 'An approved template' },
  push: { name: 'Send notification', group: 'Messages', hint: 'To browsers that allowed it' },
  wait: { name: 'Wait', group: 'Timing', hint: 'Minutes, hours, days or weeks' },
  wait_until: { name: 'Wait for something', group: 'Timing', hint: 'Until they act, or time runs out', branches: ['It happened', 'Time ran out'] },
  wait_time: { name: 'Wait for a time of day', group: 'Timing', hint: 'In the contact’s own time zone' },
  condition: { name: 'If / else', group: 'Decisions', hint: 'Two paths, by who they are or what they did', branches: ['Yes', 'No'] },
  split: { name: 'Random split', group: 'Decisions', hint: 'Test two paths against each other', branches: ['Path A', 'Path B'] },
  tag: { name: 'Add or remove a tag', group: 'Contact', hint: 'Label the contact' },
  list: { name: 'Add to or remove from a list', group: 'Contact', hint: 'Change their lists' },
  field: { name: 'Change a field', group: 'Contact', hint: 'Store a value' },
  score: { name: 'Change the score', group: 'Contact', hint: 'Add or take away points' },
  unsubscribe: { name: 'Unsubscribe', group: 'Contact', hint: 'Stop marketing emails' },
  notify: { name: 'Tell a teammate', group: 'Connect', hint: 'An email to you or a colleague' },
  webhook: { name: 'Call a webhook', group: 'Connect', hint: 'n8n, Zapier or your own system' },
  journey: { name: 'Start another journey', group: 'Connect', hint: 'Hand over to another journey' },
  exit: { name: 'End here', group: 'Decisions', hint: 'Leave the journey' },
};

export const TRIGGER_INFO: Record<string, { name: string; hint: string; event?: string }> = {
  subscribed: { name: 'Someone subscribes', hint: 'Welcome series', event: 'subscribed' },
  form: { name: 'Someone fills in a form', hint: 'Lead capture', event: 'form' },
  tag: { name: 'A tag is added', hint: 'Onboarding, interests', event: 'tag_added' },
  list: { name: 'Someone joins a list', hint: 'Course or event lists', event: 'list_joined' },
  segment: { name: 'Someone matches a segment', hint: 'Checked every few minutes' },
  order: { name: 'Someone buys', hint: 'Thank you, reviews, care tips', event: 'order' },
  cart_abandoned: { name: 'A cart is abandoned', hint: 'Remind them once or twice', event: 'cart_abandoned' },
  birthday: { name: 'Birthday', hint: 'On the day, or some days before' },
  date_field: { name: 'Anniversary of a date', hint: 'Uses a date field' },
  inactive: { name: 'Someone goes quiet', hint: 'No opens for some time' },
  open: { name: 'An email is opened', hint: 'A certain campaign, or any', event: 'open' },
  click: { name: 'A link is clicked', hint: 'Optionally only certain links', event: 'click' },
  page_view: { name: 'A web page is visited', hint: 'Needs the tracking script', event: 'page_view' },
  custom: { name: 'Your own event', hint: 'Sent through the API', event: 'custom' },
};

export interface JourneyEvent { type: string; campaign_id?: string | null; data?: Record<string, unknown> | null }

export function triggerMatches(trigger: Trigger, event: JourneyEvent): boolean {
  if (TRIGGER_INFO[trigger.type]?.event !== event.type) return false;
  const data = event.data ?? {};
  const has = (needle: string | undefined, hay: unknown) => !needle || String(typeof hay === 'string' ? hay : JSON.stringify(hay ?? '')).toLowerCase().includes(needle.toLowerCase());
  switch (trigger.type) {
    case 'tag': return !trigger.tag || data.tag === trigger.tag;
    case 'list': return !trigger.list_id || data.list_id === trigger.list_id;
    case 'form': return !trigger.form_id || data.form_id === trigger.form_id;
    case 'open': return !trigger.campaign_id || event.campaign_id === trigger.campaign_id;
    case 'click': return (!trigger.campaign_id || event.campaign_id === trigger.campaign_id) && has(trigger.contains, data.url);
    case 'page_view': return has(trigger.contains, data.url);
    case 'order': return has(trigger.product, data.items);
    case 'custom': return !trigger.event || data.name === trigger.event;
    default: return true;
  }
}

/** Which event a waiting contact is waiting for. */
export interface Waiting { event: string; contains?: string; campaign?: string }
export function wakes(waiting: Waiting | null, event: JourneyEvent, message?: { step?: string | null }): boolean {
  if (!waiting || waiting.event !== event.type) return false;
  if (waiting.campaign && waiting.campaign !== message?.step) return false;
  return !waiting.contains || JSON.stringify(event.data ?? {}).toLowerCase().includes(waiting.contains.toLowerCase());
}

export function findStep(steps: Step[], id: string | null): Step | null {
  for (const step of steps) {
    if (step.id === id) return step;
    const inside = findStep(step.yes ?? [], id) ?? findStep(step.no ?? [], id);
    if (inside) return inside;
  }
  return null;
}
/** The step that follows, climbing out of a branch when the branch has ended. */
export function stepAfter(steps: Step[], id: string, outer: string | null = null): string | null | undefined {
  for (let i = 0; i < steps.length; i++) {
    const following = steps[i + 1]?.id ?? outer;
    if (steps[i].id === id) return following;
    for (const branch of [steps[i].yes ?? [], steps[i].no ?? []]) {
      const found = stepAfter(branch, id, following);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}
export const branchStart = (steps: Step[], step: Step, yes: boolean): string | null => (yes ? step.yes : step.no)?.[0]?.id ?? stepAfter(steps, step.id) ?? null;

export function flatten(steps: Step[]): Step[] {
  return steps.flatMap((step) => [step, ...flatten(step.yes ?? []), ...flatten(step.no ?? [])]);
}

const UNIT = { minutes: 60_000, hours: 3_600_000, days: 86_400_000, weeks: 604_800_000 } as const;
export const waitMs = (config: Record<string, unknown>) => Math.min(Math.max(Number(config.amount) || 0, 0) * (UNIT[config.unit as keyof typeof UNIT] ?? UNIT.days), 366 * UNIT.days);

const hasRules = (group: RuleGroup | null | undefined) => Boolean(group?.rules?.length);
const incomplete = (group: RuleGroup): boolean => group.rules.some((rule) => ('rules' in rule ? incomplete(rule) : !(rule as Rule).field || (!['is_set', 'is_not_set', 'did', 'did_not'].includes((rule as Rule).op) && String((rule as Rule).value ?? '') === '')));

/** Everything that would make a journey misbehave, in words a person can act on. Empty = ready to switch on. */
export function journeyProblems(trigger: Trigger, steps: Step[]): { step?: string; text: string }[] {
  const problems: { step?: string; text: string }[] = [];
  if (!TRIGGER_INFO[trigger.type]) problems.push({ text: 'Choose what starts this journey.' });
  if (trigger.type === 'segment' && !trigger.segment_id) problems.push({ text: 'Choose the segment that starts this journey.' });
  if (trigger.type === 'date_field' && !trigger.field) problems.push({ text: 'Choose the date field that starts this journey.' });
  if (!steps.length) problems.push({ text: 'Add at least one step.' });
  const ids = new Set<string>();
  for (const step of flatten(steps)) {
    const c = step.config;
    const missing = (text: string) => problems.push({ step: step.id, text: `${STEP_INFO[step.type]?.name ?? 'Step'}: ${text}` });
    if (ids.has(step.id)) missing('this step was copied incorrectly; delete it and add it again');
    ids.add(step.id);
    if (step.type === 'email' && !String(c.subject ?? '').trim()) missing('write a subject line');
    if (step.type === 'email' && !(c.design as { blocks?: unknown[] } | undefined)?.blocks?.length && !c.html) missing('add some content');
    if ((step.type === 'sms' || step.type === 'push') && !String(c.body ?? '').trim()) missing('write the message');
    if (step.type === 'whatsapp' && !c.template) missing('name the approved template');
    if (step.type === 'wait' && !waitMs(c)) missing('set how long to wait');
    if (step.type === 'wait_until' && (!c.event || !waitMs(c))) missing('choose what to wait for, and for how long');
    if (step.type === 'condition' && (!hasRules(c.rules as RuleGroup) || incomplete(c.rules as RuleGroup))) missing('complete the condition');
    if (step.type === 'tag' && !String(c.tag ?? '').trim()) missing('choose a tag');
    if (step.type === 'list' && !c.list_id) missing('choose a list');
    if (step.type === 'field' && !c.field) missing('choose a field');
    if (step.type === 'webhook' && !/^https?:\/\//.test(String(c.url ?? ''))) missing('enter the web address');
    if (step.type === 'notify' && !/@/.test(String(c.to ?? ''))) missing('enter the email address');
    if (step.type === 'journey' && !c.automation_id) missing('choose the journey');
  }
  return problems;
}

let counter = 0;
const step = (type: StepType, config: Record<string, unknown>, extra: Partial<Step> = {}): Step => ({ id: `s${Date.now().toString(36)}${(counter++).toString(36)}`, type, config, ...extra });
const email = (subject: string, blocks: [string, Record<string, unknown>][]) => step('email', { subject, design: { blocks: blocks.map(([type, props]) => ({ id: `b${(counter++).toString(36)}`, type, props })) } });
const p = (...lines: string[]): [string, Record<string, unknown>] => ['text', { html: lines.map((l) => `<p>${l}</p>`).join('') }];
const h = (text: string): [string, Record<string, unknown>] => ['heading', { text, level: 1 }];
const b = (text: string, href = ''): [string, Record<string, unknown>] => ['button', { text, href }];

/** Ready-made journeys. Each call makes fresh step ids. */
export const JOURNEY_RECIPES: { id: string; name: string; hint: string; build: () => { trigger: Trigger; steps: Step[]; reentry: 'once' | 'after_exit' | 'always' } }[] = [
  { id: 'welcome', name: 'Welcome series', hint: 'Three emails for new subscribers', build: () => ({ trigger: { type: 'subscribed' }, reentry: 'once', steps: [
    email('Welcome, {{first_name|friend}}', [h('Thank you for joining'), p('Hello {{first_name|there}},', 'It is good to have you here. I write when there is something worth showing: new work, exhibitions, and notes from the studio.'), b('See recent work')]),
    step('wait', { amount: 3, unit: 'days' }),
    email('How the work is made', [h('From the studio'), p('A short look at how a piece begins, and what happens before it leaves the studio.'), b('Read more')]),
    step('wait_until', { event: 'click', amount: 4, unit: 'days' }, { yes: [step('tag', { action: 'add', tag: 'Interested' })], no: [email('A few pieces you may like', [h('Chosen for you'), ['recommendations', { heading: '', count: 3 }]])] }),
  ] }) },
  { id: 'cart', name: 'Abandoned cart', hint: 'Two reminders, and it stops when they buy', build: () => ({ trigger: { type: 'cart_abandoned' }, reentry: 'after_exit', steps: [
    email('You left something behind', [h('Still thinking it over?'), p('Your selection is saved:'), ['html', { html: '{{cart_items}}' }], b('Return to your cart', '{{cart_url}}')]),
    step('wait_until', { event: 'order', amount: 1, unit: 'days' }, { yes: [step('exit', {})], no: [email('A last note about your cart', [h('It is still here'), p('Reply to this email if you have a question before you decide.'), ['html', { html: '{{cart_items}}' }], b('Return to your cart', '{{cart_url}}')])] }),
  ] }) },
  { id: 'birthday', name: 'Birthday', hint: 'A greeting on the day, every year', build: () => ({ trigger: { type: 'birthday', days: 0 }, reentry: 'always', steps: [step('wait_time', { hour: 9 }), email('Happy birthday, {{first_name|friend}}', [h('Happy birthday'), p('Wishing you a good year, from everyone in the studio.')])] }) },
  { id: 'winback', name: 'Win back', hint: 'For people who stopped opening', build: () => ({ trigger: { type: 'inactive', days: 90 }, reentry: 'once', steps: [
    email('Shall we stay in touch?', [h('It has been a while'), p('Would you still like to hear from the studio? Press the button and nothing changes.'), b('Yes, keep writing')]),
    step('wait_until', { event: 'click', amount: 14, unit: 'days' }, { yes: [step('tag', { action: 'add', tag: 'Back again' })], no: [step('unsubscribe', {})] }),
  ] }) },
  { id: 'thanks', name: 'After a purchase', hint: 'Thanks, then care advice', build: () => ({ trigger: { type: 'order' }, reentry: 'after_exit', steps: [
    email('Thank you, {{first_name|friend}}', [h('Thank you'), p('Your order is being prepared with care. You will hear from us when it is on its way.')]),
    step('wait', { amount: 14, unit: 'days' }),
    email('Living with your new piece', [h('A few words on care'), p('Hang it away from direct sunlight and radiators, and dust it with a soft, dry brush.'), ['recommendations', { heading: 'You might also like', count: 3 }]]),
  ] }) },
  { id: 'lead', name: 'Lead nurturing', hint: 'Follow up a form and tell a teammate about warm leads', build: () => ({ trigger: { type: 'form' }, reentry: 'once', steps: [
    email('Thank you for getting in touch', [h('Thank you'), p('Hello {{first_name|there}}, your message has arrived. Here is some reading while we prepare an answer.'), b('Read more')]),
    step('wait_until', { event: 'click', amount: 3, unit: 'days' }, { yes: [step('score', { points: 10 }), step('notify', { to: '', message: '{{name}} ({{email}}) opened the follow-up and clicked.' })], no: [step('wait', { amount: 4, unit: 'days' }), email('Is there anything you would like to know?', [h('Any questions?'), p('Simply reply to this email.')])] }),
  ] }) },
  { id: 'onboarding', name: 'Customer onboarding', hint: 'Starts from a tag', build: () => ({ trigger: { type: 'tag', tag: 'Customer' }, reentry: 'once', steps: [email('Getting started', [h('Welcome aboard'), p('Here is what happens next.')]), step('wait', { amount: 2, unit: 'days' }), email('One thing to try today', [h('A small first step'), p('It takes about five minutes.')])] }) },
];
