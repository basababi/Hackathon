import { displayDate, todayKey } from './data.js';
import { validTimestamp } from './schema.js';
import { saveFile } from './native.js';
import { readHome, restoreHome, validateHome } from './home-store.js';
import { openDialog } from './workflows.js';

const format = 'terrasense.household-backup';
const limit = 8 * 1024 * 1024;

export function homeBackupText(state, now = new Date()) {
  return JSON.stringify({ format, version: 1, exportedAt: now.toISOString(), data: validateHome(state) });
}

export function parseHomeBackup(text) {
  let file;
  try { file = JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { throw new Error('Файлыг уншиж чадсангүй. ХөрсӨрхийн өрхийн нөөц файл сонгоно уу.'); }
  if (file?.format !== format) throw new Error('Өрхийн хэсгээс татсан нөөц файл сонгоно уу.');
  if (file.version !== 1) throw new Error('Энэ файлыг нээхийн тулд аппаа шинэчилнэ үү.');
  if (!validTimestamp(file.exportedAt)) throw new Error('Нөөцөлсөн огноо буруу байна.');
  return { exportedAt: file.exportedAt, data: validateHome(file.data) };
}

export function openHomeBackup({ onRestored }) {
  const { dialog, form, save, showError } = openDialog('Нөөц хуулбар', 'Тэмдэглэл, тов, нөөцөө файлд хадгална', 'download',
    `<p class="wf-tip">Утсаа солих эсвэл аппаа устгахын өмнө нөөц файлаа хадгалаарай. Файлд өрхийн бүх тэмдэглэл орно.</p>
    <button type="button" class="wf-btn" data-backup="download">Нөөц файл татах</button>
    <button type="button" class="wf-btn" data-backup="choose">Файлаас сэргээх</button>
    <input type="file" accept=".json,application/json" data-backup="file" hidden>
    <p class="wf-tip" data-backup="status" role="status" hidden></p>`,
    '<button class="wf-btn" type="button" data-wf="cancel">Хаах</button><button class="wf-btn wf-primary" type="submit" data-backup="restore" hidden>Сэргээх</button>');
  dialog.classList.add('hs-dialog');
  const part = name => dialog.querySelector(`[data-backup="${name}"]`);
  const say = message => { part('status').textContent = message; part('status').hidden = !message; };
  let incoming = null;
  part('download').onclick = async () => {
    showError('');
    try {
      const text = homeBackupText(await readHome());
      const done = await saveFile('HursUrh-' + todayKey() + '-household.json', text, 'application/json;charset=utf-8');
      say(done && 'Нөөц файлыг ' + done + '.');
    } catch (error) { showError(error.message); }
  };
  part('choose').onclick = () => part('file').click();
  part('file').onchange = async event => {
    const file = event.currentTarget.files[0];
    event.currentTarget.value = '';
    if (!file) return;
    incoming = null;
    part('restore').hidden = true;
    showError(''); say('');
    try {
      if (file.size > limit) throw new Error('Нөөц файлын дээд хэмжээ 8 МиБ.');
      const parsed = parseHomeBackup(await file.text());
      const current = await readHome();
      incoming = parsed.data;
      say(`${displayDate(parsed.exportedAt)}-ны нөөцөд ${incoming.events.length} тэмдэглэл байна. ` + (current.events.length
        ? `Сэргээвэл энэ төхөөрөмжийн одоогийн ${current.events.length} тэмдэглэлийг орлоно.` : 'Сэргээхэд энэ төхөөрөмжид нэмэгдэнэ.'));
      part('restore').hidden = false;
    } catch (error) { showError(error.message); }
  };
  form.onsubmit = event => {
    event.preventDefault();
    if (incoming) save(async () => onRestored(await restoreHome(incoming)));
  };
  return dialog;
}
