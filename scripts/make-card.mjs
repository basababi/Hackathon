// Draws the printable card and the in-app sample from src/kits.js, so the printed positions
// and colours always match what the reader expects. Run after every change to the kit.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BIOSCAN_KIT, CARD, MARKERS, cardShapes } from '../src/kits.js';

const color = rgb => '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('');
const text = (x, y, size, content, { weight = 400, fill = '#43584d', anchor = 'start' } = {}) =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${content}</text>`;
const stepNames = {
  4: ['1 · Бага', '2 · Дунд', '3 · Өндөр', '4 · Маш өндөр'],
  5: ['Хүчиллэг', '', 'Саармаг', '', 'Шүлтлэг'],
};

function card(kit, pads, title) {
  const rows = kit.analytes.map(({ window: { x, y }, steps, chem }) => [
    text(150, y - 78, 22, chem, { weight: 700, fill: '#1f3b31' }),
    `<rect x="${x - 66}" y="${y - 66}" width="132" height="132" rx="12" fill="none" stroke="#7d9488" stroke-width="3" stroke-dasharray="10 8"/>`,
    ...steps.map((step, i) => text(step.x, y + 78, 16, stepNames[steps.length][i], { anchor: 'middle' })),
  ].join('\n  '));
  const shapes = cardShapes(kit, pads).map(({ x, y, w, h, rgb }) =>
    `<rect x="${(x - w / 2).toFixed(1)}" y="${(y - h / 2).toFixed(1)}" width="${w}" height="${h}" fill="${color(rgb)}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 ${CARD.width} ${CARD.height}" role="img" aria-label="${title}" font-family="Arial, sans-serif">
  <rect width="${CARD.width}" height="${CARD.height}" fill="#ffffff"/>
  <rect x="${MARKERS[0].x - 13}" y="${MARKERS[0].y - 25}" width="832" height="1270" rx="34" fill="none" stroke="#dce5dc" stroke-width="4"/>
  ${text(500, 128, 24, 'ХӨРСӨРХ · BIOHEAL', { weight: 700, fill: '#24705a', anchor: 'middle' })}
  ${text(500, 186, 46, title, { weight: 700, fill: '#1f3b31', anchor: 'middle' })}
  ${rows.join('\n  ')}
  ${shapes.join('\n  ')}
  ${text(160, 1085, 21, 'Ашиглах', { weight: 700, fill: '#1f3b31' })}
  ${text(160, 1121, 18, '1. Картыг өнгөт принтерээр цагаан, гялгар биш цаасан дээр хэвлэнэ.')}
  ${text(160, 1153, 18, '2. Урвалд орсон тестийн цаасаа хар тэмдгийг бүтэн далдалж тавина.')}
  ${text(160, 1185, 18, '3. Сүүдэр, гялбаагүй газар дөрвөн өнгөт буланг бүтэн багтааж уншуулна.')}
  ${text(500, 1262, 16, `${kit.id} · Урьдчилсан хувилбар`, { weight: 700, fill: '#825112', anchor: 'middle' })}
  ${text(500, 1288, 16, 'Өнгөний шатлал лабораторийн дүнтэй хараахан тулгагдаагүй.', { fill: '#825112', anchor: 'middle' })}
</svg>
`;
}

const sample = Object.fromEntries(BIOSCAN_KIT.analytes.map(({ key, steps }) => [key, steps[{ ammonium: 2, nitrate: 1, ph: 3 }[key]].rgb]));
const printed = card(BIOSCAN_KIT, {}, 'BioScan карт');
await writeFile(new URL('../assets/bioscan-card.svg', import.meta.url), printed);
await writeFile(new URL('../assets/bioscan-card-sample.svg', import.meta.url), card(BIOSCAN_KIT, sample, 'BioScan жишээ карт'));

// Phones print and share PDF files, not SVG. Chrome keeps the shapes as vectors and embeds the font.
const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find(file => file && existsSync(file));
if (!chrome) throw new Error('assets/bioscan-card.pdf was not updated. Install Chrome or set CHROME_PATH, then run this again.');
const folder = await mkdtemp(path.join(tmpdir(), 'bioscan-'));
try {
  const page = path.join(folder, 'card.html');
  await writeFile(page, `<!doctype html><meta charset="utf-8"><title>BioScan карт</title><style>@page{size:A4;margin:0}body{margin:0}svg{display:block;width:210mm;height:296.9mm}</style>${printed}`);
  execFileSync(chrome, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--user-data-dir=${path.join(folder, 'profile')}`,
    `--print-to-pdf=${fileURLToPath(new URL('../assets/bioscan-card.pdf', import.meta.url))}`, pathToFileURL(page).href], { stdio: 'ignore', timeout: 60000 });
} finally { await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
console.log('assets/bioscan-card.svg, assets/bioscan-card.pdf, assets/bioscan-card-sample.svg');
