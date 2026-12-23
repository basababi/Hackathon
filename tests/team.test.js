import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './server.js';

const site = { id: 'site-1', name: 'Хяналтын цэг', district: 'Сүхбаатар', lat: 47.93, lng: 106.9 };
const add = after => ({ collection: 'sites', id: after.id, before: null, after });
const team = (server, token, body) => body ? server.post('team', body, { token }) : server.ask('team', { token });
const seen = (id, type, more) => ({ command: { id, type, ...more }, at: new Date().toISOString(), planId: null });

test('an admin sees every household that has records, and opening one is written down', async t => {
  const server = await startServer(t);
  const owner = await server.signIn('owner@example.test');
  assert.equal(owner.account.admin, true);
  const family = await server.signIn('family@example.test', { name: 'Дорж', district: 'Налайх', khoroo: 4 });
  await server.signIn('empty@example.test');
  await server.post('home', { commands: [seen('1', 'condition', { smell: 'strong', fill: 'high' }), seen('2', 'test', { status: 'high', method: 'manual' })] }, { token: family.token });

  const { body } = await team(server, owner.token);
  assert.equal(body.households.length, 1);
  const { created, last, ...home } = body.households[0];
  assert.ok(Date.parse(created) && Date.parse(last));
  assert.deepEqual(home, { id: family.account.id, email: 'family@example.test', name: 'Дорж', district: 'Налайх', khoroo: 4,
    tests: 1, uses: 0, level: 'high', smell: 'strong', fill: 'high', lastEmptying: null, product: null, nextDue: null });

  const one = await server.ask('team?household=' + family.account.id, { token: owner.token });
  assert.equal(one.body.state.events.length, 2);
  assert.equal(one.body.person.name, 'Дорж');
  const { log } = (await team(server, owner.token)).body;
  assert.deepEqual({ ...log[0], at: '' }, { act: 'view', at: '', who: 'owner@example.test', household: 'family@example.test' });
  assert.equal((await server.ask('team?household=../x', { token: owner.token })).status, 422);
  assert.equal((await server.ask('team?household=' + owner.account.id, { token: owner.token })).status, 404);
});

test('the admin right is given and taken by address, works at once, and leaves a trace', async t => {
  const server = await startServer(t);
  const owner = await server.signIn('owner@example.test'), helper = await server.signIn('helper@example.test');
  assert.equal((await server.ask('workspace', { token: helper.token })).status, 403);
  assert.equal((await team(server, owner.token, { action: 'grant', email: ' Helper@Example.test' })).status, 200);
  assert.equal((await server.ask('workspace', { token: helper.token })).status, 200);
  assert.equal((await server.ask('account', { token: helper.token })).body.account.admin, true);

  await server.ask('workspace', { token: helper.token, method: 'PATCH', body: { changes: [add(site)] } });
  assert.equal((await team(server, helper.token, { action: 'revoke', email: 'owner@example.test' })).status, 422, 'the owner stays');
  const { body } = await team(server, owner.token, { action: 'revoke', email: 'helper@example.test' });
  assert.deepEqual(body.admins, [{ email: 'owner@example.test', owner: true }]);
  assert.deepEqual(body.log.map(row => [row.act, row.who]), [['revoke', 'owner@example.test'], ['records', 'helper@example.test'], ['grant', 'owner@example.test']]);
  assert.deepEqual([body.log[1].added, body.log[1].changed, body.log[1].removed], [1, 0, 0]);
  assert.equal((await server.ask('workspace', { token: helper.token })).status, 403);
  assert.equal((await team(server, owner.token, { action: 'other', email: 'x@example.test' })).status, 422);
});

test('the phone app is answered, other websites are not', async t => {
  const server = await startServer(t);
  const { token } = await server.signIn('owner@example.test');
  for (const origin of ['https://localhost', 'capacitor://localhost']) {
    const { headers } = await server.ask('account', { token, headers: { Origin: origin } });
    assert.equal(headers.get('access-control-allow-origin'), origin);
    const early = await server.ask('home', { method: 'OPTIONS', headers: { Origin: origin } });
    assert.equal(early.status, 204);
    assert.match(early.headers.get('access-control-allow-methods'), /PUT/);
  }
  const other = await server.ask('account', { token, headers: { Origin: 'https://evil.example' } });
  assert.equal(other.headers.get('access-control-allow-origin'), null);
  assert.equal((await server.ask('home', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } })).status, 405);
});
