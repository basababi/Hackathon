// The admin page of the BioScan trial: photos of the card with their conditions, and the laboratory's results.
import { openCardScan, stepText } from './card-scan.js';
import { displayDate, todayKey } from './data.js';
import { icon } from './icons.js';
import { BIOSCAN_KIT } from './kits.js';
import { aboutPhone, saveFile } from './native.js';
import { addReading, archiveLimit, joinTrial, lights, packTrial, readPhotos, readTrial, removeTrial, samplesOf, saveLab, trialReading, units, unpackTrial } from './trial-store.js';
import { csvText, empty, esc, measurementTime, modal, notify } from './ui.js';
import { openDialog } from './workflows.js';

const read = (key, other = '') => { try { return localStorage.getItem('hursurh-trial-' + key) ?? other; } catch { return other; } };
const write = (key, value) => { try { localStorage.setItem('hursurh-trial-' + key, value); } catch { /* It is asked for again next time. */ } };

export const trialOn = () => read('on') === 'yes';
/** Returns whether the page is shown now. What was collected stays either way. */
export function switchTrial() {
  write('on', trialOn() ? 'no' : 'yes');
  return trialOn();
}

const states = { empty: 'цаас алга', uneven: 'өнгө жигд биш', outside: 'шатлалд таарахгүй', unsteady: 'тогтворгүй' };
const issues = { missing: 'карт олдсонгүй', small: 'карт жижиг', blur: 'бүдэг', dark: 'харанхуй', bright: 'хэт гэрэлтэй', shadow: 'сүүдэртэй', color: 'өнгө таарахгүй' };
const readText = row => row.issue ? 'Уншигдаагүй · ' + (issues[row.issue] ?? row.issue)
  : row.results.map(item => `${BIOSCAN_KIT.analytes.find(({ key }) => key === item.key).short}: ${item.state === 'read' ? stepText(item) : states[item.state]}`).join(' · ');
const labText = ({ ammonium, nitrate, ph, unit }) => [ammonium !== null && `аммони ${ammonium} ${unit}`, nitrate !== null && `нитрат ${nitrate} ${unit}`, ph !== null && `pH ${ph}`].filter(Boolean).join(' · ');

let redraw = () => {};
let samples = [];

function table() {
  if (!samples.length) return empty('Уншилт хараахан алга. «Шинэ уншилт» дээр дарж эхний сорьцоо бүртгэнэ үү.');
  return `<div class="table-wrap"><table><thead><tr><th>Сорьц</th><th>Уншилт</th><th>Утас</th><th>Лабораторийн дүн</th><th>Сүүлд</th><th><span class="sr-only">Дэлгэрэнгүй</span></th></tr></thead><tbody>${samples.map(({ sample, readings, lab, at }, i) => `
    <tr data-sample="${i}"><td><strong>${esc(sample)}</strong></td><td>${readings.length}</td><td>${new Set(readings.map(row => row.phone)).size || '—'}</td>
    <td>${lab ? esc(labText(lab)) : '<span class="sub">Хүлээгдэж буй</span>'}</td><td class="date-cell">${displayDate(at)}</td>
    <td><button class="icon-btn" aria-label="${esc(sample)} · дэлгэрэнгүй">${icon('chevron', 15)}</button></td></tr>`).join('')}</tbody></table></div>`;
}

/** Draws the page. Returns what has to run before the page changes. */
export function mountTrial(main, head) {
  let open = true;
  main.innerHTML = head + '<section class="card" id="trial"><div class="loading">Туршилтын бүртгэлийг нээж байна…</div></section>';
  const card = main.querySelector('#trial');
  redraw = async () => {
    let data;
    try { data = await readTrial(); } catch (error) { if (open) card.innerHTML = empty(error.message); return; }
    if (!open) return;
    samples = samplesOf(data);
    const saved = read('saved'), waiting = [...data.readings, ...data.labs].filter(row => row.at > saved).length;
    card.innerHTML = `<div class="list-bar"><p class="sub">${data.readings.length} уншилт · ${samples.length} сорьц · ${data.labs.length} нь лабораторийн дүнтэй</p>${waiting
      ? `<p class="sub trial-waiting">${waiting} бүртгэл файлд хадгалагдаагүй</p>` : ''}</div>${table()}`;
  };
  card.onclick = event => {
    const row = event.target.closest('[data-sample]');
    if (row) openSample(samples[row.dataset.sample].sample).catch(error => notify(error.message));
  };
  redraw();
  return () => { open = false; redraw = () => {}; };
}

async function openReading(sample = '') {
  const about = await aboutPhone();
  const { dialog, form, showError } = openDialog('Шинэ уншилт', 'Нэг сорьцыг өөр өөр утас, гэрэлд хэд хэдэн удаа уншуулна', 'camera', `
    <label class="wf-field"><span>Сорьцын дугаар</span><input name="sample" maxlength="40" value="${esc(sample || read('sample'))}" list="trial-samples" autocomplete="off" required></label>
    <datalist id="trial-samples">${samples.map(item => `<option value="${esc(item.sample)}">`).join('')}</datalist>
    <p class="wf-field-hint">Лабораторид өгсөн савны дугаартай ижил байна.</p>
    <label class="wf-field"><span>Гэрэл</span><select name="light" required><option value="">Сонгоно уу</option>${Object.entries(lights).map(([key, label]) => `<option value="${key}"${key === read('light') ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
    <label class="wf-field"><span>Утасны загвар</span><input name="phone" maxlength="80" value="${esc(about.model || read('phone'))}" required></label>
    <label class="wf-field"><span>Картын хэвлэл <small>заавал биш</small></span><input name="print" maxlength="80" value="${esc(read('print'))}" placeholder="Принтер, цаасны төрөл"></label>
    <label class="wf-field"><span>Тэмдэглэл <small>заавал биш</small></span><input name="note" maxlength="500"></label>`,
    '<button class="wf-btn" type="button" data-wf="cancel">Болих</button><button class="wf-btn wf-primary" type="submit">Картаа уншуулах</button>');
  dialog.classList.add('hs-dialog');
  form.onsubmit = event => {
    event.preventDefault();
    const values = Object.fromEntries(['sample', 'light', 'phone', 'print', 'note'].map(name => [name, form.elements[name].value.trim()]));
    if (!values.sample || !values.phone) { showError('Сорьцын дугаар, утасны загвараа бичнэ үү.'); return; }
    for (const name of ['sample', 'light', 'phone', 'print']) write(name, values[name]);
    dialog.addEventListener('close', () => scan(values, about), { once: true });
    dialog.close();
  };
}

function scan(values, about) {
  openCardScan({ trial: true, onSave: async (record, { canvas, reading, method }) => {
    const photo = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    const row = trialReading({ ...values, id: crypto.randomUUID(), system: about.system, app: about.version }, { method, reading });
    await addReading(row, await photo.arrayBuffer());
    await redraw();
    notify(`${row.sample} сорьцын уншилтыг хадгаллаа.`);
  } });
}

const number = input => input.value === '' ? null : input.valueAsNumber;

async function openSample(name) {
  const { readings, lab } = samples.find(item => item.sample === name);
  const photos = await readPhotos(readings.map(row => row.id));
  const field = (key, label, max) => `<label class="wf-field"><span>${label}</span><input name="${key}" type="number" min="0" max="${max}" step="any" inputmode="decimal" value="${lab?.[key] ?? ''}"></label>`;
  const { dialog, form, save, showError } = openDialog(esc(name), `${readings.length} уншилт`, 'flask', `
    <h3 class="trial-title">Лабораторийн дүн</h3>
    <div class="wf-pair">${field('ammonium', 'Аммони (NH₄⁺)', 1e6)}${field('nitrate', 'Нитрат (NO₃⁻)', 1e6)}</div>
    <div class="wf-pair"><label class="wf-field"><span>Нэгж</span><select name="unit">${units.map(unit => `<option${unit === lab?.unit ? ' selected' : ''}>${unit}</option>`).join('')}</select></label>${field('ph', 'pH', 14)}</div>
    <div class="wf-pair"><label class="wf-field"><span>Лаборатори</span><input name="place" maxlength="120" value="${esc(lab?.place ?? read('place'))}"></label>
      <label class="wf-field"><span>Дүн гарсан огноо</span><input name="date" type="date" max="${todayKey()}" value="${esc(lab?.date ?? '')}"></label></div>
    <h3 class="trial-title">Уншилт</h3>
    ${readings.length ? `<ul class="trial-photos">${readings.map(row => `<li><img alt="Картын зураг"><div><strong>${esc(row.phone)}</strong><span>${esc([lights[row.light], row.print].filter(Boolean).join(' · '))}</span>
      <span>${esc(readText(row))}</span>${row.note ? `<span>${esc(row.note)}</span>` : ''}<time>${displayDate(row.at)} ${measurementTime(row.at)}</time></div>
      <button type="button" class="wf-close" data-remove="${row.id}" aria-label="Энэ уншилтыг устгах">${icon('trash', 18)}</button></li>`).join('')}</ul>` : '<p class="wf-tip">Энэ төхөөрөмжид уншилт алга.</p>'}
    <button type="button" class="wf-text-btn" data-more>${icon('camera', 18)}Энэ сорьцыг дахин уншуулах</button>`,
    '<button class="wf-btn wf-danger" type="button" data-remove="all">Сорьцыг устгах</button><button class="wf-btn wf-primary" type="submit">Хадгалах</button>');
  dialog.classList.add('hs-dialog');
  const links = readings.map((row, i) => {
    const link = URL.createObjectURL(new Blob([photos.get(row.id)], { type: 'image/jpeg' }));
    dialog.querySelectorAll('.trial-photos img')[i].src = link;
    return link;
  });
  dialog.addEventListener('close', () => links.forEach(link => URL.revokeObjectURL(link)), { once: true });
  form.onsubmit = event => {
    event.preventDefault();
    const { ammonium, nitrate, ph, unit, place, date } = form.elements;
    save(async () => {
      await saveLab({ sample: name, at: new Date().toISOString(), ammonium: number(ammonium), nitrate: number(nitrate), ph: number(ph), unit: unit.value, place: place.value.trim(), date: date.value });
      write('place', place.value.trim());
      await redraw();
      notify('Лабораторийн дүнг хадгаллаа.');
    });
  };
  dialog.querySelector('[data-more]').onclick = () => {
    dialog.addEventListener('close', () => openReading(name), { once: true });
    dialog.close();
  };
  for (const button of dialog.querySelectorAll('[data-remove]')) button.onclick = () => {
    const whole = button.dataset.remove === 'all';
    // The first press asks, the second deletes.
    if (!button.dataset.sure) {
      button.dataset.sure = 'yes';
      if (whole) button.textContent = 'Устгахыг батлах'; else button.classList.add('trial-sure');
      showError(whole ? 'Сорьцын бүх зураг, лабораторийн дүн энэ төхөөрөмжөөс устна. Буцаах боломжгүй.' : 'Дахин дарвал энэ уншилт, зураг устна. Буцаах боломжгүй.');
      return;
    }
    save(async () => {
      if (whole) await removeTrial(readings.map(row => row.id), name); else await removeTrial([button.dataset.remove]);
      await redraw();
      notify(whole ? 'Сорьцыг устгалаа.' : 'Уншилтыг устгалаа.');
    });
  };
}

async function saveArchive() {
  const now = new Date(), data = await readTrial();
  if (!data.readings.length && !data.labs.length) return notify('Хадгалах уншилт алга.');
  notify('Файлыг бэлдэж байна…');
  const archive = packTrial(data, await readPhotos(data.readings.map(row => row.id)), csvText, now);
  const done = await saveFile(`HursUrh-trial-${todayKey()}.zip`, archive, 'application/zip');
  if (!done) return;
  write('saved', now.toISOString());
  await redraw();
  notify(`${data.readings.length} уншилттай файлыг ${done}.`);
}

function joinArchive() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.zip,application/zip';
  input.hidden = true;
  // An iPhone may forget a file field that is not on the page before the person has chosen.
  document.querySelector('#trial').append(input);
  input.onchange = async () => {
    const [file] = input.files;
    if (!file) return;
    try {
      if (file.size > archiveLimit) throw new Error('Файл хэт том байна. Дээд хэмжээ 400 МБ.');
      const { readings, labs } = await joinTrial(unpackTrial(await file.arrayBuffer()));
      await redraw();
      notify(readings || labs ? `${readings} уншилт, ${labs} лабораторийн дүн нэмэгдлээ.` : 'Файлын бүх бүртгэл энд аль хэдийн байна.');
    } catch (error) { notify(error.message); }
  };
  input.click();
}

/** What the buttons at the top of the page do. */
const safely = run => () => Promise.resolve().then(run).catch(error => notify(error.message));
export const trialActions = {
  'trial-new': safely(() => openReading()),
  'trial-save': safely(saveArchive),
  'trial-join': safely(joinArchive)
};
