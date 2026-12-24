// A whole server in memory for the tests: storage, and a mailbox that keeps the codes.
// With REAL_REDIS set to an address that speaks Upstash's REST API, the same tests run against a real Redis.
import account from '../api/account.js';
import app from '../api/app.js';
import home from '../api/home.js';
import team from '../api/team.js';
import workspace from '../api/workspace.js';
import { memoryRedis } from '../scripts/local-redis.mjs';
import { consentVersion } from '../src/data.js';

const routes = { account, app, home, team, workspace };
const real = process.env.REAL_REDIS;

export async function startServer(t, extra = {}) {
  const settings = {
    UPSTASH_REDIS_REST_URL: 'https://redis.example.test', UPSTASH_REDIS_REST_TOKEN: 'test-storage',
    BREVO_API_KEY: 'test-mail', MAIL_FROM: 'app@example.test', ADMIN_EMAILS: 'Owner@example.test', REVIEW_EMAIL: '', REVIEW_CODE: '', ...extra
  };
  const before = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]));
  Object.assign(process.env, settings);
  t.after(() => {
    for (const [key, value] of Object.entries(before)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  });
  const clock = { shift: 0 };
  const memory = memoryRedis(() => Date.now() + clock.shift);
  const outside = globalThis.fetch;
  if (real) await outside(real, { method: 'POST', body: '["FLUSHDB"]' });
  const mail = [], calls = [];
  const server = { mail, calls, memory, clock, mailWorks: true };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body);
    if (url === 'https://api.brevo.com/v3/smtp/email') {
      if (!server.mailWorks) return new Response('{}', { status: 400 });
      mail.push({ to: body.to[0].email, code: /\d{6}/.exec(body.subject)[0], text: body.textContent });
      return Response.json({ messageId: '1' }, { status: 201 });
    }
    const { origin, pathname } = new URL(url);
    if (origin !== settings.UPSTASH_REDIS_REST_URL || options.headers.Authorization !== 'Bearer test-storage') throw new Error('Unexpected call to ' + origin);
    calls.push(body);
    return real ? outside(real + pathname, { method: 'POST', body: options.body }) : Response.json(memory.answer(pathname, body));
  });

  /** Resolves to { status, body, headers }. */
  server.ask = async (path, { token, method = 'GET', body, ip = '1.1.1.1', headers = {} } = {}) => {
    const response = await routes[path.split('?')[0]].fetch(new Request('https://example.test/api/' + path, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'x-real-ip': ip, ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }
    }));
    return { status: response.status, headers: response.headers, body: await response.json().catch(() => null) };
  };
  server.post = (path, body, options) => server.ask(path, { method: 'POST', body, ...options });
  /** Goes through the whole sign-in. Resolves to { token, account }. */
  server.signIn = async (email, details = {}) => {
    // Waiting between two codes is tested by itself.
    const wait = [...memory.data.keys()].filter(key => key.startsWith('khurs:rate:wait:'));
    if (real) await outside(real, { method: 'POST', body: JSON.stringify(['FLUSHRATES']) }); else wait.forEach(key => memory.data.delete(key));
    await server.post('account', { action: 'code', email });
    const { body } = await server.post('account', { action: 'verify', email, code: mail.at(-1).code });
    if (!body.ticket) return body;
    return (await server.post('account', { action: 'register', ticket: body.ticket, consent: consentVersion, ...details })).body;
  };
  return server;
}
