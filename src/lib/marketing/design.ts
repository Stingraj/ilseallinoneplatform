import type { Block, BlockType, Design, Theme } from './types.ts';

export const DEFAULT_THEME: Theme = { background: '#F4F4F1', surface: '#FFFFFF', text: '#1F2328', accent: '#1F2328', accentText: '#FFFFFF', font: 'Georgia, "Times New Roman", serif', radius: 6, width: 600 };

export const FONTS = [
  { name: 'Georgia', value: 'Georgia, "Times New Roman", serif' },
  { name: 'Helvetica', value: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
  { name: 'Verdana', value: 'Verdana, Geneva, sans-serif' },
  { name: 'Trebuchet', value: '"Trebuchet MS", Tahoma, sans-serif' },
  { name: 'Palatino', value: '"Palatino Linotype", Palatino, "Book Antiqua", serif' },
  { name: 'Courier', value: '"Courier New", Courier, monospace' },
];

export const newId = () => Math.random().toString(36).slice(2, 10);

const DEFAULT_PROPS: Record<BlockType, Record<string, unknown>> = {
  heading: { text: 'A clear headline', level: 1, align: 'left' },
  text: { html: '<p>Write something your readers will want to know.</p>', align: 'left' },
  image: { src: '', alt: '', href: '', width: 100, align: 'center' },
  button: { text: 'Take a look', href: '', align: 'left' },
  divider: { color: '#DDDDD8' },
  spacer: { height: 24 },
  columns: { layout: '1-1' },
  product: { title: '', description: '', price: '', image: '', href: '', button: 'View' },
  recommendations: { heading: 'You might also like', count: 3 },
  social: { links: [{ network: 'Instagram', href: '' }], align: 'center' },
  video: { thumbnail: '', href: '', alt: 'Watch the video' },
  html: { html: '' },
  quote: { text: 'A line worth remembering.', by: '' },
  feed: { count: 3, showImage: true },
  form: { form_id: '' },
  logo: { src: '', alt: '', width: 140, align: 'center', text: '' },
};

export const BLOCKS: { type: BlockType; name: string; hint: string; for: ('email' | 'page')[] }[] = [
  { type: 'heading', name: 'Heading', hint: 'A title', for: ['email', 'page'] },
  { type: 'text', name: 'Text', hint: 'Paragraphs, lists and links', for: ['email', 'page'] },
  { type: 'image', name: 'Image', hint: 'A picture, with an optional link', for: ['email', 'page'] },
  { type: 'button', name: 'Button', hint: 'One clear action', for: ['email', 'page'] },
  { type: 'product', name: 'Artwork or product', hint: 'From your catalogue', for: ['email', 'page'] },
  { type: 'recommendations', name: 'Suggestions', hint: 'Products that differ for every reader', for: ['email'] },
  { type: 'columns', name: 'Columns', hint: 'Side by side, stacked on phones', for: ['email', 'page'] },
  { type: 'quote', name: 'Quote', hint: 'A highlighted line', for: ['email', 'page'] },
  { type: 'form', name: 'Sign-up form', hint: 'One of your forms', for: ['page'] },
  { type: 'video', name: 'Video', hint: 'A still that links to the film', for: ['email', 'page'] },
  { type: 'social', name: 'Social links', hint: 'Where to follow you', for: ['email', 'page'] },
  { type: 'logo', name: 'Logo', hint: 'Your mark or name', for: ['email', 'page'] },
  { type: 'feed', name: 'Latest posts', hint: 'Filled from an RSS feed', for: ['email'] },
  { type: 'divider', name: 'Line', hint: 'A thin rule', for: ['email', 'page'] },
  { type: 'spacer', name: 'Space', hint: 'Room to breathe', for: ['email', 'page'] },
  { type: 'html', name: 'Your own HTML', hint: 'Paste markup', for: ['email', 'page'] },
];

export function createBlock(type: BlockType, props: Record<string, unknown> = {}): Block {
  const block: Block = { id: newId(), type, props: { ...structuredClone(DEFAULT_PROPS[type]), ...props } };
  if (type === 'columns') block.columns = [[createBlock('text')], [createBlock('text')]];
  return block;
}

export const COLUMN_LAYOUTS: Record<string, number[]> = { '1-1': [50, 50], '1-2': [34, 66], '2-1': [66, 34], '1-1-1': [33.33, 33.33, 33.34] };

export function copyBlock(block: Block): Block {
  return { ...structuredClone(block), id: newId(), columns: block.columns?.map((column) => column.map(copyBlock)) };
}

export function emptyDesign(theme: Partial<Theme> = {}): Design {
  return { theme: { ...DEFAULT_THEME, ...clean(theme) }, blocks: [] };
}
const clean = (theme: Partial<Theme>) => Object.fromEntries(Object.entries(theme).filter(([key, value]) => key in DEFAULT_THEME && value !== '' && value !== undefined && value !== null));

export function walk(blocks: Block[], visit: (block: Block) => void) {
  for (const block of blocks) { visit(block); block.columns?.forEach((column) => walk(column, visit)); }
}

/** Starting points written for this product. "email" designs also seed the template marketplace. */
const b = createBlock;
const p = (...lines: string[]) => lines.map((line) => `<p>${line}</p>`).join('');
export interface StarterTemplate { key: string; name: string; category: string; description: string; kind: 'email' | 'page'; build: () => Design }

const warm = { background: '#F3EEE6', surface: '#FFFDF9', text: '#2B2622', accent: '#A6452E', accentText: '#FFFFFF' };
const cool = { background: '#E9EEF2', surface: '#FFFFFF', text: '#17262F', accent: '#1F5673', accentText: '#FFFFFF', font: '"Helvetica Neue", Helvetica, Arial, sans-serif' };
const bold = { background: '#FFF27A', surface: '#FFFFFF', text: '#151515', accent: '#E8345C', accentText: '#FFFFFF', font: '"Trebuchet MS", Tahoma, sans-serif' };
const quiet = { background: '#FFFFFF', surface: '#FFFFFF' };
const make = (theme: Partial<Theme>, blocks: Block[]): Design => ({ theme: { ...DEFAULT_THEME, ...theme }, blocks });

export const STARTERS: StarterTemplate[] = [
  { key: 'letter', name: 'Studio letter', category: 'Newsletter', description: 'A plain, personal letter', kind: 'email', build: () => make(quiet, [b('logo', { text: '{{company}}', align: 'left' }), b('heading', { text: 'Dear {{first_name|friend}}' }), b('text', { html: p('Start with the one thing you most want to tell people.', 'Then give a little detail: what you have been working on, what surprised you, what comes next.') }), b('image'), b('text', { html: p('Close the way you would end a letter to someone you know.') }), b('button', { text: 'Read more' })]) },
  { key: 'exhibition', name: 'Exhibition invitation', category: 'Events', description: 'Dates, place and an RSVP button', kind: 'email', build: () => make(warm, [b('logo', { text: '{{company}}' }), b('image', { alt: 'Exhibition image' }), b('heading', { text: 'You are invited', align: 'center' }), b('text', { align: 'center', html: p('<strong>Exhibition title</strong>', 'Opening night: day, date, time', 'Gallery name, street, city') }), b('button', { text: 'Let us know you are coming', align: 'center' }), b('divider'), b('text', { align: 'center', html: p('The exhibition runs until date. Entry is free.') })]) },
  { key: 'new-work', name: 'New work', category: 'Announcements', description: 'Introduce one piece, then a few more', kind: 'email', build: () => make(quiet, [b('logo', { text: '{{company}}' }), b('product', { button: 'See the work' }), b('text', { html: p('Say what drew you to make this piece.') }), b('recommendations', { heading: 'More from the studio', count: 3 })]) },
  { key: 'collection', name: 'Collection launch', category: 'Commerce', description: 'Two columns of works', kind: 'email', build: () => { const grid = () => { const block = b('columns', { layout: '1-1' }); block.columns = [[b('product')], [b('product')]]; return block; }; return make(warm, [b('heading', { text: 'The new collection', align: 'center' }), b('text', { align: 'center', html: p('A sentence about what holds these works together.') }), grid(), grid(), b('button', { text: 'See everything', align: 'center' })]); } },
  { key: 'welcome', name: 'Welcome', category: 'Automated', description: 'The first email a new subscriber gets', kind: 'email', build: () => make(cool, [b('logo', { text: '{{company}}' }), b('heading', { text: 'Welcome, {{first_name|and thank you}}' }), b('text', { html: p('Thank you for signing up. Here is what you can expect from us, and how often.') }), b('button', { text: 'Have a look around' }), b('social')]) },
  { key: 'birthday', name: 'Birthday', category: 'Automated', description: 'A small celebration', kind: 'email', build: () => make(bold, [b('spacer', { height: 12 }), b('heading', { text: 'Happy birthday, {{first_name|you}}!', align: 'center' }), b('text', { align: 'center', html: p('We hope today is a good one. Here is a little something from us.') }), b('button', { text: 'Open your gift', align: 'center' }), b('spacer', { height: 12 })]) },
  { key: 'cart', name: 'Left in the basket', category: 'Commerce', description: 'A reminder with a link back', kind: 'email', build: () => make(cool, [b('heading', { text: 'Still thinking about it?' }), b('text', { html: p('You left something in your basket. We have kept it for you.', '{{cart_items}}') }), b('button', { text: 'Go back to your basket', href: '{{cart_url}}' }), b('recommendations', { heading: 'Or something else', count: 3 })]) },
  { key: 'winback', name: 'We miss you', category: 'Automated', description: 'Ask quiet readers whether to stay', kind: 'email', build: () => make(warm, [b('heading', { text: 'Shall we stay in touch?' }), b('text', { html: p('It has been a while since you opened one of our emails. If you still want them, there is nothing to do but press the button. If not, you can leave below, no hard feelings.') }), b('button', { text: 'Keep me on the list' })]) },
  { key: 'order', name: 'Thank you for your order', category: 'Commerce', description: 'After a purchase', kind: 'email', build: () => make(quiet, [b('heading', { text: 'Thank you, {{first_name|friend}}' }), b('text', { html: p('Your order is on its way to being packed. Here is what happens next.') }), b('recommendations', { heading: 'Goes well with', count: 2 })]) },
  { key: 'digest', name: 'Blog digest', category: 'Newsletter', description: 'Fills itself from an RSS feed', kind: 'email', build: () => make(cool, [b('logo', { text: '{{company}}' }), b('heading', { text: 'New this week' }), b('feed', { count: 5 }), b('social')]) },
  { key: 'blank', name: 'Blank', category: 'Basic', description: 'Start from nothing', kind: 'email', build: () => make({}, [b('heading'), b('text')]) },
  { key: 'page-signup', name: 'Newsletter page', category: 'Sign-up', description: 'One picture, one promise, one form', kind: 'page', build: () => make({ ...warm, width: 720 }, [b('image'), b('heading', { text: 'Letters from the studio', align: 'center' }), b('text', { align: 'center', html: p('New work first, exhibition invitations and the occasional thought. Once a month at most.') }), b('form')]) },
  { key: 'page-event', name: 'Event page', category: 'Events', description: 'Date, place and registration', kind: 'page', build: () => make({ ...cool, width: 820 }, [b('heading', { text: 'Opening night', align: 'center' }), b('text', { align: 'center', html: p('Day, date and time', 'Venue, city') }), b('image'), (() => { const block = b('columns', { layout: '2-1' }); block.columns = [[b('text', { html: p('What people will see and why it is worth coming.') })], [b('quote', { text: 'A line from a review.' })]]; return block; })(), b('form')]) },
  { key: 'page-thanks', name: 'Thank-you page', category: 'Sign-up', description: 'Shown after a form is sent', kind: 'page', build: () => make({ ...quiet, width: 640 }, [b('spacer', { height: 60 }), b('heading', { text: 'Thank you', align: 'center' }), b('text', { align: 'center', html: p('Check your inbox: a confirmation is on its way.') }), b('button', { text: 'Back to the website', align: 'center', href: '/' })]) },
];
