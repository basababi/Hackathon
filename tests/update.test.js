import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './server.js';

const storage = new Map();
globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
globalThis.location = { pathname: '/household.html', hash: '' };
const { askedLately, rememberAsked } = await import('../src/update.js');
const { rememberError, savedErrors } = await import('../src/errors.js');
const { contactEmail } = await import('../src/contact.js');
const { letterLink } = await import('../src/report.js');

const versions = { ANDROID_LATEST: '1.10', ANDROID_MINIMUM: '1.2', IOS_LATEST: '1.3', IOS_MINIMUM: '', IOS_STORE_URL: 'https://apps.apple.com/app/id1' };
const phone = app => ({ headers: { Origin: 'https://localhost', ...(app ? { 'X-App': app } : {}) } });

test('each phone is told only about its own store, and nobody without the settings', async t => {
  const server = await startServer(t, versions);
  const ask = async app => (await server.ask('app', phone(app))).body;
  const play = 'https://play.google.com/store/apps/details?id=mn.hursurh.app';
  assert.deepEqual(await ask('android/1.0'), { update: 'required', latest: '1.10', store: play });
  assert.deepEqual(await ask('android/1.2'), { update: 'available', latest: '1.10', store: play });
  assert.deepEqual(await ask('android/1.9.9'), { update: 'available', latest: '1.10', store: play });
  for (const app of ['android/1.10', 'android/1.10.0', 'android/2', 'ios/1.3', undefined, 'windows/1', 'android/x', 'android/1.0;rm']) {
    assert.deepEqual(await ask(app), { update: '' }, String(app));
  }
  assert.deepEqual(await ask('ios/1.0'), { update: 'available', latest: '1.3', store: versions.IOS_STORE_URL });
  Object.assign(process.env, { ANDROID_LATEST: 'soon', ANDROID_MINIMUM: '' });
  assert.deepEqual(await ask('android/1.0'), { update: '' }, 'a mistyped setting stops nobody');
});

test('an app that is too old keeps its records, but can still sign out and delete the account', async t => {
  const server = await startServer(t, versions);
  const { token } = await server.signIn('owner@example.test');
  const old = phone('android/1.1');
  for (const path of ['home', 'team', 'workspace']) {
    const { status, body, headers } = await server.ask(path, { token, ...old });
    assert.deepEqual([status, body.code], [426, 'UPDATE'], path);
    assert.equal(headers.get('access-control-allow-origin'), 'https://localhost', 'the app can read the answer');
    assert.equal((await server.ask(path, { token, ...phone('android/1.2') })).status, 200, path);
  }
  assert.equal((await server.ask('account', { token, ...old })).status, 200);
  assert.equal((await server.ask('account', { token, method: 'DELETE', ...old })).status, 200);
  const early = await server.ask('home', { method: 'OPTIONS', ...old });
  assert.match(early.headers.get('access-control-allow-headers'), /X-App/);
});

test('someone who chose later is asked again after a week or for a newer version', () => {
  const now = Date.parse('2027-04-01T00:00:00Z'), day = 86400000;
  assert.equal(askedLately('1.3', now), false);
  rememberAsked('1.3', now);
  assert.deepEqual([askedLately('1.3', now + 6 * day), askedLately('1.3', now + 7 * day), askedLately('1.4', now + day)], [true, false, false]);
  storage.set('hursurh-update-asked', 'broken');
  assert.equal(askedLately('1.3', now), false);
});

test('the phone remembers only the last three errors, shortened', () => {
  rememberError(new Error('нэг'));
  rememberError('ResizeObserver loop limit exceeded');
  rememberError(undefined);
  for (const text of ['хоёр', 'гурав', 'x'.repeat(900)]) rememberError(text);
  const rows = savedErrors();
  assert.deepEqual(rows.map(row => row.text.slice(0, 5)), ['xxxxx', 'гурав', 'хоёр']);
  assert.equal(rows[0].text.length, 220);
  assert.equal(rows[0].page, '/household.html');
});

test('the letter goes to one plain address, and its text cannot add another', () => {
  assert.match(contactEmail, /^$|^[^\s@<>?&]+@[\w-]+(\.[\w-]+)+$/);
  const link = letterLink('Сайн уу & bcc=x@example.test?cc=y@example.test');
  assert.deepEqual([...new URL(link).searchParams.keys()], ['subject', 'body']);
});
