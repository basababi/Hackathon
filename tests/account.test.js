import test from 'node:test';
import assert from 'node:assert/strict';
import { consentVersion } from '../src/data.js';
import { startServer } from './server.js';

const code = (server, email, options) => server.post('account', { action: 'code', email }, options);
const verify = (server, email, value) => server.post('account', { action: 'verify', email, code: value });
const stored = server => JSON.stringify([...server.memory.data].map(([key, { value }]) => [key, value instanceof Map || value instanceof Set ? [...value] : value]));

test('a new address registers only after agreeing, and nothing is stored about it before that', async t => {
  const server = await startServer(t);
  assert.equal((await code(server, ' Bat@Example.test ')).status, 200);
  assert.equal(server.mail[0].to, 'bat@example.test');
  const { body } = await verify(server, 'bat@example.test', server.mail[0].code);
  assert.ok(body.ticket);
  assert.equal(body.token, undefined);
  if (!process.env.REAL_REDIS) assert.ok(![...server.memory.data.keys()].some(key => /account:|people/.test(key)));

  assert.equal((await server.post('account', { action: 'register', ticket: body.ticket })).status, 422, 'without consent');
  const done = await server.post('account', { action: 'register', ticket: body.ticket, name: 'Бат', district: 'Баянзүрх', khoroo: 5, consent: consentVersion });
  assert.equal(done.status, 200);
  assert.deepEqual({ ...done.body.account, id: '' }, { id: '', email: 'bat@example.test', name: 'Бат', district: 'Баянзүрх', khoroo: 5, consent: true, admin: false });
  assert.equal((await server.post('account', { action: 'register', ticket: body.ticket, consent: consentVersion })).status, 401, 'a ticket works once');

  const again = await server.signIn('bat@example.test');
  assert.equal(again.account.id, done.body.account.id, 'the same address opens the same account');
  assert.notEqual(again.token, done.body.token);
});

test('a code works once, for ten minutes, and survives only five guesses', async t => {
  const server = await startServer(t);
  await code(server, 'a@example.test');
  const right = server.mail[0].code, wrong = right === '000000' ? '111111' : '000000';
  assert.equal((await verify(server, 'b@example.test', right)).status, 401, 'another address');
  for (let i = 0; i < 4; i++) assert.equal((await verify(server, 'a@example.test', wrong)).status, 401);
  assert.equal((await verify(server, 'a@example.test', right)).status, 200, 'fifth try');
  assert.equal((await verify(server, 'a@example.test', right)).status, 429, 'used and out of tries');

  await code(server, 'c@example.test');
  for (let i = 0; i < 5; i++) await verify(server, 'c@example.test', wrong);
  assert.equal((await verify(server, 'c@example.test', server.mail[1].code)).status, 429, 'the right code comes too late');
  if (process.env.REAL_REDIS) return;
  await code(server, 'd@example.test');
  server.clock.shift = 601000;
  assert.equal((await verify(server, 'd@example.test', server.mail[2].code)).body.code, 'EXPIRED');
});

test('codes cannot be used to flood a mailbox, and a failed letter can be asked for again at once', async t => {
  const server = await startServer(t);
  assert.equal((await code(server, 'a@example.test')).status, 200);
  assert.equal((await code(server, 'a@example.test')).status, 429, 'too soon');
  server.mailWorks = false;
  assert.equal((await code(server, 'b@example.test')).body.code, 'MAIL');
  server.mailWorks = true;
  assert.equal((await code(server, 'b@example.test')).status, 200);
  for (const email of ['', 'a', 'a@b', 'a b@example.test', 'a@example.test,b@example.test', 'a@example.test\nBcc: x@example.test', 5, null]) {
    assert.equal((await code(server, email)).status, 422, String(email));
  }
  assert.equal(server.mail.length, 2);
  if (process.env.REAL_REDIS) return;
  let sent = 0;
  for (let i = 0; i < 12; i++) { server.clock.shift += 31000; if ((await code(server, 'c@example.test')).status === 200) sent++; }
  assert.equal(sent, 6, 'six an hour');
  let answered = 0;
  for (let i = 0; i < 130; i++) if ((await code(server, `n${i}@example.test`, { ip: '9.9.9.9' })).status === 200) answered++;
  assert.equal(answered, 100, 'from one network address');
});

test('neither the code nor the session key is readable in the database', async t => {
  if (process.env.REAL_REDIS) return;
  const server = await startServer(t);
  await code(server, 'a@example.test');
  assert.ok(!stored(server).includes(server.mail[0].code));
  const { token } = await server.signIn('b@example.test');
  assert.ok(!stored(server).includes(token.split('.')[1]));
});

test('requests without a valid session get nothing', async t => {
  const server = await startServer(t);
  const { token, account } = await server.signIn('a@example.test');
  const other = await server.signIn('b@example.test');
  const forged = other.account.id + '.' + token.split('.')[1];
  for (const path of ['account', 'home', 'team', 'workspace']) {
    for (const bad of [undefined, 'x', token + 'x', account.id + '.' + 'A'.repeat(43), forged]) {
      assert.equal((await server.ask(path, { token: bad })).status, 401, `${path} ${bad}`);
    }
  }
  assert.equal((await server.ask('account', { token })).body.account.email, 'a@example.test');
  const { headers } = await server.ask('account', { token });
  assert.match(headers.get('cache-control'), /no-store/);
});

test('signing out ends one phone or all of them', async t => {
  const server = await startServer(t);
  const [one, two, three] = [await server.signIn('a@example.test'), await server.signIn('a@example.test'), await server.signIn('a@example.test')];
  assert.equal((await server.post('account', { action: 'signout' }, { token: one.token })).status, 200);
  assert.equal((await server.ask('account', { token: one.token })).status, 401);
  assert.equal((await server.ask('account', { token: two.token })).status, 200);
  await server.post('account', { action: 'signout', everywhere: true }, { token: two.token });
  assert.equal((await server.ask('account', { token: three.token })).status, 401);
});

test('the profile accepts only what it asks for', async t => {
  const server = await startServer(t);
  const { token } = await server.signIn('a@example.test');
  const patch = body => server.ask('account', { token, method: 'PATCH', body });
  assert.equal((await patch({ name: 'Дорж', district: 'Налайх', khoroo: 3 })).body.account.khoroo, 3);
  for (const body of [{ name: 5 }, { name: 'x'.repeat(81) }, { district: '<b>' }, { khoroo: 0 }, { khoroo: '3' }, { khoroo: 1.5 }]) {
    assert.equal((await patch(body)).status, 422, JSON.stringify(body));
  }
  const taken = await patch({ name: 'Дорж', admin: true, email: 'owner@example.test', id: 'x' });
  assert.equal(taken.body.account.admin, false);
  assert.equal(taken.body.account.email, 'a@example.test');
});

test('deleting an account leaves nothing of the person on the server', async t => {
  const server = await startServer(t);
  const owner = await server.signIn('owner@example.test');
  const person = await server.signIn('gone@example.test', { name: 'Устах Нэр', district: 'Багануур', khoroo: 2 });
  const phone = await server.signIn('gone@example.test');
  await server.post('home', { commands: [{ command: { id: 'c1', type: 'condition', smell: 'low', fill: 'low' }, at: new Date().toISOString(), planId: null }] }, { token: person.token });
  await server.post('team', { action: 'grant', email: 'gone@example.test' }, { token: owner.token });
  await server.ask('team?household=' + person.account.id, { token: owner.token });
  assert.equal((await server.ask('team', { token: owner.token })).body.households.length, 1);

  assert.equal((await server.ask('account', { token: person.token, method: 'DELETE' })).status, 200);
  assert.equal((await server.ask('account', { token: phone.token })).status, 401, 'the other phone is out too');
  assert.equal((await server.ask('home', { token: phone.token })).status, 401);
  const team = (await server.ask('team', { token: owner.token })).body;
  assert.deepEqual(team.households, []);
  assert.deepEqual(team.admins.map(row => row.email), ['owner@example.test']);
  if (!process.env.REAL_REDIS) for (const trace of ['gone@example.test', 'Устах', person.account.id]) assert.ok(!stored(server).includes(trace), trace);

  const back = await server.signIn('gone@example.test');
  assert.notEqual(back.account.id, person.account.id);
  assert.equal((await server.ask('home', { token: back.token })).body.state, null);
});

test('the store reviewer has a fixed code, no mail and never the admin right', async t => {
  const server = await startServer(t, { REVIEW_EMAIL: 'review@example.test', REVIEW_CODE: '482913', ADMIN_EMAILS: 'review@example.test' });
  assert.equal((await code(server, 'review@example.test')).status, 200);
  assert.equal(server.mail.length, 0);
  assert.equal((await verify(server, 'review@example.test', '482914')).status, 401);
  const { body } = await verify(server, 'review@example.test', '482913');
  const { body: done } = await server.post('account', { action: 'register', ticket: body.ticket, consent: consentVersion });
  assert.equal(done.account.admin, false);
  process.env.REVIEW_CODE = '';
  assert.equal((await verify(server, 'review@example.test', '482913')).status, 401, 'switched off');
});

test('without its settings the server says so instead of failing', async t => {
  const server = await startServer(t);
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  assert.deepEqual([(await code(server, 'a@example.test')).status, server.calls.length], [503, 0]);
  process.env.UPSTASH_REDIS_REST_TOKEN = 'test-storage';
  delete process.env.BREVO_API_KEY;
  assert.equal((await code(server, 'a@example.test')).body.code, 'UNCONFIGURED');
});
