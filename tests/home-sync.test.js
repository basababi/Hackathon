import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCommands, applyHomeCommand, emptyHome, homeBrief, mergeHomes, validateHome } from '../src/home-store.js';
import { dayKey } from '../src/data.js';
import { startServer } from './server.js';

const ago = minutes => new Date(Date.now() - minutes * 60000).toISOString();
let count = 0;
const item = (command, minutes = 0, planId = null) => ({ command: { id: 'c' + ++count, ...command }, at: ago(minutes), planId });
const condition = (smell, minutes) => item({ type: 'condition', smell, fill: 'low' }, minutes);
const plan = (minutes = 60, planId = null, more = {}) => item({ type: 'plan', product: 'Шахмал', dose: 2, unit: 'ширхэг', intervalDays: 7, nextDue: dayKey(0), stock: 10, ...more }, minutes, planId);

/** A phone as the app sees it: its own state, and a queue that is sent when there is internet. */
function phone(server, token) {
  let state = emptyHome();
  const queue = [];
  return {
    get state() { return state; },
    queue,
    does(entry) {
      state = applyHomeCommand(state, { ...entry.command, ...(entry.command.type === 'plan' ? { expectedPlanId: state.plan?.id ?? null, expectedRevision: state.revision } : {}) }, new Date(entry.at));
      queue.push({ ...entry, planId: entry.command.type === 'plan' ? entry.planId : null });
    },
    async syncs() {
      const { status, body } = await server.post('home', { commands: queue }, { token });
      assert.equal(status, 200, JSON.stringify(body));
      queue.length = 0;
      state = body.state;
      return body.refused;
    }
  };
}

test('two phones of one account end up with the same household', async t => {
  const server = await startServer(t);
  const [first, second] = [await server.signIn('a@example.test'), await server.signIn('a@example.test')];
  const a = phone(server, first.token), b = phone(server, second.token);
  assert.equal((await server.ask('home', { token: first.token })).body.state, null);

  const schedule = plan();
  a.does(schedule);
  a.does(condition('medium', 50));
  await a.syncs();
  await b.syncs();
  assert.deepEqual(b.state, a.state);
  assert.equal(b.state.events.length, 2);

  // Both mark the same dose as given while offline. It counts once.
  const use = () => item({ type: 'use', planId: schedule.command.id, due: dayKey(0) }, 5);
  a.does(use());
  b.does(use());
  b.does(condition('strong', 1));
  assert.deepEqual(await a.syncs(), []);
  const refused = await b.syncs();
  assert.deepEqual(refused.map(row => row.code), ['CONFLICT']);
  await a.syncs();
  assert.deepEqual(a.state, b.state);
  assert.equal(a.state.stock, 8);
  assert.equal(a.state.plan.nextDue, dayKey(7));
  assert.equal(homeBrief(a.state).smell, 'strong');
  validateHome(a.state);
});

test('sending the same records twice after a lost answer changes nothing', async t => {
  const server = await startServer(t);
  const { token } = await server.signIn('a@example.test');
  const commands = [plan(), condition('low', 10)];
  const one = (await server.post('home', { commands }, { token })).body;
  const two = (await server.post('home', { commands }, { token })).body;
  assert.deepEqual(two, one);
});

test('what was done offline yesterday does not hide what another phone recorded today', () => {
  const { state } = applyCommands(emptyHome(), [condition('strong', 5)]);
  const later = applyCommands(state, [condition('low', 26 * 60)]).state;
  assert.equal(homeBrief(later).smell, 'strong');
  assert.equal(later.events.length, 2);
});

test('a phone clock that runs ahead cannot record the future', () => {
  const now = new Date();
  const { state } = applyCommands(emptyHome(), [{ ...condition('low'), at: '2099-01-01T00:00:00Z' }], now);
  assert.equal(state.events[0].recordedAt, now.toISOString());
});

test('a new schedule from a phone that did not see the latest one is refused, not mixed in', () => {
  const first = plan(60), second = plan(30, first.command.id, { product: 'Шинэ' });
  const { state } = applyCommands(emptyHome(), [first, second]);
  assert.equal(state.plan.product, 'Шинэ');
  const { state: same, refused } = applyCommands(state, [plan(1, first.command.id, { product: 'Хоцорсон' })]);
  assert.equal(same, state);
  assert.equal(refused[0].code, 'CONFLICT');
});

test('records made before signing in join the account without duplicates', () => {
  const server = applyCommands(emptyHome(), [plan(100), item({ type: 'emptying', date: dayKey(-3) }, 90)]).state;
  const local = applyCommands(emptyHome(), [item({ type: 'emptying', date: dayKey(-3) }, 80), condition('low', 70), plan(20, null, { product: 'Утасных', stock: 4 })]).state;
  const joined = mergeHomes(server, local);
  validateHome(joined);
  assert.equal(joined.householdId, server.householdId);
  assert.equal(joined.events.filter(event => event.type === 'emptying').length, 1);
  assert.equal(joined.events.length, 4);
  assert.deepEqual([joined.plan.product, joined.stock], ['Утасных', 4], 'the plan changed last wins, with its own stock');
  assert.deepEqual(mergeHomes(joined, local).events, joined.events);
  assert.equal(mergeHomes(server, emptyHome()), server);
  assert.equal(mergeHomes(null, local), local);
});

test('a whole upload never overwrites something it has not seen', async t => {
  const server = await startServer(t);
  const { token } = await server.signIn('a@example.test');
  const put = (state, expected) => server.ask('home', { token, method: 'PUT', body: { state, expected } });
  const { state } = applyCommands(emptyHome(), [plan()]);
  const saved = await put(state, null);
  assert.equal(saved.status, 200);
  assert.equal((await put(state, null)).body.code, 'CONFLICT');
  assert.equal((await put(state, saved.body.state.revision)).status, 200);
  for (const bad of [undefined, {}, { ...state, extra: 1 }, { ...state, stock: -1 }, { ...state, events: [{ id: 'x' }] }]) {
    assert.equal((await put(bad, null)).status, 422);
  }
});

test('the server refuses records in a wrong shape and of an endless size', async t => {
  const server = await startServer(t);
  const { token } = await server.signIn('a@example.test');
  const send = commands => server.post('home', { commands }, { token });
  for (const bad of [undefined, 'x', [null], [{}], [{ ...condition('low'), at: 'soon' }], [{ ...condition('low'), more: 1 }], Array(101).fill(condition('low'))]) {
    assert.equal((await send(bad)).status, 422);
  }
  const answer = await send([item({ type: 'nothing' }), item({ type: 'condition', smell: '<img>', fill: 'low' })]);
  assert.equal(answer.body.refused.length, 2);
  assert.equal(answer.body.state.events.length, 0);
  assert.equal((await send([item({ type: 'test', status: 'low', method: 'manual', note: 'x'.repeat(300000) })])).status, 413);
});

test('a household belongs to its own account only', async t => {
  const server = await startServer(t);
  const [a, b] = [await server.signIn('a@example.test'), await server.signIn('b@example.test')];
  await server.post('home', { commands: [condition('low')] }, { token: a.token });
  assert.equal((await server.ask('home', { token: b.token })).body.state, null);
  assert.equal((await server.ask('team?household=' + a.account.id, { token: b.token })).status, 403);
  assert.equal((await server.ask('team', { token: b.token })).status, 403);
  assert.equal((await server.post('team', { action: 'grant', email: 'b@example.test' }, { token: b.token })).status, 403);
});

test('a changed privacy policy stops new uploads until the person agrees again', async t => {
  if (process.env.REAL_REDIS) return;
  const server = await startServer(t);
  const { token, account } = await server.signIn('a@example.test');
  const key = 'khurs:account:' + account.id, item = server.memory.data.get(key);
  item.value = item.value.replace(/"version":"[^"]+"/, '"version":"2020-01-01"');
  const refused = await server.post('home', { commands: [condition('low')] }, { token });
  assert.deepEqual([refused.status, refused.body.code], [403, 'CONSENT']);
  const shown = (await server.ask('account', { token })).body.account;
  assert.equal(shown.consent, false);
  const { consentVersion } = await import('../src/data.js');
  await server.ask('account', { token, method: 'PATCH', body: { consent: consentVersion } });
  assert.equal((await server.post('home', { commands: [condition('low')] }, { token })).status, 200);
});
