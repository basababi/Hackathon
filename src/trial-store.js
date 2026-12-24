// The BioScan trial: card photos with the conditions they were taken in, and the laboratory's result for the
// same sample. Everything stays on this device until an admin hands the archive over.
import { BIOSCAN_KIT } from './kits.js';
import { calendarDay, fieldDateTime } from './schedule.js';
import { allowedFields, validTimestamp } from './schema.js';
import { unzip, zip } from './zip.js';

const databaseName = 'hursurh-trial-v1';
const format = 'hursurh.trial';
export const archiveLimit = 400 * 1024 * 1024;
export const lights = {
  shade: 'Өдрийн гэрэл, сүүдэрт', sun: 'Нарны шууд тусгал', cloud: 'Бүрхэг өдөр',
  cold: 'Цагаан чийдэн', warm: 'Шар чийдэн', flash: 'Утасны флаш'
};
export const units = ['мг/кг', 'мг/л'];
const analytes = BIOSCAN_KIT.analytes.map(item => item.key);
const states = ['read', 'empty', 'uneven', 'outside', 'unsteady'];
const round = value => Math.round(value * 1000) / 1000;

const problem = (code, message) => Object.assign(new Error(message), { code });
const text = (value, max, required = false) => typeof value === 'string' && value.length <= max && (!required || value.trim().length > 0);
const amount = (value, max) => value === null || (Number.isFinite(value) && value >= 0 && value <= max);

/** What is kept of one photo. An unread card is kept too, because it shows what the reader cannot do yet. */
export function trialReading({ id, sample, phone, system, app, light, print, note }, { method, reading }, now = new Date()) {
  return {
    id, sample: sample.trim(), at: now.toISOString(), phone: phone.trim(), system, app, light, print: print.trim(), note: note.trim(),
    method, card: BIOSCAN_KIT.id, issue: reading.issue, frames: reading.frames ?? 1,
    fit: Number.isFinite(reading.quality.fit) ? round(reading.quality.fit) : null,
    // A colour that is not on the printed scale is just what the new scale has to learn from.
    results: reading.results.map(({ key, state, position, step, lab }) =>
      ({ key, state, lab, ...(position === undefined ? {} : { position: round(position), step }) }))
  };
}

export const validReading = row => allowedFields(row, ['id', 'sample', 'at', 'phone', 'system', 'app', 'light', 'print', 'note', 'method', 'card', 'issue', 'frames', 'fit', 'results']) &&
  /^[\da-f-]{36}$/.test(row.id) && text(row.sample, 40, true) && validTimestamp(row.at) && text(row.phone, 80, true) && text(row.system, 300) && text(row.app, 40) &&
  Object.hasOwn(lights, row.light) && text(row.print, 80) && text(row.note, 500) && ['camera', 'upload'].includes(row.method) && text(row.card, 20, true) &&
  (row.issue === null || text(row.issue, 20, true)) && Number.isInteger(row.frames) && row.frames > 0 && row.frames < 100 && (row.fit === null || Number.isFinite(row.fit)) &&
  Array.isArray(row.results) && row.results.length <= analytes.length && row.results.every(item => allowedFields(item, ['key', 'state', 'position', 'step', 'lab']) &&
    analytes.includes(item.key) && states.includes(item.state) && Array.isArray(item.lab) && item.lab.length === 3 && item.lab.every(Number.isFinite) &&
    (item.position === undefined || (Number.isFinite(item.position) && Number.isInteger(item.step))));

export const validLab = row => allowedFields(row, ['sample', 'at', 'ammonium', 'nitrate', 'ph', 'unit', 'place', 'date']) &&
  text(row.sample, 40, true) && validTimestamp(row.at) && amount(row.ammonium, 1e6) && amount(row.nitrate, 1e6) && amount(row.ph, 14) &&
  units.includes(row.unit) && text(row.place, 120) && (row.date === '' || calendarDay(row.date));

/** One line per sample, the newest first. */
export function samplesOf({ readings, labs }) {
  const samples = new Map();
  const open = name => samples.get(name) ?? samples.set(name, { sample: name, readings: [], lab: null, at: '' }).get(name);
  for (const row of readings) open(row.sample).readings.push(row);
  for (const row of labs) open(row.sample).lab = row;
  for (const item of samples.values()) {
    item.readings.sort((a, b) => b.at.localeCompare(a.at));
    item.at = [item.readings[0]?.at, item.lab?.at].filter(Boolean).sort().at(-1);
  }
  return [...samples.values()].sort((a, b) => b.at.localeCompare(a.at));
}

export const photoName = row => `photos/${row.sample.replace(/[^\p{L}\p{N}_-]/gu, '_')}-${row.id.slice(0, 8)}.jpg`;

/** The table for the laboratory comparison: one row per photo, with the sample's laboratory result beside it. */
export function trialTable({ readings, labs }) {
  const results = new Map(labs.map(row => [row.sample, row]));
  const names = BIOSCAN_KIT.analytes.map(item => item.short);
  return [
    ['Сорьц', 'Огноо, цаг (Улаанбаатар)', 'Утас', 'Систем', 'Апп', 'Гэрэл', 'Картын хэвлэл', 'Арга', 'Карт', 'Уншилт', 'Өнгөний засварын зөрүү', 'Зургийн тоо',
      ...names.flatMap(name => [`${name}: төлөв`, `${name}: шатлалын байрлал (0-ээс)`, `${name}: шатлал`, `${name}: L*`, `${name}: a*`, `${name}: b*`]),
      'Лаб: аммони', 'Лаб: нитрат', 'Лаб: нэгж', 'Лаб: pH', 'Лаборатори', 'Лаб: огноо', 'Тэмдэглэл', 'Зураг'],
    ...[...readings].sort((a, b) => a.sample.localeCompare(b.sample, 'mn', { numeric: true }) || a.at.localeCompare(b.at)).map(row => {
      const lab = results.get(row.sample);
      return [row.sample, fieldDateTime(new Date(row.at)).replace('T', ' '), row.phone, row.system, row.app, lights[row.light], row.print,
        row.method === 'camera' ? 'Камер' : 'Зураг', row.card, row.issue ?? 'ok', row.fit, row.frames,
        ...analytes.flatMap(key => {
          const item = row.results.find(result => result.key === key);
          return [item?.state ?? '', item?.position ?? '', item?.step ?? '', ...(item?.lab ?? ['', '', ''])];
        }),
        lab?.ammonium ?? '', lab?.nitrate ?? '', lab ? lab.unit : '', lab?.ph ?? '', lab?.place ?? '', lab?.date ?? '', row.note, photoName(row)];
    })
  ];
}

/** `photos` maps a reading's number to its picture. `csv` turns rows into the text of a table file. */
export function packTrial({ readings, labs }, photos, csv, now = new Date()) {
  return zip([
    ['trial.csv', csv(trialTable({ readings, labs }))],
    ['trial.json', JSON.stringify({ format, version: 1, exportedAt: now.toISOString(), readings, labs })],
    ...readings.map(row => [photoName(row), photos.get(row.id)])
  ], now);
}

export function unpackTrial(buffer) {
  const wrong = problem('INVALID', 'Файл эвдэрсэн эсвэл өөр програмаар өөрчлөгдсөн байна. Туршилтын ZIP файлыг задлалгүй сонгоно уу.');
  let files, data;
  try {
    files = unzip(buffer);
    data = JSON.parse(new TextDecoder().decode(files.get('trial.json')));
  } catch { throw wrong; }
  if (data?.format !== format) throw wrong;
  if (data.version !== 1) throw problem('VERSION', 'Энэ файлыг нээхийн тулд аппаа шинэчилнэ үү.');
  if (!Array.isArray(data.readings) || !Array.isArray(data.labs) || !data.readings.every(validReading) || !data.labs.every(validLab)) throw wrong;
  const photos = new Map(data.readings.map(row => [row.id, files.get(photoName(row))?.buffer]));
  if ([...photos.values()].some(photo => !photo)) throw wrong;
  return { readings: data.readings, labs: data.labs, photos };
}

let opened;
function database() {
  return opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('readings', { keyPath: 'id' });
      request.result.createObjectStore('photos'); // The number of the reading -> JPEG
      request.result.createObjectStore('labs', { keyPath: 'sample' });
    };
    request.onsuccess = () => {
      request.result.onclose = request.result.onversionchange = () => { opened = undefined; };
      resolve(request.result);
    };
    request.onerror = () => { opened = undefined; reject(request.error); };
  });
}
async function transaction(mode, work) {
  const failed = problem('STORAGE', 'Туршилтын бүртгэлийг хадгалж чадсангүй. Төхөөрөмжийн сул зайг шалгана уу.');
  const db = await database().catch(() => { throw failed; });
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['readings', 'labs', 'photos'], mode);
    const result = work(tx.objectStore('readings'), tx.objectStore('labs'), tx.objectStore('photos'));
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failed);
  });
}

export async function readTrial() {
  const found = {};
  await transaction('readonly', (readings, labs) => {
    readings.getAll().onsuccess = event => { found.readings = event.target.result; };
    labs.getAll().onsuccess = event => { found.labs = event.target.result; };
  });
  return found;
}
/** Resolves to a Map from the number of a reading to its picture. */
export async function readPhotos(ids) {
  const found = new Map();
  await transaction('readonly', (readings, labs, photos) => {
    for (const id of ids) photos.get(id).onsuccess = event => found.set(id, event.target.result);
  });
  return found;
}
export function addReading(row, photo) {
  if (!validReading(row)) throw problem('INPUT', 'Сорьцын дугаар, утас, гэрлийн нөхцөлөө шалгана уу.');
  // The browser may clear unprotected storage when the device is full. Asking costs nothing.
  navigator.storage?.persist?.().catch(() => {});
  return transaction('readwrite', (readings, labs, photos) => { readings.put(row); photos.put(photo, row.id); });
}
export function saveLab(row) {
  if (!validLab(row)) throw problem('INPUT', 'Лабораторийн дүнгийн утга, огноог шалгана уу. pH 0–14 байна.');
  if (row.ammonium === null && row.nitrate === null && row.ph === null) throw problem('INPUT', 'Дор хаяж нэг дүн оруулна уу.');
  return transaction('readwrite', (readings, labs) => { labs.put(row); });
}
/** Deletes the given photos. With `sample` its laboratory result goes too. */
export const removeTrial = (ids, sample) => transaction('readwrite', (readings, labs, photos) => {
  for (const id of ids) { readings.delete(id); photos.delete(id); }
  if (sample !== undefined) labs.delete(sample);
});

/** Adds what another device collected. Of two laboratory results for one sample the later one stays. */
export async function joinTrial(incoming) {
  const done = { readings: 0, labs: 0 };
  await transaction('readwrite', (readings, labs, photos) => {
    for (const row of incoming.readings) readings.getKey(row.id).onsuccess = event => {
      if (event.target.result !== undefined) return;
      readings.put(row);
      photos.put(incoming.photos.get(row.id), row.id);
      done.readings++;
    };
    for (const row of incoming.labs) labs.get(row.sample).onsuccess = event => {
      if (!event.target.result || event.target.result.at < row.at) { labs.put(row); done.labs++; }
    };
  });
  return done;
}
