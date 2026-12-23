// MARKETING_URL=https://your-site.example MARKETING_KEY=… node example.mjs
import { Marketing, MarketingError } from './index.mjs';

const client = new Marketing({ url: process.env.MARKETING_URL, key: process.env.MARKETING_KEY });

try {
  const { workspace } = await client.me();
  console.log(`Connected to ${workspace.name}`);

  const contact = await client.contacts.save({ email: 'anna@example.com', first_name: 'Anna', tags: ['open studio'] });
  await client.events.record({ email: 'anna@example.com', name: 'visited_studio', data: { room: '2' } });
  console.log(`Saved ${contact.email}`);

  let collectors = 0;
  for await (const person of client.contacts.all({ tag: 'open studio' })) collectors += person.email ? 1 : 0;
  console.log(`${collectors} people came to the open studio`);
} catch (error) {
  if (!(error instanceof MarketingError)) throw error;
  console.error(error.status, error.message, error.details);
  process.exitCode = 1;
}
