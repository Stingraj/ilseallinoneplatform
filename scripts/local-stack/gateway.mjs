// Local test stack only. One origin that looks like a Supabase project: /auth/v1 → GoTrue, /rest/v1 → PostgREST,
// /storage/v1 → a folder on disk. Also catches email (SMTP on 2525) and plays the outside world (POST /sink/…), so a
// test run never contacts a real person or service. GET /__mail and /__sink return what arrived.
import { createHmac } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.GATEWAY_PORT ?? 54321);
const FILES = process.env.STORAGE_DIR ?? '/tmp/local-stack-storage';
const mail = [];
const sink = [];
const answers = new Map(); // path prefix → { status, body } set through PUT /__answer/<path>

const read = (req) => new Promise((resolve) => { const parts = []; req.on('data', (d) => parts.push(d)).on('end', () => resolve(Buffer.concat(parts))); });
const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local');
  const cors = { 'access-control-allow-origin': req.headers.origin ?? '*', 'access-control-allow-headers': '*, authorization, apikey, content-type, x-client-info, prefer, accept-profile, content-profile, x-supabase-api-version, x-upsert, range', 'access-control-allow-methods': '*, PATCH, DELETE, PUT', 'access-control-expose-headers': '*, content-range' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  if (url.pathname === '/__mail') { if (req.method === 'DELETE') mail.length = 0; return json(res, 200, mail); }
  if (url.pathname === '/__sink') { if (req.method === 'DELETE') sink.length = 0; return json(res, 200, sink); }
  if (url.pathname.startsWith('/__answer/')) { answers.set(url.pathname.slice(9), JSON.parse((await read(req)).toString())); return json(res, 200, {}); }
  if (url.pathname.startsWith('/sink/')) {
    const body = (await read(req)).toString();
    sink.push({ method: req.method, path: url.pathname + url.search, headers: req.headers, body });
    const found = [...answers.keys()].filter((key) => url.pathname.startsWith(key)).sort((a, b) => b.length - a.length)[0];
    const answer = found ? answers.get(found) : { status: 200, body: { id: `local-${sink.length}`, ok: true } };
    res.writeHead(answer.status ?? 200, { 'content-type': answer.type ?? 'application/json' });
    return res.end(typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body));
  }
  if (url.pathname.startsWith('/storage/v1/object/')) {
    const list = /^\/storage\/v1\/object\/list\/([\w-]+)$/.exec(url.pathname);
    if (list && req.method === 'POST') {
      const folder = path.join(FILES, list[1], path.normalize(`/${JSON.parse((await read(req)).toString()).prefix ?? ''}`));
      return json(res, 200, fs.existsSync(folder) ? fs.readdirSync(folder).filter((name) => !name.endsWith('.type')).map((name) => ({ name, id: name, metadata: { size: fs.statSync(path.join(folder, name)).size } })) : []);
    }
    const key = decodeURIComponent(url.pathname.replace('/storage/v1/object/', '').replace(/^(public|sign|authenticated)\//, ''));
    if (url.pathname.startsWith('/storage/v1/object/sign/')) {
      const seal = (until) => createHmac('sha256', 'local').update(`${key} ${until}`).digest('hex');
      if (req.method === 'POST') {
        if (!fs.existsSync(path.join(FILES, path.normalize(`/${key}`)))) return json(res, 400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
        const until = Date.now() + JSON.parse((await read(req)).toString()).expiresIn * 1000;
        return json(res, 200, { signedURL: `/object/sign/${encodeURI(key)}?token=${until}.${seal(until)}` });
      }
      const [until, token] = (url.searchParams.get('token') ?? '').split('.');
      if (token !== seal(until) || Number(until) < Date.now()) return json(res, 400, { message: 'InvalidJWT' });
    }
    const file = path.join(FILES, path.normalize(`/${key}`));
    if (/^\/storage\/v1\/object\/public\/(painting-diary|documents)\//.test(url.pathname)) return json(res, 400, { message: 'Bucket not found' }); // a private bucket
    if (req.method === 'GET' || req.method === 'HEAD') { if (!fs.existsSync(file)) return json(res, 404, {}); res.writeHead(200, { ...cors, 'content-type': fs.existsSync(`${file}.type`) ? fs.readFileSync(`${file}.type`) : 'application/octet-stream', ...(url.searchParams.has('download') ? { 'content-disposition': `attachment; filename="${encodeURIComponent(url.searchParams.get('download'))}"` } : {}) }); return fs.createReadStream(file).pipe(res); }
    if (req.method === 'DELETE') { for (const name of JSON.parse((await read(req)).toString() || '{}').prefixes ?? []) fs.rmSync(path.join(file, path.normalize(`/${name}`)), { force: true }); res.writeHead(200, cors); return res.end('[]'); }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let [body, type] = [await read(req), req.headers['content-type'] ?? ''];
    if (type.startsWith('multipart/')) { // how a browser sends a file
      const sent = [...(await new Response(body, { headers: { 'content-type': type } }).formData()).values()].find((value) => typeof value !== 'string');
      [body, type] = [Buffer.from(await sent.arrayBuffer()), sent.type];
    }
    fs.writeFileSync(file, body); fs.writeFileSync(`${file}.type`, type);
    res.writeHead(200, { ...cors, 'content-type': 'application/json' }); return res.end(JSON.stringify({ Key: key, Id: key }));
  }
  const target = url.pathname.startsWith('/auth/v1') ? [9999, '/auth/v1'] : url.pathname.startsWith('/rest/v1') ? [3999, '/rest/v1'] : null;
  if (!target) return json(res, 404, { message: 'unknown local path' });
  const headers = { ...req.headers, host: 'localhost' };
  if (!headers.authorization && headers.apikey) headers.authorization = `Bearer ${headers.apikey}`;
  const upstream = http.request({ host: '127.0.0.1', port: target[0], path: req.url.slice(target[1].length) || '/', method: req.method, headers }, (up) => {
    const out = { ...up.headers, ...cors }; res.writeHead(up.statusCode, out); up.pipe(res);
  });
  upstream.on('error', (error) => json(res, 502, { message: error.message }));
  req.pipe(upstream);
}).listen(PORT, '127.0.0.1', () => console.log(`gateway on ${PORT}`));

// Just enough SMTP to receive what nodemailer sends. Addresses starting with "reject" are refused, like a dead mailbox.
net.createServer((socket) => {
  let buffer = ''; let data = null; let envelope = { to: [] };
  const say = (line) => socket.write(`${line}\r\n`);
  say('220 local');
  socket.on('error', () => {});
  socket.on('data', (chunk) => {
    buffer += chunk.toString('latin1');
    for (;;) {
      if (data !== null) {
        const end = buffer.indexOf('\r\n.\r\n');
        if (end < 0) return;
        const raw = Buffer.from(buffer.slice(0, end), 'latin1').toString('utf8').replace(/\r\n\.\./g, '\r\n.');
        buffer = buffer.slice(end + 5); data = null;
        mail.push({ ...envelope, raw, at: new Date().toISOString() }); envelope = { to: [] };
        say(`250 stored as local-${mail.length}`); continue;
      }
      const end = buffer.indexOf('\r\n');
      if (end < 0) return;
      const line = buffer.slice(0, end); buffer = buffer.slice(end + 2);
      if (/^EHLO/i.test(line)) { say('250-local'); say('250-AUTH PLAIN LOGIN'); say('250 8BITMIME'); }
      else if (/^AUTH/i.test(line)) say('235 ok');
      else if (/^MAIL FROM/i.test(line)) { envelope.from = line.match(/<(.*?)>/)?.[1]; say('250 ok'); }
      else if (/^RCPT TO/i.test(line)) { const to = line.match(/<(.*?)>/)?.[1] ?? ''; if (to.startsWith('reject')) say('550 5.1.1 mailbox does not exist'); else { envelope.to.push(to); say('250 ok'); } }
      else if (/^DATA/i.test(line)) { data = ''; say('354 go'); }
      else if (/^QUIT/i.test(line)) { say('221 bye'); socket.end(); }
      else say('250 ok');
    }
  });
}).listen(2525, '127.0.0.1');
