import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildApp, teamApi } from '../scripts/build-app.mjs';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('listing texts fit the store limits', async () => {
  const listing = await read('store/listing.md');
  const parts = [...listing.matchAll(/^\*\*(.+) \((\d+)\)\*\*\r?\n([\s\S]*?)(?=^\*\*.+\(\d+\)\*\*|^## |$(?![\s\S]))/gm)];
  assert.equal(parts.length, 10);
  for (const [, name, limit, text] of parts) {
    const length = [...text.trim()].length;
    assert.ok(length > 0 && length <= Number(limit), `${name}: ${length} > ${limit}`);
  }
});

test('the packed app has no dead links and no service worker', async t => {
  const output = await mkdtemp(path.join(tmpdir(), 'hursurh-app-'));
  t.after(() => rm(output, { recursive: true, force: true }));
  await buildApp('https://team.example', output);
  const pages = {};
  for (const name of ['index', 'admin', 'household', 'privacy']) pages[name] = await readFile(`${output}/${name}.html`, 'utf8');
  for (const [name, page] of Object.entries(pages)) {
    assert.match(page, /<meta name="hursurh-api" content="https:\/\/team\.example">/, name);
    for (const [, link] of page.matchAll(/(?:href|src)="(\/[^"]*)"/g)) {
      if (link !== '/') await access(output + link.split('#')[0]);
    }
    assert.ok(page.indexOf('/old-phone.html') < page.indexOf('type="module"'), name + ' checks the web view first');
    const [, rules] = page.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
    assert.match(rules, /connect-src 'self' capacitor:\/\/localhost https:\/\/team\.example$/);
    assert.doesNotMatch(rules, /script-src[^;]*unsafe|frame-ancestors/);
    for (const [, script] of page.matchAll(/<script>([^<]*)<\/script>/g)) {
      assert.ok(rules.includes(`'sha256-${createHash('sha256').update(script).digest('base64')}'`), name + ' allows its own inline script');
    }
  }
  assert.doesNotMatch(await readFile(output + '/old-phone.html', 'utf8'), /<script/);
  await assert.rejects(access(output + '/sw.js'));
  await buildApp('', output);
  assert.match(pages.index, /household\.html#signin/);
  assert.doesNotMatch(await readFile(output + '/index.html', 'utf8'), /hursurh-api|signin/, 'no accounts without a server');
});

test('the team API address must be a plain https origin', () => {
  assert.equal(teamApi(''), '');
  assert.equal(teamApi('https://a.example'), 'https://a.example');
  for (const value of ['http://a.example', 'https://a.example/', 'https://a.example/api', 'a.example']) assert.throws(() => teamApi(value));
});

test('the policy offers account deletion at the address given to Google Play', async () => {
  const policy = await read('privacy.html');
  assert.match(policy, /<h2 id="delete">/);
  assert.match(policy, /href="\/household#signin"/);
  for (const name of ['Vercel', 'Upstash', 'Brevo', 'OpenStreetMap']) assert.ok(policy.includes(name), name);
});

test('Android asks only for what the app uses, and both stores get a reason for each permission', async () => {
  const manifest = await read('android/app/src/main/AndroidManifest.xml');
  const asked = [...manifest.matchAll(/<uses-permission android:name="android\.permission\.(\w+)" \/>/g)].map(match => match[1]);
  assert.deepEqual(asked, ['INTERNET', 'CAMERA', 'ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION']);
  assert.match(manifest, /SCHEDULE_EXACT_ALARM" tools:node="remove"/);
  const plist = await read('ios/App/App/Info.plist');
  for (const key of ['NSCameraUsageDescription', 'NSLocationWhenInUseUsageDescription', 'NSLocationAlwaysAndWhenInUseUsageDescription']) assert.match(plist, new RegExp(`<key>${key}</key>\\s*<string>[^<]{30,}</string>`));
});
