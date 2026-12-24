// Asks the server whether the store has a newer version of the installed app.
import { hasTeamApi, inApp } from './native.js';
import { call } from './session.js';
import { esc } from './ui.js';
import { openDialog } from './workflows.js';

const key = 'hursurh-update-asked';
const week = 7 * 86400000;

/** Someone who chose "later" is asked again after a week, or when one more version is out. */
export function askedLately(latest, now = Date.now()) {
  try {
    const last = JSON.parse(localStorage.getItem(key));
    return last?.latest === latest && now - last.at < week;
  } catch { return false; }
}
export function rememberAsked(latest, now = Date.now()) {
  try { localStorage.setItem(key, JSON.stringify({ latest, at: now })); } catch { /* It asks again next time. */ }
}

export async function checkUpdate() {
  if (!inApp || !hasTeamApi) return;
  const { update, latest, store } = await call('app').catch(() => ({}));
  if (!update || (update === 'available' && askedLately(latest)) || document.querySelector('dialog[open]')) return;
  const required = update === 'required';
  const page = /^https:\/\//.test(store) ? store : '';
  const { dialog } = openDialog(required ? 'Аппаа шинэчилнэ үү' : 'Шинэ хувилбар гарлаа', `ХөрсӨрх ${esc(latest)}`, 'download',
    `<p class="wf-tip">${required
      ? 'Энэ хувилбар хуучирсан тул бүртгэлтэй холбогдохгүй байна. Тэмдэглэл тань утсанд хэвээр байгаа, шинэчилсний дараа өөрөө илгээгдэнэ.'
      : 'Шинэчилсний дараа тэмдэглэл тань хэвээр үлдэнэ.'}${page ? '' : ' Апп дэлгүүрээс ХөрсӨрхийг хайж шинэчилнэ үү.'}</p>`,
    `<button class="wf-btn" type="button" data-wf="cancel">${page ? 'Дараа' : 'Ойлголоо'}</button>${page
      ? `<a class="wf-btn wf-primary" href="${esc(page)}" target="_blank" rel="noopener">Шинэчлэх</a>` : ''}`);
  dialog.classList.add('hs-dialog');
  dialog.addEventListener('close', () => rememberAsked(latest), { once: true });
}
