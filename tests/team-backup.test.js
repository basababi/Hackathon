import test from 'node:test';
import assert from 'node:assert/strict';
import { backupPart, restoreBackup } from '../server/backup.js';
import { startServer } from './server.js';

const site = { id: 'site-1', name: 'Хяналтын цэг', district: 'Сүхбаатар', lat: 47.93, lng: 106.9 };
const seen = id => ({ command: { id, type: 'condition', smell: 'low', fill: 'low' }, at: new Date().toISOString(), planId: null });

async function filled(t) {
  const server = await startServer(t);
  const owner = await server.signIn('owner@example.test');
  const families = [];
  for (const name of ['a', 'b', 'c']) {
    const family = await server.signIn(name + '@example.test', { name: 'Айл ' + name });
    await server.post('home', { commands: [seen('1'), seen('2')] }, { token: family.token });
    families.push(family);
  }
  await server.post('team', { action: 'grant', email: 'a@example.test' }, { token: owner.token });
  await server.ask('workspace', { token: owner.token, method: 'PATCH', body: { changes: [{ collection: 'sites', id: site.id, before: null, after: site }] } });
  return { server, owner, families };
}
/** The file that the admin's page puts together. */
async function wholeFile(ask) {
  const file = { format: 'hursurh.team-backup', version: 1, exportedAt: new Date().toISOString() };
  let after = '', parts = 0;
  do {
    const { next, households, ...rest } = await ask(after);
    Object.assign(file, rest);
    file.households = [...file.households ?? [], ...households];
    after = next;
    parts++;
  } while (after);
  return { file, parts };
}

test('an owner takes a copy of everything, and that is written down', async t => {
  const { server, owner, families } = await filled(t);
  const ask = async after => (await server.ask('team?backup=' + after, { token: owner.token })).body;
  assert.equal((await server.ask('team', { token: owner.token })).body.backup, null);
  const { file, parts } = await wholeFile(ask);
  assert.equal(parts, 1);
  assert.deepEqual(file.households.map(row => row.account.email).sort(), ['a@example.test', 'b@example.test', 'c@example.test', 'owner@example.test']);
  assert.deepEqual([file.admins, file.workspace.sites], [['a@example.test'], [site]]);
  assert.ok(!JSON.stringify(file).includes(owner.token.split('.')[1]), 'no session keys');
  const { log, backup } = (await server.ask('team', { token: owner.token })).body;
  assert.ok(Date.now() - Date.parse(backup) < 60000);
  assert.deepEqual([log[0].act, log[0].who], ['backup', 'owner@example.test']);

  assert.equal((await server.ask('team?backup=', { token: families[0].token })).status, 403, 'an admin who is not an owner');
  assert.equal((await server.ask('team?backup=', { token: families[1].token })).status, 403);
  assert.equal((await server.ask('team?backup=', {})).status, 401);
  assert.equal((await server.ask('team?backup=../x', { token: owner.token })).status, 422);
});

test('a copy that does not fit into one answer comes in parts without losing anyone', async t => {
  await filled(t);
  const { file, parts } = await wholeFile(after => backupPart(after, 1));
  assert.equal(parts, 4);
  assert.equal(new Set(file.households.map(row => row.account.id)).size, 4);
  assert.equal(file.households.filter(row => row.state?.events.length === 2).length, 3);
});

test('an empty database is filled again from the copy, and nothing newer is replaced', async t => {
  const first = await filled(t);
  const { file } = await wholeFile(backupPart);
  const text = JSON.stringify(file);
  if (process.env.REAL_REDIS) return;

  first.server.memory.data.clear();
  const early = await first.server.signIn('c@example.test');
  assert.deepEqual(await restoreBackup(JSON.parse(text)), { accounts: 3, homes: 2, skipped: 1, workspace: true, admins: 1 });
  assert.deepEqual(await restoreBackup(JSON.parse(text)), { accounts: 0, homes: 0, skipped: 1, workspace: false, admins: 0 }, 'twice is safe');

  const { server, families } = first;
  const back = await server.signIn('b@example.test');
  assert.equal(back.account.id, families[1].account.id);
  assert.equal((await server.ask('home', { token: back.token })).body.state.events.length, 2);
  assert.equal((await server.ask('home', { token: early.token })).body.state, null);
  const owner = await server.signIn('owner@example.test');
  const team = (await server.ask('team', { token: owner.token })).body;
  assert.deepEqual(team.households.map(home => home.name).sort(), ['Айл a', 'Айл b']);
  assert.deepEqual(team.admins.map(row => row.email), ['a@example.test', 'owner@example.test']);
  assert.deepEqual((await server.ask('workspace', { token: owner.token })).body.sites, [site]);
});

test('a damaged copy is refused before anything is written', async t => {
  const { server } = await filled(t);
  const { file } = await wholeFile(backupPart);
  server.memory.data.clear();
  const home = file.households.find(row => row.state);
  const damaged = {
    'another kind of file': { ...file, format: 'terrasense.household-backup' },
    'no list': { ...file, households: undefined },
    'a wrong number': { ...file, households: [{ ...home, account: { ...home.account, id: '../x' } }] },
    'a wrong address': { ...file, households: [{ ...home, account: { ...home.account, email: 'X' } }] },
    'an unknown field': { ...file, households: [{ ...home, account: { ...home.account, admin: true } }] },
    'a wrong household': { ...file, households: [home, { ...home, state: { ...home.state, stock: -1 } }] },
    'a wrong point': { ...file, workspace: { ...file.workspace, sites: [{ ...site, lat: 900 }] } }
  };
  for (const [name, value] of Object.entries(damaged)) await assert.rejects(restoreBackup(value), name);
  if (!process.env.REAL_REDIS) assert.equal(server.memory.data.size, 0);
});

test('taking a table of the households is written down', async t => {
  const { server, owner, families } = await filled(t);
  const take = (token, count) => server.post('team', { action: 'export', count }, { token });
  assert.equal((await take(owner.token, 3)).status, 200);
  assert.equal((await take(families[1].token, 3)).status, 403);
  for (const count of [0, -1, 1.5, '3', undefined]) assert.equal((await take(owner.token, count)).status, 422);
  const { log } = (await server.ask('team', { token: owner.token })).body;
  assert.deepEqual({ ...log[0], at: '' }, { act: 'export', count: 3, at: '', who: 'owner@example.test' });
});
