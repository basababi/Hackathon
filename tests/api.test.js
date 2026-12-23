import test from 'node:test';
import assert from 'node:assert/strict';
import { changesBetween, emptyState, mergeChanges } from '../src/store.js';
import { startServer } from './server.js';

const site = { id: 'site-1', name: 'Хяналтын цэг', district: 'Сүхбаатар', lat: 47.93, lng: 106.9 };
const record = { id: 'record-1', siteId: site.id, date: '2026-11-23T04:30:00Z', status: 'low', method: 'manual' };
const reminder = { id: 'reminder-1', siteId: site.id, due: '2026-11-25', product: 'Бэлдмэл', dose: 5, unit: 'мл', done: false };

/** Resolves to a function that calls the team's records as a signed-in admin. */
async function openTeam(t) {
  const server = await startServer(t);
  const { token } = await server.signIn('owner@example.test');
  const request = (method, changes) => server.ask('workspace', { token, method, body: changes && { changes } });
  return Object.assign(request, { server, token });
}

const add = (collection, after) => ({ collection, id: after.id, before: null, after });

test('a refused request never reaches the records', async t => {
  const request = await openTeam(t);
  const { token: person } = await request.server.signIn('person@example.test');
  request.server.calls.length = 0;
  assert.equal((await request.server.ask('workspace')).status, 401);
  assert.equal(request.server.calls.length, 0, 'no key, no database');
  const refused = await request.server.ask('workspace', { token: person, method: 'PATCH', body: { changes: [add('sites', site)] } });
  assert.equal(refused.status, 403);
  assert.match(refused.headers.get('cache-control'), /no-store/);
  assert.ok(!JSON.stringify(request.server.calls).includes('khurs:workspace'));
});

test('site, test and reminder persist as a single change and can be retried', async t => {
  const request = await openTeam(t);
  const expected = { sites: [site], records: [record], reminders: [reminder] };
  const changes = changesBetween(emptyState(), expected);
  assert.deepEqual((await request('GET')).body, emptyState());
  for (let i = 0; i < 2; i++) {
    const response = await request('PATCH', changes);
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, expected);
  }
  assert.deepEqual((await request('GET')).body, expected);
});

test('reject orphaned records, bad coordinates and impossible dates without partial writes', async t => {
  const request = await openTeam(t);
  const invalidSite = { ...site, lat: 95 };
  const badReminder = { ...reminder, due: '2026-02-30' };
  assert.equal((await request('PATCH', [add('records', record)])).status, 409);
  assert.equal((await request('PATCH', [add('sites', invalidSite)])).status, 422);
  assert.equal((await request('PATCH', [add('sites', site), add('reminders', badReminder)])).status, 422);
  assert.deepEqual((await request('GET')).body, emptyState());
});

test('two editors can save distinct records, conflicting edits require a refresh', async t => {
  const request = await openTeam(t);
  const another = { ...site, id: 'site-2' };
  const writes = await Promise.all([
    request('PATCH', [add('sites', site)]),
    request('PATCH', [add('sites', another)])
  ]);
  assert.deepEqual(writes.map(response => response.status), [200, 200]);
  const edit = name => ({ collection: 'sites', id: site.id, before: site, after: { ...site, name } });
  assert.equal((await request('PATCH', [edit('Нэгдүгээр цэг')])).status, 200);
  assert.equal((await request('PATCH', [edit('Өөр цэг')])).status, 409);
  const latest = (await request('GET')).body;
  assert.equal(latest.sites.length, 2);
  assert.equal(latest.sites.find(row => row.id === site.id).name, 'Нэгдүгээр цэг');
});

test('completing and deleting a reminder preserves rows added by another operator', () => {
  const before = { sites: [site], records: [], reminders: [reminder] };
  const serverState = { ...before, records: [record] };
  const completed = { ...before, reminders: [{ ...reminder, done: true }] };
  const merged = mergeChanges(serverState, changesBetween(before, completed));
  assert.deepEqual(merged.records, [record]);
  assert.equal(merged.reminders[0].done, true);
  const removed = mergeChanges(merged, changesBetween(completed, { ...completed, reminders: [] }));
  assert.deepEqual(removed, { sites: [site], records: [record], reminders: [] });
});
