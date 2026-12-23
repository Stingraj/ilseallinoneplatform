import type { Metadata } from 'next';
import { ENDPOINTS, EVENTS } from '@/lib/marketing/api-docs';
import { SCOPES } from '@/lib/marketing/api';
import { siteUrl } from '@/lib/marketing/db';

const name = process.env.NEXT_PUBLIC_PLATFORM_NAME || 'Linnet';
export const metadata: Metadata = { title: `${name} API`, description: `How to connect your own programs to ${name}.` };

const Code = ({ children }: { children: string }) => <pre tabIndex={0} className="overflow-x-auto rounded-xl bg-slate-900 p-4 text-[13px] leading-relaxed text-slate-100"><code>{children}</code></pre>;
const H2 = ({ id, children }: { id: string; children: string }) => <h2 id={id} className="scroll-mt-8 pt-6 font-studio text-2xl font-bold tracking-tight text-slate-900">{children}</h2>;

export default function DocsPage() {
  const base = `${siteUrl()}/api/v1`;
  const slug = (x: string) => x.toLowerCase().replace(/[^a-z]+/g, '-');
  const parts = [['start', 'Start'], ['answers', 'Answers and limits'], ...ENDPOINTS.map((g) => [slug(g.group), g.group]), ['webhooks', 'Webhooks'], ['apps', 'Apps (OAuth)'], ['libraries', 'Libraries']];
  return (
    <div className="min-h-screen bg-white text-slate-700">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="Contents" className="text-sm lg:sticky lg:top-12 lg:self-start"><p className="mb-3 font-studio text-lg font-bold text-slate-900">{name} API</p><ul className="flex flex-wrap gap-x-4 gap-y-1.5 lg:block lg:space-y-1.5">{parts.map(([id, text]) => <li key={id}><a href={`#${id}`} className="hover:text-slate-900 hover:underline">{text}</a></li>)}</ul></nav>
        <main className="min-w-0 space-y-5 leading-relaxed">
          <h1 className="font-studio text-4xl font-bold tracking-tight text-slate-900">Connect your own programs</h1>
          <p>The API lets a website, a shop or a script add contacts, record orders, prepare campaigns and send single emails.</p>
          <H2 id="start">Start</H2>
          <p>Create a key under Marketing, Developers. Send it with every request. Keep it on your server: anyone who has it can do what it allows.</p>
          <Code>{`curl ${base}/me \\\n  -H "Authorization: Bearer mk_your_key"`}</Code>
          <p>A key only has the permissions you gave it:</p>
          <ul className="list-disc space-y-1 pl-5">{Object.entries(SCOPES).map(([id, text]) => <li key={id}><code className="font-semibold text-slate-900">{id}</code>: {text.charAt(0).toLowerCase() + text.slice(1)}</li>)}</ul>
          <H2 id="answers">Answers and limits</H2>
          <p>Everything is JSON. Lists take <code>limit</code> (up to 200) and <code>offset</code>, and answer with <code>data</code>, <code>total</code>, <code>limit</code> and <code>offset</code>. A key may make 300 requests a minute.</p>
          <p>When something is wrong, the answer has a matching status and an <code>error</code> in plain words: 401 for a wrong key, 403 for a missing permission, 404 when there is no such thing, 422 when values are not right (with <code>details</code>), and 429 when you are too fast.</p>
          {ENDPOINTS.map((g) => (
            <section key={g.group} className="space-y-5"><H2 id={slug(g.group)}>{g.group}</H2>{g.items.map((e) => (
              <article key={e.method + e.path} className="space-y-3 border-t border-slate-200 pt-5"><h3 className="flex flex-wrap items-center gap-3 font-mono text-sm font-semibold text-slate-900"><span className="rounded-md bg-slate-900 px-2 py-0.5 text-xs text-white">{e.method}</span>/{e.path}<span className="font-studio text-xs font-normal text-slate-600">needs “{e.scope}”</span></h3><p>{e.what} {e.notes}</p>{e.body !== undefined && <Code>{JSON.stringify(e.body, null, 2)}</Code>}</article>
            ))}</section>
          ))}
          <H2 id="webhooks">Webhooks</H2>
          <p>A webhook is an address of yours that gets a POST as soon as something happens. Answer with a 2xx status within ten seconds. Anything else is tried again after 1, 5, 30, 120 and 720 minutes.</p>
          <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">{Object.entries(EVENTS).map(([id, text]) => <li key={id}><code className="font-semibold text-slate-900">{id}</code> {text}</li>)}</ul>
          <p>Every delivery is signed, so you can tell that it is real. The header <code>x-marketing-signature</code> holds a time and an HMAC-SHA256 of the time, a dot and the raw body. Refuse anything older than five minutes. The same event can arrive twice, so remember the <code>id</code>.</p>
          <Code>{`import { createHmac, timingSafeEqual } from 'node:crypto';

export function isReal(secret, header, rawBody) {
  const { t, v1 } = Object.fromEntries(header.split(',').map((part) => part.split('=')));
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const expected = createHmac('sha256', secret).update(\`\${t}.\${rawBody}\`).digest('hex');
  return expected.length === v1.length && timingSafeEqual(Buffer.from(expected), Buffer.from(v1));
}`}</Code>
          <H2 id="apps">Apps (OAuth)</H2>
          <p>If you make a product for others, register it as an app under Developers. People then give it access themselves, and never share a key. Send them here:</p>
          <Code>{`${siteUrl()}/oauth/authorize?response_type=code&client_id=app_…\n  &redirect_uri=https://app.example.com/callback&scope=read%20contacts&state=…\n  &code_challenge=…&code_challenge_method=S256`}</Code>
          <p>They come back to your return address with a <code>code</code>, which works once and for ten minutes. Exchange it on your server:</p>
          <Code>{`curl ${siteUrl()}/oauth/token \\\n  -d grant_type=authorization_code -d code=… \\\n  -d redirect_uri=https://app.example.com/callback -d code_verifier=… \\\n  -d client_id=app_… -d client_secret=aps_…`}</Code>
          <p>The <code>access_token</code> in the answer works like an API key until the person takes it back.</p>
          <H2 id="libraries">Libraries</H2>
          <p>The project contains small libraries for JavaScript and Python in <code>sdk/</code>, and a WordPress plugin in <code>integrations/wordpress/</code>. For n8n and Zapier, use a webhook to start a workflow, and their HTTP request step to call the API.</p>
        </main>
      </div>
    </div>
  );
}
