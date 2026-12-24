// The team's view of the households that signed in, and who may see them.
import { displayDate, districts, statusNames, todayKey } from './data.js';
import { rows, smells, fills } from './home-events.js';
import { householdSummary, validateHome } from './home-store.js';
import { icon } from './icons.js';
import { saveFile } from './native.js';
import { call, currentAccount } from './session.js';
import { empty, esc, modal, notify, pill, saveTable } from './ui.js';

let latest = null, query = '', district = '', limit = 25;

const place = ({ district: name, khoroo }) => [name, khoroo && khoroo + '-р хороо'].filter(Boolean).join(', ') || 'Дүүрэг оруулаагүй';
const title = home => home.name || home.email;
// Full, or a strong reading: the household that needs someone first.
const urgent = home => home.level === 'high' || home.fill === 'high';
const testPill = level => level === 'unknown' ? '<span class="sub">Тест хийгээгүй</span>' : pill(level);

function table(homes) {
  if (!homes.length) return empty(latest.households.length ? 'Хайлтад тохирох өрх олдсонгүй.' : 'Нэвтэрсэн өрх хараахан алга. Өрх апп дотроо бүртгүүлмэгц энд гарна.');
  return `<div class="table-wrap"><table><thead><tr><th>Өрх</th><th>Сүүлийн тест</th><th>Дүүрэлт</th><th>Тест · Хэрэглээ</th><th>Сүүлд тэмдэглэсэн</th><th><span class="sr-only">Дэлгэрэнгүй</span></th></tr></thead><tbody>${homes.map(home => `
    <tr data-home="${esc(home.id)}"><td><strong>${esc(title(home))}</strong><small>${esc(place(home))}</small></td><td>${testPill(home.level)}</td>
    <td>${home.fill ? fills[home.fill] ?? '—' : '—'}</td><td>${Number(home.tests)} · ${Number(home.uses)}</td><td class="date-cell">${home.last ? displayDate(home.last) : '—'}</td>
    <td><button class="icon-btn" aria-label="${esc(title(home))} · дэлгэрэнгүй">${icon('chevron', 15)}</button></td></tr>`).join('')}</tbody></table></div>`;
}

function filtered() {
  const text = query.trim().toLocaleLowerCase('mn');
  return latest.households
    .filter(home => (!district || home.district === district) && (!text || [home.name, home.email, home.district].some(value => value?.toLocaleLowerCase('mn').includes(text))))
    .sort((a, b) => urgent(b) - urgent(a) || String(b.last).localeCompare(String(a.last)));
}

const day = value => value ? displayDate(value) : '';
export const homesTable = homes => [
  ['Нэр', 'И-мэйл', 'Дүүрэг', 'Хороо', 'Бүртгүүлсэн', 'Сүүлийн тест', 'Үнэр', 'Дүүрэлт', 'Тестийн тоо', 'Хэрэглээний тоо', 'Бэлдмэл', 'Дараагийн тов', 'Сүүлд соруулсан', 'Сүүлд тэмдэглэсэн'],
  ...homes.map(home => [home.name, home.email, home.district, home.khoroo ?? '', day(home.created), home.level === 'unknown' ? '' : statusNames[home.level],
    smells[home.smell], fills[home.fill], home.tests, home.uses, home.product, day(home.nextDue), day(home.lastEmptying), day(home.last)])
];
/** Hands over the households that the search shows now, as a table. */
export async function exportHomes() {
  const homes = latest ? filtered() : [];
  if (!homes.length) return notify('Татах өрх алга.');
  // Names and addresses leave the app, so the log of the team says who took them.
  await call('team', { method: 'POST', body: { action: 'export', count: homes.length } });
  const done = await saveTable('households-', homesTable(homes));
  if (done) notify(`${homes.length} өрхийн хүснэгтийг ${done}.`);
}

/** Everything in the team's database as one text, collected part by part. */
export async function teamBackup(onPart = () => {}, now = new Date()) {
  const { next, ...file } = await call('team?backup=');
  for (let after = next; after;) {
    onPart(file.households.length);
    const part = await call('team?backup=' + after);
    file.households.push(...part.households);
    after = part.next;
  }
  return { count: file.households.length, text: JSON.stringify({ format: 'hursurh.team-backup', version: 1, exportedAt: now.toISOString(), ...file }) };
}

async function openHome(id) {
  const { person, state } = await call('team?household=' + encodeURIComponent(id));
  validateHome(state);
  const summary = householdSummary(state), { plan } = state, { condition } = summary;
  modal(title(person), `<p class="sub">${esc(place(person))} · <a href="mailto:${esc(person.email)}">${esc(person.email)}</a></p>
    <dl class="detail-dl"><dt>Сүүлийн тест</dt><dd>${testPill(summary.lastTest?.status ?? 'unknown')}</dd>
      <dt>Үнэр, дүүрэлт</dt><dd>${condition ? `${smells[condition.smell]}, ${fills[condition.fill].toLowerCase()}` : '—'}</dd>
      <dt>Бэлдмэл</dt><dd>${plan ? `${esc(plan.product)} · ${Number(plan.intervalDays)} хоног тутам` : '—'}</dd>
      <dt>Дараагийн тов</dt><dd>${plan ? displayDate(plan.nextDue) + (plan.nextDue < todayKey() ? ' · хоцорсон' : '') : '—'}</dd>
      <dt>Сүүлд соруулсан</dt><dd>${summary.lastEmptying ? displayDate(summary.lastEmptying) : '—'}</dd></dl>
    <h4>Тэмдэглэл · ${state.events.length}</h4><div class="home-events">${state.events.length ? rows(state.events.slice(0, 100)) : empty('Тэмдэглэл алга.')}</div>`, 'building');
}

/** Draws the households page. Returns what has to run before the page changes. */
export function mountHouseholds(main, head) {
  let open = true;
  main.innerHTML = head + '<section class="card" id="homes"><div class="loading">Өрхийн бүртгэлийг нээж байна…</div></section>';
  const card = main.querySelector('#homes');
  const list = () => {
    const homes = filtered();
    card.querySelector('#home-list').innerHTML = table(homes.slice(0, limit)) +
      `<div class="table-footer"><small>${homes.length} өрхөөс ${Math.min(homes.length, limit)}-г харуулж байна</small>${homes.length > limit ? '<button class="button outline" data-more>Цааш үзэх</button>' : ''}</div>`;
  };
  const draw = () => {
    card.innerHTML = `<div class="list-bar"><label class="searchbox">${icon('search', 17)}<input type="search" id="home-search" placeholder="Нэр, и-мэйл, дүүргээр хайх" aria-label="Өрх хайх" value="${esc(query)}"></label>
      <select id="home-district" class="mini-select" aria-label="Дүүрэг"><option value="">Бүх дүүрэг</option>${districts.map(name => `<option${name === district ? ' selected' : ''}>${name}</option>`).join('')}</select></div><div id="home-list"></div>`;
    list();
  };
  const load = async () => {
    try {
      latest = await call('team');
      if (open) draw();
    } catch (error) {
      if (!open) return;
      if (latest) { draw(); notify(error.message); }
      else {
        card.innerHTML = empty(error.message) + '<div class="table-footer"><button class="button outline" data-retry>Дахин оролдох</button></div>';
      }
    }
  };
  card.oninput = event => { if (event.target.id === 'home-search') { query = event.target.value; limit = 25; list(); } };
  card.onchange = event => { if (event.target.id === 'home-district') { district = event.target.value; limit = 25; list(); } };
  card.onclick = async event => {
    const row = event.target.closest('[data-home]');
    if (event.target.closest('[data-retry]')) load();
    else if (event.target.closest('[data-more]')) { limit += 25; list(); }
    else if (row) try { await openHome(row.dataset.home); } catch (error) { notify(error.message); }
  };
  load();
  return () => { open = false; };
}

const deeds = {
  records: row => `Багийн бүртгэл: ${[[row.added, 'нэмсэн'], [row.changed, 'өөрчилсөн'], [row.removed, 'устгасан']].filter(([count]) => count).map(([count, word]) => `${Number(count)} ${word}`).join(', ')}`,
  view: row => `Өрх харсан: ${esc(row.household ?? 'устгагдсан бүртгэл')}`,
  grant: row => `Админы эрх олгосон: ${esc(row.email)}`,
  revoke: row => `Админы эрх хассан: ${esc(row.email)}`,
  export: row => `Өрхийн хүснэгт татсан: ${Number(row.count)} өрх`,
  backup: () => 'Багийн нөөц хуулбар татсан'
};
const backupSection = () => latest.admins.some(({ email, owner }) => owner && email === currentAccount()?.email) ? `<div class="local-switch"><h3>Багийн нөөц хуулбар</h3>
  <p class="sub">${latest.backup ? `Сүүлд ${displayDate(latest.backup)}-нд татсан.` : 'Хараахан татаагүй байна.'} Сервер эвдэрвэл энэ файлаас сэргээнэ. 7 хоног бүр татахыг зөвлөж байна.</p>
  <p class="sub">Файлд бүх өрхийн нэр, и-мэйл, тэмдэглэл орно. Нууцлалтай газар хадгалж, 30 хоногоос хуучныг устгана уу.</p>
  <button type="button" class="button outline" data-backup>${icon('download', 16)}Нөөц файл татах</button></div>` : '';

/** Who the admins are, and what they did. */
export async function openTeam() {
  latest = await call('team');
  const dialog = modal('Багийн эрх', '<div id="team-body"></div>', 'user');
  const body = dialog.querySelector('#team-body');
  const draw = () => {
    body.innerHTML = `<p class="sub">Админ багийн хяналтын цэг болон нэвтэрсэн өрх бүрийн тэмдэглэлийг харна.</p>
      <ul class="team-list">${latest.admins.map(({ email, owner }) => `<li><span>${esc(email)}</span>${owner ? '<small>Үндсэн админ</small>' : `<button class="button outline" data-revoke="${esc(email)}">Эрх хасах</button>`}</li>`).join('')}</ul>
      <form class="local-switch"><h3>Админ нэмэх</h3><label>И-мэйл хаяг<input type="email" name="email" maxlength="254" required autocomplete="off"></label><p class="sub">Тэр хүн энэ хаягаараа нэвтрэхэд админы хэсэг нээгдэнэ.</p><p class="connection-error" role="alert"></p><button class="button primary">Эрх олгох</button></form>${backupSection()}
      <h4>Сүүлийн үйлдлүүд</h4>${latest.log.length ? `<ul class="team-list team-log">${latest.log.map(row => `<li><span>${deeds[row.act]?.(row) ?? ''}<small>${esc(row.who ?? 'Устгагдсан бүртгэл')}</small></span><time>${displayDate(row.at)}</time></li>`).join('')}</ul>` : empty('Үйлдэл хараахан алга.')}`;
  };
  const change = async (action, email) => {
    try { latest = await call('team', { method: 'POST', body: { action, email } }); draw(); }
    catch (error) { body.querySelector('.connection-error').textContent = error.message; }
  };
  const backup = async button => {
    try {
      const { count, text } = await teamBackup(loaded => { button.lastChild.data = `Татаж байна… ${loaded}`; });
      const done = await saveFile('HursUrh-' + todayKey() + '-team-backup.json', text, 'application/json;charset=utf-8');
      if (done) notify(`${count} бүртгэлийн нөөц файлыг ${done}.`);
      latest = await call('team');
    } catch (error) { notify(error.message); }
    draw();
  };
  body.onclick = event => {
    const button = event.target.closest('[data-revoke]');
    if (button) { button.disabled = true; change('revoke', button.dataset.revoke); }
    const copy = event.target.closest('[data-backup]');
    if (copy) { copy.disabled = true; backup(copy); }
  };
  body.onsubmit = event => { event.preventDefault(); change('grant', event.target.elements.email.value.trim()); };
  draw();
}
