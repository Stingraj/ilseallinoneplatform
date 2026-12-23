/** The API, described once: the public documentation, the developer screen and a test that compares this list with the real routes all read it. */
export interface Endpoint { method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; path: string; scope: string; what: string; notes?: string; body?: unknown }
export const ENDPOINTS: { group: string; items: Endpoint[] }[] = [
  { group: 'Account', items: [{ method: 'GET', path: 'me', scope: 'read', what: 'The workspace and permissions this key belongs to. A good first call.' }] },
  { group: 'Contacts', items: [
    { method: 'GET', path: 'contacts', scope: 'read', what: 'Contacts, newest first.', notes: 'Filter with email, status, tag and updated_since.' },
    { method: 'GET', path: 'contacts/:id', scope: 'read', what: 'One contact.' },
    { method: 'POST', path: 'contacts', scope: 'contacts', what: 'Add a contact, or update the one with this address.', notes: 'Set consent to true only when the person agreed to get marketing. With double_opt_in they get an email to confirm first.', body: { email: 'anna@example.com', first_name: 'Anna', tags: ['open studio'], fields: { favourite_medium: 'Oil' }, consent: true } },
    { method: 'PATCH', path: 'contacts/:id', scope: 'contacts', what: 'Change a contact, add or remove tags, or unsubscribe them.', body: { city: 'Oslo', tags_add: ['collector'], tags_remove: ['lead'] } },
    { method: 'DELETE', path: 'contacts/:id', scope: 'contacts', what: 'Erase a contact and everything known about them. This cannot be undone.' },
    { method: 'GET', path: 'lists', scope: 'read', what: 'Your lists.' }, { method: 'GET', path: 'segments', scope: 'read', what: 'Your segments.' },
  ] },
  { group: 'Campaigns', items: [
    { method: 'GET', path: 'campaigns', scope: 'read', what: 'Campaigns, newest first.' }, { method: 'GET', path: 'campaigns/:id', scope: 'read', what: 'One campaign with its results.' },
    { method: 'POST', path: 'campaigns', scope: 'campaigns', what: 'Create a draft, from a template or your own HTML.', notes: 'Say who it goes to in audience, or choose that in the studio. A draft is never sent by itself.', body: { name: 'May open studio', subject: 'Come and see the new paintings', html: '<p>Hello {{first_name|there}}</p>', audience: { all: true } } },
    { method: 'POST', path: 'campaigns/:id/send', scope: 'campaigns', what: 'Send a draft now, or at schedule_at.', notes: 'Answers with 422 and the reasons when something is missing.', body: { schedule_at: '2027-05-12T16:00:00Z' } },
  ] },
  { group: 'Shop and events', items: [
    { method: 'GET', path: 'products', scope: 'read', what: 'Products.' }, { method: 'POST', path: 'products', scope: 'events', what: 'Add or update a product, or a list of up to 500.', body: { id: 'sku-1', title: 'Surface', price: 2400, currency: 'USD', url: 'https://example.com/surface', image_url: 'https://example.com/surface.jpg', in_stock: true } },
    { method: 'GET', path: 'orders', scope: 'read', what: 'Orders.' }, { method: 'POST', path: 'orders', scope: 'events', what: 'Record an order. It is credited to the message the customer last clicked.', notes: 'Sending the same id again updates the order.', body: { id: '1001', email: 'anna@example.com', total: 2400, currency: 'USD', items: [{ product_id: 'sku-1', title: 'Surface', quantity: 1, price: 2400 }] } },
    { method: 'POST', path: 'carts', scope: 'events', what: 'Record what is in a basket. If no order follows, the “Abandoned cart” journey can start.', body: { id: 'c-77', email: 'anna@example.com', total: 2400, currency: 'USD', url: 'https://example.com/cart/c-77', items: [{ product_id: 'sku-1', title: 'Surface', quantity: 1, price: 2400 }] } },
    { method: 'POST', path: 'events', scope: 'events', what: 'Record that a contact did something. Journeys and segments can react to it.', body: { email: 'anna@example.com', name: 'visited_studio', data: { room: '2' } } },
  ] },
  { group: 'Single emails', items: [
    { method: 'POST', path: 'emails', scope: 'send', what: 'Send one transactional email, such as a receipt.', notes: 'For messages a person expects because of something they did, not for marketing.', body: { to: 'anna@example.com', subject: 'Your receipt', html: '<p>Thank you, {{name}}.</p>', data: { name: 'Anna' } } },
    { method: 'GET', path: 'emails/:id', scope: 'read', what: 'What happened to a single email.' },
  ] },
  { group: 'Reports', items: [{ method: 'GET', path: 'reports/overview', scope: 'read', what: 'Totals and a line per day.', notes: 'Choose the period with from and to.' }] },
];
/** What a webhook can report, in the words shown when choosing. */
export const EVENTS: Record<string, string> = {
  subscribed: 'Someone subscribed', unsubscribe: 'Someone unsubscribed', open: 'A message was opened', click: 'A link was clicked', bounce: 'A message bounced', complaint: 'Someone reported spam', form: 'A form was sent in',
  tag_added: 'A tag was added', list_joined: 'Someone joined a list', order: 'An order came in', cart_abandoned: 'A basket was left behind', page_view: 'A page of your website was viewed', custom: 'An event of your own',
};
