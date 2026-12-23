import type { Contact, Rule, RuleGroup } from './types.ts';

export const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Only addresses a browser or mail client can safely open. Merge tags are allowed because they are filled in later. */
export function safeUrl(value: unknown): string {
  const url = String(value ?? '').trim();
  if (!url) return '';
  if (/^\{\{[a-z_.]+\}\}$/i.test(url)) return url;
  if (/^(https?:\/\/|mailto:|tel:|#|\/(?!\/))/i.test(url)) return url;
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return '';
  return /^[\w-]+(\.[\w-]+)+/.test(url) ? `https://${url}` : '';
}

export type MergeValues = Record<string, string>;

export function contactValues(contact: Partial<Contact> | null): MergeValues {
  if (!contact) return {};
  const values: MergeValues = {
    first_name: contact.first_name ?? '',
    last_name: contact.last_name ?? '',
    name: [contact.first_name, contact.last_name].filter(Boolean).join(' '),
    email: contact.email ?? '',
    phone: contact.phone ?? '',
    city: contact.city ?? '',
    country: contact.country ?? '',
    birthday: contact.birthday ?? '',
  };
  for (const [key, value] of Object.entries(contact.fields ?? {})) values[`field.${key}`] = String(value ?? '');
  return values;
}

/**
 * Fills {{first_name|friend}} style tags. The text after "|" is used when the value is empty. Unknown tags become empty
 * rather than being shown to the reader. In HTML every value is escaped, because contacts type their own names.
 */
export function mergeTags(text: string, values: MergeValues, mode: 'html' | 'text' = 'html'): string {
  return text.replace(/\{\{\s*([a-z0-9_.]+)\s*(?:\|([^}]*))?\}\}/gi, (_, key: string, fallback?: string) => {
    const value = values[key.toLowerCase()] || (fallback ?? '').trim();
    return mode === 'html' ? escapeHtml(value) : value;
  });
}

/** Tags used in a text, so the editor can warn about ones that do not exist. */
export function findTags(text: string): string[] {
  return [...new Set([...text.matchAll(/\{\{\s*([a-z0-9_.]+)/gi)].map((m) => m[1].toLowerCase()))];
}

const plain = (contact: Partial<Contact>, field: string): string | number | null => {
  if (field.startsWith('field:')) return contact.fields?.[field.slice(6)] ?? null;
  const value = (contact as Record<string, unknown>)[field];
  return value === null || value === undefined ? null : (value as string | number);
};

/**
 * The same audience rules the database uses, for content inside a message ("only show this block to…"). Rules that need
 * the database (activity, list, segment, purchases) are not offered for blocks, and count as "no match".
 */
export function matchesRules(contact: Partial<Contact>, group: RuleGroup | null | undefined, now = new Date()): boolean {
  if (!group || !group.rules?.length) return true;
  const results = group.rules.map((rule) => ('rules' in rule ? matchesRules(contact, rule, now) : matchesRule(contact, rule, now)));
  return group.match === 'any' ? results.some(Boolean) : results.every(Boolean);
}

function matchesRule(contact: Partial<Contact>, rule: Rule, now: Date): boolean {
  const wanted = String(rule.value ?? '').toLowerCase();
  if (rule.field === 'tag') {
    const has = (contact.tags ?? []).includes(String(rule.value ?? ''));
    return rule.op === 'has_not' || rule.op === 'neq' ? !has : has;
  }
  if (['activity', 'list', 'segment', 'purchased'].includes(rule.field)) return false;
  const actual = plain(contact, rule.field);
  const text = String(actual ?? '').toLowerCase();
  const days = Number(rule.value ?? 0) * 86400000;
  const time = actual === null ? NaN : new Date(String(actual)).getTime();
  switch (rule.op) {
    case 'eq': return text === wanted;
    case 'neq': return text !== wanted;
    case 'contains': return text.includes(wanted);
    case 'not_contains': return !text.includes(wanted);
    case 'starts_with': return text.startsWith(wanted);
    case 'ends_with': return text.endsWith(wanted);
    case 'is_set': return text !== '';
    case 'is_not_set': return text === '';
    case 'gt': return text !== '' && Number(actual) > Number(rule.value);
    case 'gte': return text !== '' && Number(actual) >= Number(rule.value);
    case 'lt': return text !== '' && Number(actual) < Number(rule.value);
    case 'lte': return text !== '' && Number(actual) <= Number(rule.value);
    case 'before': return time < new Date(String(rule.value)).getTime();
    case 'after': return time > new Date(String(rule.value)).getTime();
    case 'in_last_days': return time >= now.getTime() - days && time <= now.getTime();
    case 'not_in_last_days': return Number.isNaN(time) || time < now.getTime() - days;
    default: return false;
  }
}
