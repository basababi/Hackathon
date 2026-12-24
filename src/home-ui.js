import { applyHomeCommand, canCorrect, readHome, changeHome, householdSummary, inconclusive, subscribeHome } from './home-store.js';
import { amounts, dateOf, describeEvent, eventNames, fills, levels, quantity, rows, smells, testText } from './home-events.js';
import { todayKey, longDate } from './data.js';
import { downloadCalendar } from './calendar.js';
import { inApp } from './native.js';
import { remindersOn, switchReminders, syncReminders } from './reminders.js';
import { icon } from './icons.js';
import { esc } from './ui.js';

const sections = [
  ['house', 'leaf', 'Миний хашаа'],
  ['supplies', 'layers', 'Нөөц ба тов'],
  ['journal', 'clipboard', 'Тэмдэглэл'],
];
const units = ['ширхэг', 'мл', 'л', 'г', 'кг'];

const button = (action, label, glyph, kind = 'plain') => `<button type="button" data-hh="${action}" class="hh-button hh-${kind}">${glyph ? icon(glyph,18) : ''}<span>${label}</span></button>`;
const minititle = (glyph, title, tone = '') => `<div class="hh-minititle"><span class="hh-symbol ${tone}">${icon(glyph,20)}</span><h2>${title}</h2></div>`;
const field = (label, input) => `<label class="hh-field"><span>${label}</span>${input}</label>`;

function dueText(days) {
  if (days === 0) return 'Өнөөдөр хэрэглэх өдөр';
  if (days < 0) return 'Товлосон өдөр өнгөрсөн';
  return days === 1 ? 'Маргааш хэрэглэх өдөр' : `${days} хоногийн дараа`;
}

// One line for any saved test: kit values, card steps or a plain class.
function conditionCard(summary) {
  const { status, condition, lastTest } = summary;
  const titles = { unknown: 'Төлөвөө тэмдэглээрэй', low: 'Төлөв хэвийн', medium: 'Анхаарч ажиглаарай', high: 'Анхаарах шаардлагатай' };
  const parts = [];
  if (condition) parts.push(`Үнэр ${smells[condition.smell].toLowerCase()}, дүүрэлт ${fills[condition.fill].toLowerCase()}.`);
  if (lastTest) parts.push(lastTest.status === 'unread' && !inconclusive(lastTest)
    ? `Сүүлийн тест ${dateOf(lastTest.date)}.` : `Сүүлийн тестийн дүн ${levels[lastTest.status].toLowerCase()}.`);
  // A due day raises the status by itself, so it is given as the reason.
  if (status === 'medium' && summary.dueDays !== null && summary.dueDays <= 1) parts.push(`${dueText(summary.dueDays)}.`);
  const description = parts.length ? parts.join(' ') : 'Үнэр болон дүүрэлтийг хоёр сонголтоор тэмдэглэж эхлээрэй.';
  return `<section class="hh-status-card hh-status-${status}">
    <div class="hh-status-content"><span class="hh-status-label">${icon('leaf',16)} Хашааны төлөв</span>
    <h2>${titles[status]}</h2><p>${description}</p>
    ${button('condition', 'Ажиглалт тэмдэглэх', 'clipboard', 'light')}</div></section>`;
}

const planReminders = plan => plan ? [{ due: plan.nextDue, product: plan.product, dose: plan.dose, unit: plan.unit }] : [];
// A phone reminds by itself. A browser can only hand the date to the calendar.
const remindButton = (label, kind) => inApp
  ? button('remind', remindersOn('home') ? 'Сануулга унтраах' : 'Сануулга асаах', 'bell', remindersOn('home') ? 'plain' : kind)
  : button('calendar', label, 'calendar', kind);

function planCard(state, summary, full = false) {
  const { plan } = state;
  let body;
  if (!plan) {
    body = `<h3>Хуваариа тохируулаарай</h3><p>Бүтээгдэхүүний шошгонд заасан хэмжээ, давтамжийг нэг удаа оруулна.</p>${button('plan', 'Хуваарь үүсгэх', 'plus', 'primary')}`;
  } else {
    const action = summary.canUse
      ? button('use', 'Хийлээ', 'check', 'primary')
      : summary.dueDays <= 0 && state.stock < plan.dose
        ? button('stock', 'Нөөц нэмэх', 'plus', 'primary')
        : remindButton('Хуанлид сануулах', 'soft');
    body = `<h3>${dueText(summary.dueDays)}</h3><p class="hh-plan-dose"><strong>${esc(plan.product)}</strong> · ${quantity(plan.dose,plan.unit)}</p>
      <p class="hh-plan-date">${icon('calendar',16)} ${dateOf(plan.nextDue)} · ${plan.intervalDays} хоног тутам</p>
      ${summary.dueDays <= 0 && state.stock < plan.dose ? '<p class="hh-stock-warning">Нэг удаагийн хэрэглээнд нөөц хүрэхгүй байна.</p>' : ''}
      <div class="hh-card-actions">${action}${full && (summary.canUse || summary.dueDays <= 0) ? remindButton('Хуанлид сануулах', 'plain') : ''}</div>`;
  }
  return `<section class="hh-card hh-plan-card"><div class="hh-card-top">${minititle('calendar','Хэрэглэх тов','hh-lilac')}${plan ? '<button type="button" class="hh-text-button" data-hh="plan">Засах</button>' : ''}</div>${body}</section>`;
}

function testCard(summary) {
  const last = summary.lastTest;
  const previous = last ? `<p class="hh-test-previous">Сүүлд: ${testText(last)} · ${dateOf(last.date)}</p>` : '';
  return `<section class="hh-card hh-test-card">${minititle('scan','BioScan')}
    <p>Тестийн цаасаа BioScan картад тавиад камераар уншуулна. Өөр иж бүрдлийн дүнг гараар оруулж болно.</p>
    ${previous}
    <div class="hh-card-actions">${button('scan','Картаар уншуулах','camera','soft')}${button('manual','Гараар оруулах','clipboard')}</div></section>`;
}

function inventoryCard(state, summary) {
  const { plan } = state;
  let detail = 'Хуваарь үүсгэсний дараа үлдэгдлээ бүртгэнэ.';
  if (plan) detail = summary.stockDoses > 0
    ? `Одоогийн хуваариар ${summary.stockDoses} удаа хэрэглэх нөөцтэй.`
    : 'Дараагийн хэрэглээний нөөцөө бэлтгээрэй.';
  return `<section class="hh-card hh-stock-card">${minititle('layers','Миний нөөц','hh-sand')}
    ${plan ? `<p class="hh-quantity">${amounts.format(state.stock)} <small>${esc(plan.unit)}</small></p>` : ''}
    <p>${detail}</p>${button(plan ? 'stock' : 'plan', plan ? 'Нөөц нэмэх' : 'Хуваарь үүсгэх', 'plus','plain')}</section>`;
}

function calendarCaption() {
  return `<p class="hh-caption">${!inApp ? 'Татсан файлыг утасныхаа хуанлид нээж, товлосон өдрийн 09:00 цагт дохио аваарай.'
    : remindersOn('home') ? 'Сануулга асаалттай. Товлосон өдрийн 09:00 цагт утас мэдэгдэнэ.'
      : 'Сануулгыг асаавал товлосон өдрийн 09:00 цагт утас мэдэгдэнэ. Апп хаалттай байсан ч ажиллана.'}</p>`;
}

function homeView(state, summary) {
  return `<div class="hh-primary-grid">${conditionCard(summary)}${planCard(state,summary)}</div>
    <div class="hh-secondary-grid">${testCard(summary)}${inventoryCard(state,summary)}</div>
    ${recentActivity(state)}`;
}

function seasonalNote(today) {
  const month = Number(today.slice(5,7));
  const cold = month <= 3 || month >= 11;
  return `<aside class="hh-season">${icon('info',19)}<div><strong>${cold ? 'Хүйтний улиралд' : 'Хадгалалтын нөхцөл'}</strong><p>${cold
    ? 'Бэлдмэлийг хөлдөхөөс хамгаалах шаардлагатай эсэхийг савлагаан дээрээс шалгаарай.'
    : 'Бэлдмэлээ савлагаан дээр заасан хэм, гэрлийн нөхцөлд хадгалаарай.'}</p></div></aside>`;
}

function suppliesView(state, summary) {
  const vendor = state.events.find(e => e.type === 'stock' && e.supplier && (!state.plan || e.product === state.plan.product));
  const phone = vendor?.supplier.match(/(?:^|[^\d])(\d{8})(?:$|[^\d])/u)?.[1];
  return `<div class="hh-secondary-grid">${planCard(state,summary,true)}${inventoryCard(state,summary)}</div>
    ${state.plan ? `<div class="hh-stock-estimate">${icon('clock',19)}<p>Одоогийн үлдэгдэл ойролцоогоор <strong>${amounts.format(Math.round(summary.stockWeeks * 10) / 10)} долоо хоногт</strong> хүрнэ.</p></div>` : ''}
    <div class="hh-secondary-grid"><section class="hh-card">${minititle('pin','Бэлдмэл авах газар','hh-sand')}
    <p>${vendor ? `Сүүлд авсан газар <strong>${esc(vendor.supplier)}</strong>` : 'Нөөц нэмэхдээ дэлгүүрийн нэр, утсыг хадгалж болно.'}</p>
    <div class="hh-card-actions">${phone ? `<a class="hh-button hh-plain" href="tel:${phone}">Залгах · ${phone}</a>` : ''}
    <a class="hh-button hh-plain" href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent('био бэлдмэлийн дэлгүүр Улаанбаатар')}" target="_blank" rel="noopener noreferrer">${icon('map',17)} Газрын зургаас хайх</a></div></section>
    <section class="hh-card">${minititle('bell','Утасны сануулга','hh-lilac')}${calendarCaption()}
    ${state.plan ? remindButton('Товыг хуанлид нэмэх','plain') : button('plan','Хэрэглэх тов үүсгэх','plus','plain')}</section></div>
    ${seasonalNote(summary.today)}`;
}

function recentActivity(state) {
  if (!state.events.length) return '';
  return `<section class="hh-card hh-recent"><div class="hh-card-top"><h2>Сүүлийн тэмдэглэл</h2><button class="hh-text-button" type="button" data-page="journal">Бүгдийг харах</button></div>${rows(state.events.slice(0,3), true)}</section>`;
}

const syncTexts = {
  done: () => 'Бүх тэмдэглэл бүртгэлд хадгалагдсан.',
  busy: () => 'Бүртгэлтэй тулгаж байна…',
  waiting: ({ waiting }) => waiting ? `${waiting} тэмдэглэл илгээгдээгүй байна. Интернэт ормогц өөрөө илгээнэ.` : 'Интернэтгүй байна. Тэмдэглэл энэ утсанд хадгалагдана.',
  consent: () => 'Нууцлалын бодлого шинэчлэгдсэн байна. Бүртгэлээ нээж зөвшөөрнө үү.',
  problem: ({ message }) => esc(message),
};
function accountCard({ account, sync }) {
  const ended = sync.status === 'ended';
  const text = account ? (syncTexts[sync.status] ?? syncTexts.busy)(sync)
    : ended ? 'Нэвтрэх хугацаа дууссан байна. Тэмдэглэл энэ утсанд үлдсэн, дахин нэвтрэхэд илгээгдэнэ.'
      : 'Нэвтэрвэл тэмдэглэл тань хэд хэдэн утсанд ижил харагдаж, утсаа солиход алдагдахгүй.';
  return `<section class="hh-card hh-service hh-account"><div><h2>${account ? 'Миний бүртгэл' : 'Бүртгэл'}</h2>
    ${account ? `<p><strong>${esc(account.email)}</strong></p>` : ''}<p data-sync>${text}</p></div>
    ${account ? button('account','Бүртгэл нээх','user','plain') : button('signin', ended ? 'Дахин нэвтрэх' : 'Нэвтрэх, бүртгүүлэх','user','plain')}</section>`;
}

function journalView(state, summary, filter, limit, hasReport, who) {
  const events = filter === 'all' ? state.events : state.events.filter(e => e.type === filter);
  const intervals = summary.emptyingIntervals;
  return `<div class="hh-metrics">${[
    ['check',summary.onTimeCount,'Товдоо хийсэн удаа'],
    ['scan',summary.testCount,'Хөрсний тест'],
    ['leaf',summary.greenDays,'Арчилгаа хийсэн өдөр'],
  ].map(([glyph,value,label])=>`<div class="hh-card"><span class="hh-symbol">${icon(glyph,18)}</span><strong>${value}</strong><span>${label}</span></div>`).join('')}</div>
    <section class="hh-card hh-service"><div><h2>Соруулалтын бүртгэл</h2><p>${summary.lastEmptying
      ? `Сүүлд ${dateOf(summary.lastEmptying)}-нд соруулсан. Түүнээс хойш ${summary.daysSinceEmptying} хоног өнгөрсөн.`
      : 'Соруулсан өдрөө бүртгэж, соруулалт хоорондын бодит хугацааг харна.'}</p>
    ${intervals.length ? `<p>Сүүлийн хоёр соруулалтын зай <strong>${intervals[0]} хоног</strong>.</p>` : ''}</div>
    ${button('emptying','Огноо бүртгэх','calendar','plain')}</section>
    <section class="hh-card hh-log"><div class="hh-card-top"><h2>Өрхийн түүх</h2><label class="hh-log-filter"><span class="hh-visually-hidden">Тэмдэглэлийн төрөл</span><select data-hh-filter><option value="all">Бүгд</option>${Object.entries(eventNames).map(([key,label])=>`<option value="${key}" ${key===filter?'selected':''}>${label}</option>`).join('')}</select></label></div>
    ${events.length ? '<p>Тэмдэглэл дээр дарж засах, устгах боломжтой.</p>' + rows(events.slice(0,limit), true) : '<p class="hh-empty">Одоогоор энэ хэсэгт тэмдэглэл алга.</p>'}
    ${events.length>limit ? button('more','Цааш харах','down','plain'):''}</section>
    ${who ? accountCard(who) : ''}
    <div class="hh-report-action">${button('backup','Нөөц хуулбар','download','plain')}${hasReport ? button('report','Багт өгөх тайлан','clipboard','plain') : ''}</div>`;
}

function choiceField(name, title, choices, selected) {
  return `<fieldset class="hh-choices"><legend>${title}</legend><div>${Object.entries(choices).map(([value,label])=>`<label><input type="radio" name="${name}" value="${value}" ${selected===value?'checked':''} required><span>${label}</span></label>`).join('')}</div></fieldset>`;
}

const stockFields = (unit, amount, supplier) => field(`Нэмэх хэмжээ (${esc(unit)})`,`<input type="number" min="0.001" step="any" name="amount" inputmode="decimal" value="${amount}" required>`)+
  field('Авсан газар, утас (заавал биш)',`<input name="supplier" maxlength="120" value="${esc(supplier)}">`);
const conditionFields = seen => choiceField('smell','Үнэр хэр байна вэ?',smells,seen?.smell)+choiceField('fill','Дүүрэлт хэр байна вэ?',fills,seen?.fill);
const dateField = (label, value, min, max) => field(label,`<input type="date" name="date" ${min ? `min="${min}" ` : ''}max="${max}" value="${value}" required>`);

/** What deleting a record does to the supplies and the next date. */
function removalText(state, event) {
  const next = applyHomeCommand(state, { type:'remove', id:'preview', event:event.id });
  const { plan } = state;
  if (plan && !next.plan) return 'Хэрэглэх тов, нөөцийн тоо хамт арилна. Бэлдмэл хэрэглэсэн тэмдэглэлүүд үлдэнэ.';
  return ['Энэ тэмдэглэлийг устгана.',
    next.stock !== state.stock && `Нөөц ${quantity(next.stock, plan.unit)} болно.`,
    next.plan?.nextDue !== plan?.nextDue && `Дараагийн тов ${dateOf(next.plan.nextDue)} болно.`].filter(Boolean).join(' ');
}

function planForm(state, summary) {
  const p = state.plan;
  return `<p class="hh-form-hint">Хэмжээ, давтамжийг бүтээгдэхүүнийхээ шошгоноос харж оруулна уу.</p>
    ${field('Бэлдмэлийн нэр',`<input name="product" type="text" maxlength="80" value="${esc(p?.product || '')}" required>`)}
    <div class="hh-form-pair">${field('Нэг удаагийн хэмжээ',`<input name="dose" type="number" min="0.001" step="any" inputmode="decimal" value="${p?.dose ?? ''}" required>`)}
    ${field('Нэгж',`<select name="unit">${units.map(u=>`<option ${u===p?.unit?'selected':''}>${u}</option>`).join('')}</select>`)}</div>
    <div class="hh-form-pair">${field('Хэдэн хоног тутам',`<input type="number" name="intervalDays" min="1" step="1" inputmode="numeric" value="${p?.intervalDays ?? ''}" required>`)}
    ${field('Дараагийн тов',`<input type="date" name="nextDue" value="${p?.nextDue || summary.today}" required>`)}</div>
    ${field('Одоо байгаа нийт нөөц',`<input type="number" name="stock" min="0" step="any" inputmode="decimal" value="${state.stock}" required>`)}`;
}

/** `who()` gives the account and how far its records have travelled, or null in an app built without a server. */
export function mountHousehold(root, {onScan, onTest, onBackup, onExit, onReport, onSignIn, onAccount, onSaved, onProblem, who = () => null}) {
  let page = 'house', state, filter = 'all', limit = 20, saving = false, feedback = '', undo = null;
  let stamp = '';
  const host = document.createElement('div');
  host.className = 'hh';
  host.innerHTML = '<div class="hh-loading" role="status">Өрхийн бүртгэл нээгдэж байна…</div>';
  root.replaceChildren(host);
  function render(focus = false) {
    if (!state) return;
    const summary = householdSummary(state);
    stamp = summary.today;
    syncReminders('home', planReminders(state.plan));
    const title = sections.find(item => item[0] === page)[2];
    const navigation = sections.map(([key,glyph,label])=>`<button type="button" data-page="${key}" ${page===key?'aria-current="page"':''}>${icon(glyph,18)}<span>${label}</span></button>`).join('');
    host.innerHTML = `<header class="hh-top"><div class="hh-top-inner"><button type="button" class="hh-brand" data-page="house"><img src="/assets/mark.svg" width="37" height="37" alt=""><span>ХөрсӨрх</span></button>
      <nav class="hh-nav" aria-label="Өрхийн цэс">${navigation}</nav>
      <button type="button" class="hh-switch" data-hh="exit">${icon('panel',17)}<span>Горим солих</span></button></div></header>
      <div class="hh-wrap"><div class="hh-heading"><h1 tabindex="-1">${title}</h1><span>${icon('calendar',16)}${esc(longDate())}</span></div>
      ${!navigator.onLine?'<p class="hh-offline">Офлайн горим · Тэмдэглэл энэ төхөөрөмжид хадгалагдана.</p>':''}
      <div class="hh-main">${page === 'house' ? homeView(state,summary) : page === 'supplies' ? suppliesView(state,summary) : journalView(state,summary,filter,limit,Boolean(onReport) && !who()?.account,who())}</div>
      <footer class="hh-footer">${icon('panel',15)} <span>${who()?.account ? 'Өрхийн тэмдэглэл энэ утас болон таны бүртгэлд хадгалагдана.' : 'Өрхийн тэмдэглэл энэ төхөөрөмжид хадгалагдана.'} <a href="/privacy.html">Нууцлалын бодлого</a>${onProblem ? '<button type="button" data-hh="problem">Асуудал мэдээлэх</button>' : ''}</span></footer></div>
      <div class="hh-notice" role="status" aria-live="polite" ${feedback?'':'hidden'}>${noticeText()}</div>`;
    if(focus) host.querySelector('h1').focus({preventScroll:true});
  }

  async function refresh(force = false) {
    try {
      const next = await readHome();
      if(state && next.revision < state.revision) return;
      if (force || !state || next.revision !== state.revision || todayKey() !== stamp) { state=next; render(); }
    } catch(error) {
      if (state) tell(error.message);
      else host.innerHTML=`<section class="hh-card hh-load-error"><h1>Өрхийн бүртгэл нээгдсэнгүй</h1><p>${esc(error.message)}</p>${button('retry','Дахин нээх','activity','primary')}${button('exit','Горим солих','panel')}</section>`;
    }
  }
  let noticeTimer;
  const noticeText = () => `<span>${esc(feedback)}</span>${undo ? '<button type="button" data-hh="undo">Буцаах</button>' : ''}`;
  /** `record` is the number of a record that was just added and can be taken back from the message. */
  function tell(message, record = null) {
    feedback=message;undo=record;
    const status=host.querySelector('.hh-notice');
    if (status) { status.innerHTML=noticeText(); status.hidden=!message; }
    clearTimeout(noticeTimer);
    noticeTimer=setTimeout(()=>{feedback='';undo=null;const n=host.querySelector('.hh-notice');if(n)n.hidden=true;},record ? 10000 : 5500);
  }
  async function save(command, message) {
    const next=await changeHome(command);
    if (!state || next.revision >= state.revision) state=next;
    render();
    // Taking back a plan would leave no plan at all, so that one is only corrected.
    tell(message, command.replaces || ['plan','remove'].includes(command.type) ? null : command.id);
    onSaved?.();
  }
  /** One window with a form. `onSubmit(fields)` saves, and the window closes when that worked. */
  function openForm({heading, content, submit='Хадгалах', extra='', onSubmit}) {
    const from=document.activeElement?.closest?.('[data-hh],[data-event]')?.dataset;
    const dialog=document.createElement('dialog');
    dialog.className='hh-dialog';
    dialog.setAttribute('aria-labelledby','hh-dialog-heading');
    dialog.innerHTML=`<form><div class="hh-dialog-head"><h2 id="hh-dialog-heading">${heading}</h2><button type="button" aria-label="Хаах" data-dialog-close>${icon('close',20)}</button></div>
      <div class="hh-dialog-body">${content}<p class="hh-form-error" role="alert" hidden></p></div>
      <div class="hh-dialog-foot">${extra || '<button type="button" class="hh-button hh-plain" data-dialog-close>Болих</button>'}<button type="submit" class="hh-button hh-primary">${submit}</button></div></form>`;
    document.body.append(dialog);
    const form=dialog.querySelector('form'), err=dialog.querySelector('.hh-form-error');
    let locked=false;
    dialog.querySelectorAll('[data-dialog-close]').forEach(b=>b.onclick=()=>{if(!locked)dialog.close();});
    dialog.addEventListener('cancel',e=>{if(locked)e.preventDefault();});
    dialog.addEventListener('close',()=>{
      dialog.remove();
      const name=from?.hh ? 'hh' : 'event';
      if(from) host.querySelector(`[data-${name}="${CSS.escape(from[name])}"]`)?.focus({preventScroll:true});
    },{once:true});
    form.onsubmit=async e=>{
      e.preventDefault();
      if (locked) return;
      locked=true;form.inert=true;err.hidden=true;
      try {await onSubmit(form.elements);dialog.close();}
      catch(error){err.hidden=false;err.textContent=error.message;}
      finally{locked=false;form.inert=false;}
    };
    dialog.showModal();
    return {dialog, fields:form.elements};
  }
  function confirmRemoval(event) {
    const {dialog}=openForm({heading:'Тэмдэглэл устгах', submit:'Устгах',
      content:`<p class="hh-form-hint"><strong>${eventNames[event.type]}</strong> · ${dateOf(event.date)}<br>${describeEvent(event)}</p><p>${removalText(state,event)}</p>`,
      onSubmit:()=>save({type:'remove',id:crypto.randomUUID(),event:event.id},'Тэмдэглэлийг устгалаа.')});
    dialog.querySelector('[type="submit"]').classList.replace('hh-primary','hh-delete');
  }
  /** Shows one record of the history, with what can still be corrected in it. */
  function openRecord(id) {
    const event=state.events.find(item=>item.id===id);
    if(!event)return;
    const {type}=event, current=type==='plan' && state.plan?.id===id;
    const fixable=canCorrect(state,event), today=todayKey();
    const inputs=!fixable || type==='test' ? '' : {
      condition:()=>conditionFields(event),
      stock:()=>stockFields(event.unit,event.amount,event.supplier),
      emptying:()=>dateField('Соруулсан огноо',event.date,'',today),
      use:()=>dateField('Хэрэглэсэн огноо',event.date,event.due,today),
    }[type]();
    const note=type==='use' && !fixable ? 'Түүнээс хойш өөр хэрэглээ эсвэл шинэ хуваарь бүртгэсэн тул огноог нь засахгүй. Буруу бол устгаж болно.'
      : type==='test' && !fixable ? 'Картын уншилтыг засах боломжгүй. Буруу бол устгаад дахин уншуулна уу.' : '';
    let next=null; // What opens once this window has closed.
    const {dialog}=openForm({heading:eventNames[type],
      submit:inputs ? 'Хадгалах' : current ? 'Хуваарь засах' : fixable ? 'Дүнг засах' : 'Хаах',
      extra:'<button type="button" class="hh-button hh-danger" data-remove>Устгах</button>',
      content:`<p class="hh-form-hint">${describeEvent(event)}${type==='emptying' ? '' : ' · '+dateOf(event.date)}</p>${note ? `<p>${note}</p>` : ''}${inputs}`,
      onSubmit:async fields=>{
        if(!inputs){
          if(current) next=()=>formDialog('plan');
          else if(fixable) next=()=>onTest({values:event,onSave:entry=>save({type:'test',...entry},'Засварыг хадгаллаа.')});
          return;
        }
        const values={condition:()=>({smell:fields.smell.value,fill:fields.fill.value}),
          stock:()=>({amount:fields.amount.valueAsNumber,supplier:fields.supplier.value.trim()})}[type]?.() ?? {date:fields.date.value};
        await save({type,id:crypto.randomUUID(),replaces:id,...values},'Засварыг хадгаллаа.');
      }});
    dialog.querySelector('[data-remove]').onclick=()=>{next=()=>confirmRemoval(event);dialog.close();};
    dialog.addEventListener('close',()=>next?.(),{once:true});
  }
  function formDialog(action) {
    const current = state;
    const sum = householdSummary(current);
    const plan = current.plan;
    const previous = sum.condition;
    let heading, content;
    if (action === 'condition') {
      heading='Өнөөдрийн ажиглалт';
      content=conditionFields(previous);
    } else if (action === 'plan') {
      heading='Хэрэглэх хуваарь';content=planForm(current,sum);
    } else if (action === 'stock' && plan) {
      heading='Нөөц нэмэх';
      const supplier=current.events.find(e=>e.type==='stock'&&e.product===plan.product&&e.supplier)?.supplier || '';
      content=`<p class="hh-form-hint">${esc(plan.product)} · Одоо ${quantity(current.stock,plan.unit)} байна.</p>`+
        stockFields(plan.unit,'',supplier);
    } else if (action === 'emptying') {
      heading='Соруулсан өдрөө бүртгэх';
      content=dateField('Соруулсан огноо',sum.today,'',sum.today);
    } else return;
    const id=crypto.randomUUID();
    const {fields}=openForm({heading, content, async onSubmit(fields) {
      const cmd={type:action,id};
      if(action==='plan')Object.assign(cmd,{product:fields.product.value.trim(),dose:fields.dose.valueAsNumber,unit:fields.unit.value,intervalDays:fields.intervalDays.valueAsNumber,nextDue:fields.nextDue.value,stock:fields.stock.valueAsNumber,expectedRevision:current.revision});
      if(action==='stock')Object.assign(cmd,{planId:plan.id,amount:fields.amount.valueAsNumber,supplier:fields.supplier.value.trim()});
      if(action==='emptying')cmd.date=fields.date.value;
      if(action==='condition')Object.assign(cmd,{smell:fields.smell.value,fill:fields.fill.value});
      await save(cmd,({condition:'Өнөөдрийн ажиглалтыг хадгаллаа.',plan:'Хэрэглэх хуваарийг хадгаллаа.',stock:'Нөөц нэмэгдлээ.',emptying:'Соруулсан өдрийг хадгаллаа.'})[action]);
    }});
    if(action === 'plan' && plan) {
      const resetQuantity=()=>{if(fields.unit.value !== plan.unit || fields.product.value.trim() !== plan.product) fields.stock.value='';};
      fields.unit.addEventListener('change',resetQuantity);
      fields.product.addEventListener('change',resetQuantity);
    }
  }

  async function onClick(event) {
    const control=event.target.closest('[data-hh],[data-page],[data-event]');
    if(!control || !host.contains(control))return;
    const action=control.dataset.hh;
    if(action==='exit'){onExit();return;}
    if(action==='retry'){refresh(true);return;}
    if(!state)return;
    if(action==='signin'){onSignIn();return;}
    if(action==='account'){onAccount();return;}
    if(action==='problem'){onProblem();return;}
    if(control.dataset.page){
      page=control.dataset.page;filter='all';limit=20;feedback='';undo=null;render(true);window.scrollTo({top:0,behavior:'instant'});return;
    }
    if(control.dataset.event){openRecord(control.dataset.event);return;}
    try {
      if(action==='undo') {
        const record=undo;
        if(record) {undo=null;await save({type:'remove',id:crypto.randomUUID(),event:record},'Тэмдэглэлийг буцаалаа.');}
      }
      else if(action==='report') { await onReport?.(); }
      else if(['scan','manual','backup'].includes(action)) {
        const onSave=entry=>save({type:'test',...entry},'Тестийн дүнг хадгаллаа.');
        if(action==='backup') onBackup({onRestored:next=>{state=next;render();tell('Нөөцөөс сэргээлээ.');onSaved?.();}});
        else (action==='scan' ? onScan : onTest)({onSave});
      } else if(action==='use' && state.plan && !saving) {
        saving=true;control.disabled=true;
        try{await save({type:'use',id:crypto.randomUUID(),planId:state.plan.id,due:state.plan.nextDue},'Хэрэглээг тэмдэглэж, нөөц болон дараагийн товыг шинэчиллээ.');}
        finally{saving=false;control.disabled=false;}
      } else if(action==='calendar' && state.plan) {
        const p=state.plan;
        await downloadCalendar([{id:p.id+'-'+p.nextDue,siteId:'home',due:p.nextDue,product:p.product,dose:p.dose,unit:p.unit,done:false}], [{id:'home',name:'Манай хашаа'}]);
        tell('Татсан файлыг утасныхаа хуанлид нээж товоо хадгална уу.');
      } else if(action==='remind') {
        const on=!remindersOn('home');
        await switchReminders('home',on,planReminders(state.plan));
        render();
        tell(on?'Сануулгыг асаалаа. Товлосон өдрийн 09:00 цагт мэдэгдэнэ.':'Сануулгыг унтраалаа.');
      } else if(action==='more'){limit+=20;render();}
      else formDialog(action);
    } catch(error) {tell(error.message);await refresh();}
  }

  host.addEventListener('click',onClick);
  host.addEventListener('change',event=>{
    if(event.target.matches('[data-hh-filter]')){filter=event.target.value;limit=20;render();host.querySelector('[data-hh-filter]')?.focus();}
  });
  function visibility(){if(document.visibilityState==='visible')refresh();}
  function connectivity(){render();}
  subscribeHome(()=>refresh());
  function back(event){if(page!=='house'){event.preventDefault();page='house';render(true);window.scrollTo(0,0);}}
  document.addEventListener('app:back',back);
  document.addEventListener('visibilitychange',visibility);
  window.addEventListener('online',connectivity);window.addEventListener('offline',connectivity);
  setInterval(()=>{if(document.visibilityState==='visible' && todayKey()!==stamp)refresh();},60000);
  refresh();
  return { refresh, tell };
}
