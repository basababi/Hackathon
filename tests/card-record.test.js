import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BIOSCAN_KIT, cardShapes } from '../src/kits.js';
import { overallStep, reportMarkup, scanRecord, stepText } from '../src/card-scan.js';
import { homeBackupText, parseHomeBackup } from '../src/home-backup.js';
import { applyHomeCommand, emptyHome, householdSummary } from '../src/home-store.js';

const now = new Date('2026-12-23T04:00:00Z');
const row = (key, position) => ({ key, state: 'read', position, step: Math.round(position) + 1, lab: [60, 20, 10], hex: '#AA8855', off: 2 });
const reading = { ok: true, quality: { fit: 1 }, results: [row('ammonium', 2.1), row('nitrate', 0.46), { key: 'ph', state: 'empty' }] };
const save = (state, record) => applyHomeCommand(state, { type: 'test', ...record }, now);

test('a card scan is stored as measured and a retry does not duplicate it', () => {
  const record = scanRecord(reading, { id: 'scan-1', method: 'camera', date: now });
  const state = save(emptyHome(), record);
  assert.deepEqual(state.events[0].scan.results.map(({ key, step }) => [key, step]), [['ammonium', 3], ['nitrate', 1]]);
  assert.equal(save(state, record), state);
  const other = structuredClone(record);
  other.scan.results[0].position = 1.9;
  assert.throws(() => save(state, other), { code: 'CONFLICT' });
  other.scan.results[0].step = 9;
  assert.throws(() => save(emptyHome(), other), { code: 'INPUT' });
});

test('an uncalibrated card never raises or clears the yard status', () => {
  const calm = applyHomeCommand(emptyHome(), { type: 'condition', id: 'c', smell: 'low', fill: 'low' }, now);
  const record = scanRecord(reading, { id: 'scan-1', method: 'camera', date: now });
  assert.equal(record.status, 'unread');
  assert.equal(householdSummary(save(calm, record), now).status, 'low');
  const checked = scanRecord(reading, { id: 'scan-2', method: 'camera', date: now, kit: { ...BIOSCAN_KIT, calibrated: true } });
  assert.equal(checked.status, 'high');
  assert.equal(householdSummary(save(calm, checked), now).status, 'high');
});

test('the report shows this reading and says when it is preliminary', () => {
  assert.equal(overallStep(reading.results), 3);
  assert.equal(stepText({ position: 0.46, step: 1 }), '1–2-р шатлалын хооронд');
  const report = reportMarkup(reading, { date: now });
  assert.match(report, /Урьдчилсан уншилт/);
  assert.match(report, /тестийн цаас алга/);
  assert.doesNotMatch(report, /\d мг\/л|шахмал/);
  const low = reportMarkup({ ...reading, results: [row('ammonium', 0), row('nitrate', 0), row('ph', 2)] }, { date: now });
  assert.match(low, /Картын хамгийн бага шатлал/);
});

test('printed files match the kit definition used by the reader', () => {
  const svg = readFileSync(new URL('../assets/bioscan-card.svg', import.meta.url), 'utf8');
  for (const { x, y, w, h, rgb } of cardShapes(BIOSCAN_KIT)) {
    const fill = '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('');
    assert.ok(svg.includes(`<rect x="${(x - w / 2).toFixed(1)}" y="${(y - h / 2).toFixed(1)}" width="${w}" height="${h}" fill="${fill}"/>`), 'Run npm run card.');
  }
});

test('household backup restores every kind of entry and refuses altered files', () => {
  let state = emptyHome();
  for (const command of [
    { type: 'plan', id: 'p', product: 'Бэлдмэл', dose: 0.5, unit: 'л', intervalDays: 14, nextDue: '2026-12-23', stock: 2 },
    { type: 'use', id: 'u', planId: 'p', due: '2026-12-23' },
    { type: 'stock', id: 's', planId: 'p', amount: 1.25, supplier: 'Дэлгүүр' },
    { type: 'condition', id: 'c', smell: 'strong', fill: 'high' },
    { type: 'emptying', id: 'e', date: '2026-11-01' },
    { type: 'test', id: 't', method: 'manual', status: 'unread', readings: { phosphate: 3, nitrate: 20, ph: 7 } },
    { type: 'test', ...scanRecord(reading, { id: 'scan', method: 'camera', date: now }) },
  ]) state = applyHomeCommand(state, command, now);
  const text = homeBackupText(state, now);
  assert.deepEqual(parseHomeBackup(text).data, state);
  for (const change of [
    file => { file.format = 'other'; }, file => { file.version = 2; }, file => { file.data.stock = -1; },
    file => { file.data.extra = 1; }, file => { file.data.events[0].type = 'unknown'; },
    file => { file.data.events[1].id = file.data.events[0].id; }, file => { file.data.plan.nextDue = '2026-02-31'; },
  ]) {
    const file = JSON.parse(text);
    change(file);
    assert.throws(() => parseHomeBackup(JSON.stringify(file)));
  }
  assert.throws(() => parseHomeBackup('{'));
});

test('the most recent emptying interval comes first', () => {
  let state = emptyHome();
  for (const date of ['2026-01-01', '2026-06-01', '2026-12-01']) state = applyHomeCommand(state, { type: 'emptying', id: date, date }, now);
  assert.deepEqual(householdSummary(state, now).emptyingIntervals, [183, 151]);
});
