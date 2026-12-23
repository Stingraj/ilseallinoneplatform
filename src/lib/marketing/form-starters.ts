import type { FormContent, FormField, MkForm } from './types.ts';

const email: FormField = { key: 'email', label: 'Email', type: 'email', required: true };
const first: FormField = { key: 'first_name', label: 'First name', type: 'text' };
const look: FormContent = { accent: '#1f2328', accentText: '#ffffff', surface: '#ffffff', color: '#1f2328', radius: 8 };
const consent = 'I would like to receive emails. I can unsubscribe at any time.';

export interface FormStarter { key: string; name: string; hint: string; kind: MkForm['kind']; fields: FormField[]; content: FormContent; settings?: MkForm['settings'] }
export const FORM_STARTERS: FormStarter[] = [
  { key: 'signup', name: 'Newsletter sign-up', hint: 'For your website or a link', kind: 'embedded', fields: [first, email], content: { ...look, heading: 'News from the studio', text: 'New work and exhibitions, a few times a year.', button: 'Sign up', success: 'Thank you. You are on the list.', consent } },
  { key: 'popup', name: 'Pop-up', hint: 'Appears after a moment or on leaving', kind: 'popup', fields: [email], content: { ...look, heading: 'Before you go', text: 'Hear about new work first.', button: 'Keep me posted', success: 'Thank you.', consent }, settings: { popup: { after: 8, scroll: 0, exit: true, every_days: 30 } } },
  { key: 'enquiry', name: 'Enquiry', hint: 'Lead capture, with questions that depend on answers', kind: 'embedded', fields: [{ ...first, required: true }, email, { key: 'topic', label: 'What is it about?', type: 'select', required: true, options: ['Buying a work', 'A commission', 'An exhibition', 'Something else'] }, { key: 'budget', label: 'Do you have a budget in mind?', type: 'text', showIf: { key: 'topic', op: 'eq', value: 'A commission' } }, { key: 'message', label: 'Message', type: 'textarea', required: true }], content: { ...look, heading: 'Write to the studio', button: 'Send', success: 'Thank you. You will hear from us soon.' } },
  { key: 'survey', name: 'Survey', hint: 'Ratings, choices and open questions', kind: 'survey', fields: [{ key: 'recommend', label: 'How likely are you to recommend us to a friend?', type: 'nps', required: true }, { key: 'rating', label: 'How was your visit?', type: 'rating' }, { key: 'liked', label: 'What did you like?', type: 'checkboxes', options: ['The works', 'The space', 'The conversation'] }, { key: 'comment', label: 'Anything else?', type: 'textarea' }, { ...email, required: false, label: 'Email, if you would like a reply' }], content: { ...look, heading: 'How did we do?', text: 'Five questions, one minute.', button: 'Send answers', success: 'Thank you for telling us.' } },
];
