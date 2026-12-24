// Builds dist-app/, the web files that Capacitor packs into the Android and iOS apps.
// The website keeps its own build in scripts/build.mjs.
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { contactEmail } from '../src/contact.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'dist-app');
const unused = ['pad-photo-guide-mn.svg', 'pad-photo-guide-mn.png', 'icon-192.png', 'icon-512.png', 'bioscan-card.svg'];

// Phones keep web views of very different ages. This is the newest function the app cannot work without
// (Chrome 98, iOS 15.4), and an older web view would otherwise show an empty page.
const ageCheck = `if (!window.structuredClone) location.replace('/old-phone.html')`;

/** The website's Content-Security-Policy, for pages that come from the phone itself. */
async function policy(api) {
  const [{ headers }] = JSON.parse(await readFile(path.join(root, 'vercel.json'), 'utf8')).headers;
  const { value } = headers.find(({ key }) => key === 'Content-Security-Policy');
  const hash = createHash('sha256').update(ageCheck).digest('base64');
  return value
    .replace(/; frame-ancestors [^;]+/, '') // Only a header can carry this one.
    .replaceAll("'self'", "'self' capacitor://localhost")
    .replace(/script-src [^;]+/, `$& 'sha256-${hash}'`) + (api ? `; connect-src 'self' capacitor://localhost ${api}` : '');
}

/** Accounts live on the website's server, so the app needs its full address. Without one the app has no accounts. */
export function teamApi(value) {
  if (!value) return '';
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.origin !== value) throw new Error('APP_API_URL must look like https://example.com, with no path.');
  return url.origin;
}

function change(text, from, to, count) {
  if (text.split(from).length - 1 !== count) throw new Error(`Expected ${count} × ${from}`);
  return text.replaceAll(from, to);
}

export async function buildApp(api = '', folder = output) {
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  await cp(path.join(root, 'src'), path.join(folder, 'src'), { recursive: true });
  await cp(path.join(root, 'assets'), path.join(folder, 'assets'), { recursive: true, filter: file => !unused.includes(path.basename(file)) });
  const rules = await policy(api);
  for (const name of ['index.html', 'admin.html', 'household.html', 'privacy.html']) {
    let page = await readFile(path.join(root, name), 'utf8');
    page = page.replace(/^ *<link rel="(?:manifest|apple-touch-icon)".*\r?\n/gm, '');
    page = change(page, '<meta charset="utf-8">', `<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="${rules}">\n  <script>${ageCheck}</script>`, 1);
    if (api) page = change(page, '<meta charset="utf-8">', `<meta charset="utf-8">\n  <meta name="hursurh-api" content="${api}">`, 1);
    if (name === 'index.html') {
      page = change(page, 'href="/household"', 'href="/household.html"', 1);
      page = change(page, 'href="/admin"', 'href="/admin.html"', 1);
      if (!api) page = page.replace(/ <span class="sign-in">.*?<\/span>/, '');
    }
    page = page.replaceAll('href="/household#signin"', 'href="/household.html#signin"');
    await writeFile(path.join(folder, name), page);
  }
  await cp(path.join(root, 'old-phone.html'), path.join(folder, 'old-phone.html'));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const api = teamApi(process.env.APP_API_URL);
  await buildApp(api);
  console.log(`dist-app/ is ready. ${api ? 'Accounts: ' + api : 'APP_API_URL is not set, so this app has no accounts and no team records.'}`);
  if (!contactEmail) console.warn('src/contact.js has no address yet, so «Асуудал мэдээлэх» stays hidden. A store build needs one.');
}
