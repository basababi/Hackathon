import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// A stand-in for the Capacitor bridge, installed before the app's modules load.
const files = new Map(), storage = new Map(), listeners = {}, calls = [];
let waiting = [], permission = 'prompt', answer = 'granted', shareError = null, saveError = null, scheduleError = null;
globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
globalThis.document = {
  querySelector: () => null, querySelectorAll: () => [], dispatchEvent: () => true,
  documentElement: { classList: { add() {} } }, body: { classList: { contains: () => true } },
};
globalThis.getComputedStyle = () => ({ height: '24px' });
globalThis.addEventListener = () => {};
globalThis.location = { pathname: '/household.html', hash: '', replace: url => calls.push('open ' + url), assign: url => calls.push('open ' + url) };
globalThis.FileReader = class {
  async readAsDataURL(blob) { this.result = 'data:;base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64'); this.onload(); }
};
globalThis.Capacitor = {
  isNativePlatform: () => true, getPlatform: () => 'android',
  Plugins: {
    App: { getInfo: async () => ({ version: '1.4', build: '9' }), addListener: (name, run) => { listeners[name] = run; }, minimizeApp: () => calls.push('minimize') },
    Device: { getInfo: async () => ({ manufacturer: 'samsung', model: 'SM-A155F', operatingSystem: 'android', osVersion: '15', webViewVersion: '131' }) },
    SystemBars: { setStyle() {} },
    Filesystem: {
      async writeFile({ path, directory, data, encoding }) { files.set(directory + '/' + path, encoding ? data : Buffer.from(data, 'base64').toString()); return { uri: 'file:///' + path }; },
      async appendFile({ path, directory, data }) { files.set(directory + '/' + path, files.get(directory + '/' + path) + Buffer.from(data, 'base64').toString('latin1')); calls.push('part'); },
      async readFile({ path, directory }) { if (!files.has(directory + '/' + path)) throw new Error('missing'); return { data: files.get(directory + '/' + path) }; },
    },
    SaveFile: { async save({ name, type }) { if (saveError) throw Object.assign(new Error(saveError), { code: saveError }); calls.push(`save ${name} ${type}`); } },
    Share: { async share(options) { if (shareError) throw new Error(shareError); calls.push('share ' + options.files[0]); } },
    LocalNotifications: {
      addListener: (name, run) => { listeners[name] = run; },
      checkPermissions: async () => ({ display: permission }),
      requestPermissions: async () => ({ display: permission = answer }),
      createChannel: async () => {},
      getPending: async () => ({ notifications: waiting.map(({ id }) => ({ id })) }),
      cancel: async ({ notifications }) => { waiting = waiting.filter(row => !notifications.some(({ id }) => id === row.id)); },
      schedule: async ({ notifications }) => { if (scheduleError) throw new Error(scheduleError); waiting.push(...notifications); },
    },
  },
};
// Loaded after the stand-in, because these modules look for the bridge as they load.
const native = await import('../src/native.js');
const { plannedNotices, remindersOn, scopes, switchReminders, syncReminders } = await import('../src/reminders.js');
const plan = due => ({ due, product: 'Био шахмал', dose: 2, unit: 'ширхэг' });

test('notices ring at 09:00 in Ulaanbaatar, nearest first, never in the past', () => {
  const now = new Date('2027-04-02T00:30:00Z');
  const rows = [{ ...plan('2027-04-09'), place: 'Чингэлтэй 7' }, plan('2027-04-01'), plan('2027-04-02'), { ...plan('2027-04-03'), done: true }];
  const notices = plannedNotices('field', rows, now);
  assert.deepEqual(notices.map(row => row.schedule.at.toISOString()), ['2027-04-02T01:00:00.000Z', '2027-04-09T01:00:00.000Z']);
  assert.equal(notices[1].body, '2 ширхэг · Чингэлтэй 7');
  // The plugin's default opens the exact-alarm settings page and schedules nothing until the person returns.
  assert.ok(notices.every(row => row.isExactNotification === false));
  assert.deepEqual(plannedNotices('field', rows, new Date('2027-04-02T01:00:00Z')).map(row => row.schedule.at.getUTCDate()), [9]);
});

test('both notice groups together stay under the iOS limit and use separate numbers', () => {
  const rows = Array.from({ length: 90 }, () => plan('2027-05-01'));
  const ids = Object.keys(scopes).flatMap(scope => plannedNotices(scope, rows, new Date('2027-04-01T00:00:00Z')).map(row => row.id));
  assert.ok(ids.length <= 64);
  assert.equal(new Set(ids).size, ids.length);
});

test('turning reminders on asks for permission, and a changed plan replaces its notice', async () => {
  await syncReminders('home', [plan('2099-01-01')]);
  assert.equal(waiting.length, 0);
  answer = 'denied';
  await assert.rejects(switchReminders('home', true, [plan('2099-01-01')]), { code: 'PERMISSION' });
  assert.equal(remindersOn('home'), false);
  answer = 'granted';
  scheduleError = 'no alarm manager';
  await assert.rejects(switchReminders('home', true, [plan('2099-01-01')]), { code: 'SCHEDULE' });
  assert.equal(remindersOn('home'), false);
  scheduleError = null;
  waiting = [{ id: 1001 }];
  await switchReminders('home', true, [plan('2099-01-01')]);
  assert.equal(waiting.length, 2);
  await syncReminders('home', [plan('2099-02-01')]);
  assert.deepEqual(waiting.map(row => row.id), [1001, 1]);
  assert.equal(waiting[1].schedule.at.toISOString(), '2099-02-01T01:00:00.000Z');
  await switchReminders('home', false, [plan('2099-02-01')]);
  assert.deepEqual(waiting, [{ id: 1001 }]);
});

test('files leave the app unchanged and cancelling is not an error', async () => {
  calls.length = 0;
  assert.equal(await native.shareFile('тест.csv', '\uFEFF"Өргөрөг"', 'text/csv'), 'хуваалцлаа');
  assert.equal(files.get('CACHE/тест.csv'), '\uFEFF"Өргөрөг"');
  assert.equal(await native.saveFile('a.json', '{}', 'application/json;charset=utf-8'), 'хадгаллаа');
  assert.deepEqual(calls, ['share file:///тест.csv', 'save a.json application/json']);
  saveError = 'CANCELED';
  assert.equal(await native.saveFile('a.json', '{}', 'application/json'), '');
  saveError = 'UNAVAILABLE';
  assert.equal(await native.saveFile('a.json', '{}', 'application/json'), 'хуваалцлаа');
  saveError = 'WRITE';
  await assert.rejects(native.saveFile('a.json', '{}', 'application/json'), { code: 'FILE' });
  shareError = 'Share canceled';
  assert.equal(await native.shareFile('a.json', '{}', 'application/json'), '');
  shareError = 'No space left';
  await assert.rejects(native.shareFile('a.json', '{}', 'application/json'), { code: 'FILE' });
  shareError = saveError = null;
});

test('a large file reaches the phone in parts that join without a gap', async () => {
  calls.length = 0;
  const text = Array.from({ length: 400000 }, (_, i) => String(i % 1000).padStart(10, '.')).join('');
  await native.shareFile('photos.zip', text, 'application/zip');
  assert.equal(files.get('CACHE/photos.zip'), text);
  assert.deepEqual(calls, ['part', 'part', 'share file:///photos.zip']);
});

test('the app says which version it is on every call, and which phone it runs on', async t => {
  assert.deepEqual(await native.aboutPhone(), { platform: 'android', version: '1.4', model: 'samsung SM-A155F', system: 'android 15 web view 131' });
  const { call } = await import('../src/session.js');
  t.mock.method(globalThis, 'fetch', async (url, { headers }) => { assert.equal(headers['X-App'], 'android/1.4'); return Response.json({ ok: 1 }); });
  assert.deepEqual(await call('app'), { ok: 1 });
});

test('the second copy survives an interrupted write', async () => {
  await native.keepCopy('household', { revision: 7 });
  const check = value => { if (!value.revision) throw new Error('bad'); return value; };
  assert.deepEqual(await native.readCopy('household', check), { revision: 7 });
  files.set('DATA/household.json', '{"revis');
  assert.deepEqual(await native.readCopy('household', check), { revision: 7 });
  assert.equal(await native.readCopy('records', check), null);
});

test('a page checks once whether the copy fell behind the database', () => {
  assert.equal(native.copyIsOld('household', { revision: 6 }, { revision: 7 }), true);
  assert.equal(native.copyIsOld('household', { revision: 6 }, { revision: 7 }), false, 'every later save writes the copy itself');
  assert.equal(native.copyIsOld('records', { sites: [] }, { sites: [] }), false);
});

test('back closes the dialog, then the page, and only leaves from the start page', () => {
  const dialog = { dispatchEvent: () => true, close: () => calls.push('close') };
  calls.length = 0;
  document.querySelectorAll = () => [dialog];
  listeners.backButton();
  dialog.dispatchEvent = () => false;
  listeners.backButton();
  document.querySelectorAll = () => [];
  listeners.backButton();
  location.pathname = '/index.html';
  listeners.backButton();
  assert.deepEqual(calls, ['close', 'open /', 'minimize']);
});

test('a notice opens only the pages the app knows', () => {
  calls.length = 0;
  const tap = page => listeners.localNotificationActionPerformed({ notification: { extra: { page } } });
  tap('/admin.html#reminders');
  tap('https://example.com');
  assert.deepEqual(calls, ['open /admin.html#reminders']);
});

test('safe areas use values that are zero in a browser', async () => {
  for (const name of ['home', 'style', 'portal']) assert.match(await readFile(new URL(`../src/${name}.css`, import.meta.url), 'utf8'), /env\(safe-area-inset-top\)/);
});
