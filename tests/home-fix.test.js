import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCommands, applyHomeCommand, canCorrect, emptyHome, homeBrief, mergeHomes, validateHome } from '../src/home-store.js';

const day = date => new Date(date + 'T04:00:00Z'); // Noon in Ulaanbaatar.
const run = (state, date, ...commands) => commands.reduce((next, command) => applyHomeCommand(next, command, day(date)), state);
const plan = { type: 'plan', id: 'plan', product: 'Био шахмал', dose: 2, unit: 'ширхэг', intervalDays: 7, nextDue: '2026-12-01', stock: 10 };
const planned = () => run(emptyHome(), '2026-12-01', plan);
const use = (id, due) => ({ type: 'use', id, planId: 'plan', due });
const remove = event => ({ type: 'remove', id: 'r-' + event, event });
const ids = state => state.events.map(event => event.id);

test('taking back a mistaken use returns the dose and the date', () => {
  const start = planned();
  const used = run(start, '2026-12-03', use('u1', '2026-12-01'));
  assert.deepEqual([used.stock, used.plan.nextDue], [8, '2026-12-10']);
  const back = run(used, '2026-12-03', remove('u1'));
  assert.deepEqual([back.stock, back.plan, ids(back)], [10, start.plan, ['plan']]);
  assert.equal(homeBrief(back).uses, 0, 'the team sees the corrected count');
  assert.ok(back.revision > used.revision);
  assert.deepEqual([run(back, '2026-12-03', use('u2', '2026-12-01')).stock], [8], 'it can be recorded again');
});

test('taking back an older use returns the dose but keeps the date that a later use set', () => {
  const state = run(run(planned(), '2026-12-01', use('u1', '2026-12-01')), '2026-12-08', use('u2', '2026-12-08'));
  const back = run(state, '2026-12-09', remove('u1'));
  assert.deepEqual([back.stock, back.plan.nextDue, ids(back)], [8, '2026-12-15', ['u2', 'plan']]);
});

test('records from before a new plan change only the history, because the stock was counted again', () => {
  const state = run(run(planned(), '2026-12-01', use('u1', '2026-12-01')), '2026-12-02',
    { ...plan, id: 'plan-2', stock: 30, nextDue: '2026-12-09', expectedRevision: 2 });
  const back = run(state, '2026-12-02', remove('u1'));
  assert.deepEqual([back.stock, back.plan], [30, state.plan]);
  assert.equal(canCorrect(state, state.events.at(-2)), false);
  const other = run(state, '2026-12-02', remove('plan'));
  assert.deepEqual([other.stock, other.plan], [30, state.plan]);
});

test('the day of the last use can be corrected, and the next date follows it', () => {
  const used = run(planned(), '2026-12-04', use('u1', '2026-12-01'));
  const fixed = run(used, '2026-12-04', { type: 'use', id: 'u2', replaces: 'u1', date: '2026-12-02' });
  assert.deepEqual([fixed.plan.nextDue, fixed.stock, ids(fixed), fixed.events[0].date], ['2026-12-09', 8, ['u2', 'plan'], '2026-12-02']);
  for (const date of ['2026-11-30', '2026-12-05', '2026-02-30', undefined]) {
    assert.throws(() => run(used, '2026-12-04', { type: 'use', id: 'x', replaces: 'u1', date }), { code: 'DATE' });
  }
  const later = run(used, '2026-12-11', use('u3', '2026-12-11'));
  assert.throws(() => run(later, '2026-12-11', { type: 'use', id: 'x', replaces: 'u1', date: '2026-12-02' }), { code: 'CONFLICT' });
});

test('a wrong amount of supplies is corrected by the difference and never leaves less than nothing', () => {
  const state = run(planned(), '2026-12-01', { type: 'stock', id: 's1', planId: 'plan', amount: 100, supplier: 'Дэлгүүр' });
  const fix = (amount, from = state) => run(from, '2026-12-02', { type: 'stock', id: 's2', replaces: 's1', amount, supplier: 'Зах' });
  assert.deepEqual([state.stock, fix(10).stock, fix(10).events[0].supplier, fix(10).events[0].product], [110, 20, 'Зах', 'Био шахмал']);
  assert.equal(run(state, '2026-12-02', remove('s1')).stock, 10);
  const low = { ...state, stock: 5 };
  assert.deepEqual([fix(98, low).stock, fix(10, low).stock, run(low, '2026-12-02', remove('s1')).stock], [3, 0, 0]);
  for (const amount of [0, -1, NaN, '5']) assert.throws(() => fix(amount), { code: 'QUANTITY' });
});

test('a corrected observation keeps its day and its place in the history', () => {
  const see = (id, smell) => ({ type: 'condition', id, smell, fill: 'low' });
  const state = run(run(emptyHome(), '2026-12-01', see('c1', 'strong')), '2026-12-05', see('c2', 'low'), { type: 'emptying', id: 'e1', date: '2026-12-04' });
  const fixed = run(state, '2026-12-09', { ...see('c3', 'medium'), replaces: 'c1' }, { type: 'emptying', id: 'e2', replaces: 'e1', date: '2026-12-04' });
  assert.deepEqual(ids(fixed), ['e2', 'c2', 'c3']);
  assert.deepEqual({ ...fixed.events[2], id: 'c1', smell: 'strong' }, state.events[2]);
  assert.throws(() => run(run(fixed, '2026-12-09', { type: 'emptying', id: 'e3', date: '2026-12-01' }), '2026-12-09',
    { type: 'emptying', id: 'e4', replaces: 'e3', date: '2026-12-04' }), { code: 'DUPLICATE' });
});

test('a test typed by hand keeps its time when its numbers are corrected, and a card reading cannot be rewritten', () => {
  const readings = { phosphate: 5, nitrate: 20, ph: 7 };
  const typed = { type: 'test', id: 't1', status: 'unread', method: 'manual', date: '2026-12-01T03:00:00.000Z', readings };
  const state = run(emptyHome(), '2026-12-01', typed);
  const fixed = run(state, '2026-12-05', { ...typed, id: 't2', date: undefined, replaces: 't1', readings: { ...readings, nitrate: 50 } });
  assert.deepEqual([fixed.events[0].readings.nitrate, fixed.events[0].date, fixed.events[0].measuredAt], [50, '2026-12-01', '2026-12-01T03:00:00.000Z']);
  assert.equal(canCorrect(state, state.events[0]), true);
  assert.equal(canCorrect(state, { type: 'test', scan: {} }), false);
});

test('deleting the current plan leaves a household without a plan', () => {
  const state = run(run(planned(), '2026-12-01', use('u1', '2026-12-01')), '2026-12-01', remove('plan'));
  assert.deepEqual([state.plan, state.stock, ids(state)], [null, 0, ['u1']]);
  assert.deepEqual([run(state, '2026-12-01', remove('u1')).stock], [0]);
  validateHome({ ...state, householdId: crypto.randomUUID() });
});

test('a phone that did not hear the answer cannot bring a deleted or corrected record back', () => {
  const see = { type: 'condition', id: 'c1', smell: 'strong', fill: 'high' };
  const at = '2026-12-01T04:00:00.000Z', item = command => ({ command, at, planId: null });
  const server = applyCommands(emptyHome(), [item(see)], day('2026-12-01')).state;
  const gone = applyCommands(server, [item(remove('c1'))], day('2026-12-01')).state;
  for (const again of [[item(see)], [item(remove('c1'))], [item(see), item(remove('c1'))]]) {
    assert.deepEqual(applyCommands(gone, again, day('2026-12-02')), { state: gone, refused: [] });
  }
  const fix = { ...see, id: 'c2', smell: 'low', replaces: 'c1' };
  const fixed = applyCommands(server, [item(fix)], day('2026-12-01')).state;
  assert.equal(applyCommands(fixed, [item(see), item(fix)], day('2026-12-02')).state, fixed);
  const late = applyCommands(fixed, [item({ ...fix, id: 'c3', smell: 'medium' })], day('2026-12-02'));
  assert.deepEqual([late.state, late.refused[0].code], [fixed, 'CONFLICT'], 'the other phone corrected it first');
});

test('joining two copies of one household deletes on both sides what was deleted on either', () => {
  const used = run(planned(), '2026-12-01', use('u1', '2026-12-01'));
  const phone = run(used, '2026-12-01', remove('u1'));
  const server = run(used, '2026-12-01', { type: 'condition', id: 'c1', smell: 'low', fill: 'low' });
  for (const joined of [mergeHomes(server, phone), mergeHomes(phone, server)]) {
    assert.deepEqual([joined.stock, joined.plan.nextDue, ids(joined).sort(), joined.removed], [10, '2026-12-01', ['c1', 'plan'], ['u1']]);
    validateHome(joined);
  }
});

test('a file cannot hold a record that it also calls deleted', () => {
  const state = run(planned(), '2026-12-01', remove('nothing'));
  assert.equal(state.removed, undefined);
  validateHome({ ...state, removed: ['old'] });
  for (const removed of [['plan'], [5], 'plan', [null]]) assert.throws(() => validateHome({ ...state, removed }), { code: 'INVALID' });
});
