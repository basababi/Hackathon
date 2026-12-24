import test from 'node:test';
import assert from 'node:assert/strict';
import { packTrial, photoName, samplesOf, trialReading, trialTable, unpackTrial, validLab, validReading } from '../src/trial-store.js';
import { crc32, unzip, zip } from '../src/zip.js';
import { csvText } from '../src/ui.js';

const values = { sample: ' УБ-7/2 ', phone: 'samsung SM-A155F', system: 'android 15', app: '1.0', light: 'shade', print: 'HP 415', note: '' };
const color = [71.2, 10.5, 44.1];
const good = { ok: true, issue: null, frames: 5, quality: { fit: 1.23456 }, results: [
  { key: 'ammonium', state: 'read', position: 1.98765, step: 3, lab: color, hex: '#dd9a33', spread: 0.1 },
  { key: 'nitrate', state: 'outside', position: 2.1, step: 3, lab: color, off: 22 },
  { key: 'ph', state: 'empty', lab: [20, 0, 0] }] };
const reading = (more = {}, result = good, at = '2027-04-02T03:04:05.000Z') =>
  trialReading({ ...values, id: crypto.randomUUID(), ...more }, { method: 'camera', reading: result }, new Date(at));
const lab = { sample: 'УБ-7/2', at: '2027-04-20T01:00:00.000Z', ammonium: 12.5, nitrate: 0, ph: null, unit: 'мг/кг', place: 'Лаб', date: '2027-04-19' };

test('a reading keeps the measured colour even where no step fits, and a card that was not read', () => {
  const row = reading();
  assert.deepEqual([row.sample, row.issue, row.frames, row.fit, row.results[0].position], ['УБ-7/2', null, 5, 1.235, 1.988]);
  assert.deepEqual(row.results[1], { key: 'nitrate', state: 'outside', lab: color, position: 2.1, step: 3 });
  assert.deepEqual(row.results[2], { key: 'ph', state: 'empty', lab: [20, 0, 0] });
  const failed = reading({}, { ok: false, issue: 'blur', quality: {}, results: [] });
  assert.deepEqual([failed.issue, failed.fit, failed.frames, failed.results], ['blur', null, 1, []]);
  assert.ok(validReading(row) && validReading(failed));
  for (const change of [{ sample: '' }, { sample: 'x'.repeat(41) }, { phone: ' ' }, { light: 'moon' }, { id: '1' }, { at: 'today' }, { method: 'manual' }, { extra: 1 }, { results: [{ key: 'iron', state: 'read', lab: color }] }]) {
    assert.equal(validReading({ ...row, ...change }), false, JSON.stringify(change));
  }
});

test('a laboratory result needs sensible numbers', () => {
  assert.ok(validLab(lab));
  for (const change of [{ ph: 15 }, { nitrate: -1 }, { ammonium: '5' }, { unit: 'ppm' }, { date: '2027-02-30' }, { sample: '' }, { extra: 1 }]) assert.equal(validLab({ ...lab, ...change }), false, JSON.stringify(change));
});

test('all photos of one sample stand beside its one laboratory result', () => {
  const rows = [reading(), reading({ phone: 'Apple iPhone16,1' }, good, '2027-04-03T03:00:00.000Z'), reading({ sample: 'УБ-10' })];
  const samples = samplesOf({ readings: rows, labs: [lab, { ...lab, sample: 'зөвхөн лаб' }] });
  assert.deepEqual(samples.map(item => [item.sample, item.readings.length, Boolean(item.lab)]), [['УБ-7/2', 2, true], ['зөвхөн лаб', 0, true], ['УБ-10', 1, false]]);
  assert.equal(samples[0].readings[0].phone, 'Apple iPhone16,1');

  const [head, ...lines] = trialTable({ readings: rows, labs: [lab] });
  assert.ok(lines.every(line => line.length === head.length));
  assert.deepEqual(lines.map(line => line[0]), ['УБ-7/2', 'УБ-7/2', 'УБ-10'], 'numbers in names sort as numbers');
  const cell = (line, name) => line[head.indexOf(name)];
  assert.deepEqual(['Лаб: аммони', 'Лаб: нитрат', 'Лаб: pH', 'Гэрэл', 'аммони: L*', 'pH: шатлал', 'Огноо, цаг (Улаанбаатар)'].map(name => cell(lines[0], name)),
    [12.5, 0, '', 'Өдрийн гэрэл, сүүдэрт', 71.2, '', '2027-04-02 11:04']);
  assert.equal(cell(lines[2], 'Лаб: аммони'), '');
});

test('the archive opens on another device with every photo unchanged', async () => {
  const rows = [reading(), reading()];
  const photos = new Map(rows.map((row, i) => [row.id, Uint8Array.from({ length: 5000 }, (_, n) => (n * 7 + i) & 255).buffer]));
  const archive = await packTrial({ readings: rows, labs: [lab] }, photos, csvText).arrayBuffer();
  assert.deepEqual(unpackTrial(archive), { readings: rows, labs: [lab], photos });
  assert.match(photoName(rows[0]), /^photos\/УБ-7_2-[\da-f]{8}\.jpg$/);

  const bytes = new Uint8Array(archive.slice());
  bytes[Math.floor(bytes.length / 2)] ^= 1;
  for (const broken of [bytes.buffer, archive.slice(0, -1), new ArrayBuffer(0), new TextEncoder().encode('x'.repeat(400)).buffer]) assert.throws(() => unpackTrial(broken), { code: 'INVALID' });
  const other = async data => zip([['trial.json', JSON.stringify(data)]]).arrayBuffer();
  const base = { format: 'hursurh.trial', version: 1, readings: [], labs: [] };
  assert.deepEqual(unpackTrial(await other(base)).readings, []);
  await assert.rejects(async () => unpackTrial(await other({ ...base, version: 2 })), { code: 'VERSION' });
  await assert.rejects(async () => unpackTrial(await other({ ...base, readings: rows })), { code: 'INVALID' }, 'photos are missing');
  await assert.rejects(async () => unpackTrial(await other({ ...base, labs: [{ ...lab, ph: 99 }] })), { code: 'INVALID' });
});

test('the ZIP file follows the format that other programs read', async () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const files = unzip(await zip([['а.txt', 'Сайн уу'], ['b/empty', '']], new Date(2027, 3, 2, 10, 20, 30)).arrayBuffer());
  assert.deepEqual([...files].map(([name, bytes]) => [name, new TextDecoder().decode(bytes)]), [['а.txt', 'Сайн уу'], ['b/empty', '']]);
});
