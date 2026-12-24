// Walks through the app's main screens by itself. The Android and iOS jobs of .github/workflows/app.yml
// add this file to their test builds. It never goes into a store build.
//
// At each stop it writes a name to tour.txt and waits until the job has taken a picture and deleted
// the file. At the end the file says "done" with the screen's measures, or "failed" and why.
import { dayKey } from '/src/data.js';
import { applyHomeCommand, emptyHome, restoreHome } from '/src/home-store.js';
import { labFromLinear } from '/src/card-reader.js';
import { BIOSCAN_KIT } from '/src/kits.js';
import { aboutPhone } from '/src/native.js';

const { Filesystem } = window.Capacitor.Plugins;
const note = { path: 'tour.txt', directory: 'DATA', encoding: 'utf8' };
const sleep = ms => new Promise(done => setTimeout(done, ms));
const tell = data => Filesystem.writeFile({ ...note, data });

async function until(check, what, seconds = 45) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(150)) {
    const value = await check();
    if (value) return value;
  }
  throw new Error('waited for ' + what);
}
const find = selector => until(() => document.querySelector(selector), selector);
async function press(selector) {
  (await find(selector)).click();
  await sleep(500);
}
// Nothing may be wider than the screen, and no button may lie under the clock or the home bar.
function measure(name) {
  const probe = document.createElement('i');
  probe.style.cssText = 'position:fixed;top:env(safe-area-inset-top);bottom:env(safe-area-inset-bottom);visibility:hidden';
  document.body.append(probe);
  const { top, bottom } = probe.getBoundingClientRect();
  probe.remove();
  const wide = document.documentElement.scrollWidth - innerWidth;
  if (wide > 0) throw new Error(`${name} is ${wide}px wider than the screen`);
  const controls = document.querySelector('dialog[open]')
    ? 'dialog[open] :is(.wf-head, .wf-footer, .hh-dialog-head, .hh-dialog-foot) button'
    : '.mast a, .mast summary, .hh-top button, .hh-nav button, .topbar button, .topbar a';
  const boxes = [...document.querySelectorAll(controls)].map(item => item.getBoundingClientRect()).filter(box => box.height);
  if (!boxes.length) throw new Error(name + ' has no buttons to measure');
  const covered = boxes.filter(box => box.top < top - 1 || box.bottom > bottom + 1);
  if (covered.length) throw new Error(`${name}: ${covered.length} buttons outside ${Math.round(top)} to ${Math.round(bottom)}, the first at ${Math.round(covered[0].top)} to ${Math.round(covered[0].bottom)}`);
  return `screen ${innerWidth} × ${innerHeight}, free from ${Math.round(top)} to ${Math.round(bottom)}`;
}
async function picture(name) {
  document.activeElement?.blur();
  await sleep(700);
  const size = measure(name);
  await tell(name);
  await until(() => Filesystem.readFile(note).then(() => false, () => true), 'the picture ' + name, 60);
  return size;
}

// Seven weeks of a household, made with the app's own rules on the days they belong to.
async function exampleHome() {
  let state = emptyHome();
  const add = (daysAgo, time, command) => {
    state = applyHomeCommand(state, { id: crypto.randomUUID(), ...command }, new Date(`${dayKey(-daysAgo)}T${time}:00+08:00`));
  };
  add(67, '15:10', { type: 'emptying', date: dayKey(-67) });
  add(53, '10:20', { type: 'condition', smell: 'strong', fill: 'medium' });
  add(46, '09:12', { type: 'plan', product: 'Био шахмал', dose: 2, unit: 'ширхэг', intervalDays: 7, nextDue: dayKey(-46), stock: 30 });
  for (const daysAgo of [46, 39, 32, 25, 18, 11, 4]) {
    add(daysAgo, '09:40', { type: 'use', planId: state.plan.id, due: state.plan.nextDue });
    if (daysAgo === 32) add(daysAgo, '09:45', { type: 'condition', smell: 'medium', fill: 'medium' });
  }
  const linear = v => v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4;
  const results = Object.entries({ ammonium: 2, nitrate: 2, ph: 3 }).map(([key, step]) => {
    const { rgb } = BIOSCAN_KIT.analytes.find(item => item.key === key).steps[step - 1];
    return { key, position: step - 1, step, lab: labFromLinear(rgb.map(linear)) };
  });
  add(4, '10:05', { type: 'test', status: 'unread', method: 'camera', kit: BIOSCAN_KIT.name, note: 'Жишээ', scan: { card: BIOSCAN_KIT.id, calibrated: false, results } });
  add(1, '18:05', { type: 'condition', smell: 'low', fill: 'low' });
  await restoreHome(state);
  return state.events.length;
}

const pages = {
  async index() {
    await find('.role.family');
    await picture('1-start');
    location.href = '/household.html';
  },
  async household() {
    if (!localStorage.tour) {
      localStorage.tour = await exampleHome();
      location.reload();
      return;
    }
    await find('.hh-plan-dose');
    await picture('2-home');
    await press('[data-hh="scan"]');
    await press('[data-scan="sample"]');
    const read = await until(() => {
      const rows = [...document.querySelectorAll('.bioscan-metric-num')];
      return rows.length && rows.map(row => parseInt(row.textContent)).join();
    }, 'the sample card');
    if (read !== '3,2,4') throw new Error('the sample card was read as ' + read + ' instead of 3,2,4');
    await sleep(600);
    await picture('3-result');
    await press('dialog [data-wf="cancel"]');
    await press('[data-page="supplies"]');
    await picture('4-plan');
    await press('[data-page="journal"]');
    await picture('5-journal');
    await press('.hh-event-open');
    measure('a record');
    await press('dialog [data-dialog-close]');
    const { version, model } = await aboutPhone();
    if (!version || !model) throw new Error(`the phone answered version "${version}", model "${model}"`);
    await press('[data-hh="signin"]');
    await picture('8-sign-in');
    await press('dialog [data-wf="cancel"]');
    const copy = JSON.parse((await Filesystem.readFile({ ...note, path: 'household.json' })).data);
    if (copy.events.length !== Number(localStorage.tour)) throw new Error('the copy of the records is not complete');
    localStorage.setItem('terrasense-local-mode', 'demo');
    location.href = '/admin.html';
  },
  async admin() {
    await find('[data-action]');
    await sleep(1500);
    await picture('6-dashboard');
    location.hash = 'map';
    await sleep(2500);
    await tell('done: ' + await picture('7-map'));
  },
};
const page = location.pathname.replace(/^\/|\.html$/g, '') || 'index';
pages[page]?.().catch(error => tell('failed: ' + error.message));
