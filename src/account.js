// The windows for signing in, registering and managing an account. They use the same frame as every other window.
import { showContact } from './contact.js';
import { consentVersion, districts } from './data.js';
import { askCode, currentAccount, deleteAccount, enterCode, register, saveAccount } from './session.js';
import { esc } from './ui.js';
import { openDialog } from './workflows.js';

const consent = `<label class="wf-check"><input type="checkbox" name="consent" required>
  <span>Миний өрхийн тэмдэглэлийг ХөрсӨрхийн баг харж, хөрсний хяналтад ашиглахыг зөвшөөрч байна. <a href="/privacy.html" target="_blank" rel="noopener" data-policy>Нууцлалын бодлого</a></span></label>`;

/** Shows the policy over the window, so nothing typed in it is lost. */
async function showPolicy(event) {
  const link = event.target.closest('[data-policy]');
  if (!link) return;
  event.preventDefault();
  const text = await fetch(link.href).then(answer => answer.text(), () => '');
  const policy = new DOMParser().parseFromString(text, 'text/html').querySelector('.policy');
  if (!policy) return void open(link.href);
  policy.querySelector('h1').remove();
  showContact(policy);
  const { dialog } = openDialog('Нууцлалын бодлого', policy.querySelector('p').textContent, 'clipboard', '<div class="wf-policy"></div>',
    '<button class="wf-btn wf-primary" type="button" data-wf="cancel">Хаах</button>');
  policy.querySelector('p').remove();
  dialog.querySelector('.wf-policy').append(...policy.children);
  dialog.classList.add('hs-dialog');
}

const profileFields = (account, team) => `<label class="wf-field"><span>Нэр <small>заавал биш</small></span>
    <input name="name" maxlength="80" autocomplete="name" value="${esc(account?.name)}"></label>
  ${team ? '' : `<div class="wf-pair"><label class="wf-field"><span>Дүүрэг <small>заавал биш</small></span><select name="district"><option value="">Сонгоогүй</option>
    ${districts.map(name => `<option${name === account?.district ? ' selected' : ''}>${name}</option>`).join('')}</select></label>
    <label class="wf-field"><span>Хороо <small>заавал биш</small></span><input name="khoroo" type="number" min="1" max="50" step="1" inputmode="numeric" value="${account?.khoroo ?? ''}"></label></div>`}`;

const profileOf = (fields, account) => ({
  name: fields.name.value.trim(),
  district: fields.district ? fields.district.value : account?.district ?? '',
  khoroo: fields.khoroo ? (fields.khoroo.value === '' ? null : fields.khoroo.valueAsNumber) : account?.khoroo ?? null
});

/** `team` is the admins' version. Calls onDone(account) once the person is signed in. */
export function openSignIn({ team = false, onDone }) {
  const { dialog, form, save, showError } = openDialog(team ? 'Багийн орчинд нэвтрэх' : 'Нэвтрэх, бүртгүүлэх',
    team ? 'Админы эрхтэй и-мэйл хаягаар' : 'И-мэйл хаягаараа, нууц үггүйгээр', 'user', `
    <div data-step="email" class="wf-step">
      <p class="wf-tip">${team ? 'Эрхийг багийн үндсэн админ олгоно. Хаяг руу тань 6 оронтой код илгээнэ.'
        : 'Нэвтэрвэл тэмдэглэл тань хэд хэдэн утсанд ижил харагдаж, утсаа солиход алдагдахгүй. Багт тайлан автоматаар хүрнэ. Энэ утсан дээрх тэмдэглэл бүртгэлд тань нэмэгдэнэ.'}</p>
      <label class="wf-field"><span>И-мэйл хаяг</span><input name="email" type="email" maxlength="254" autocomplete="email" inputmode="email" autocapitalize="none" spellcheck="false" required></label></div>
    <div data-step="code" class="wf-step" hidden>
      <p class="wf-tip" data-sent></p>
      <label class="wf-field"><span>6 оронтой код</span><input name="code" class="wf-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" pattern="[0-9 ]{6,7}" required></label>
      <button type="button" class="wf-text-btn" data-again>Код дахин илгээх</button></div>
    <div data-step="profile" class="wf-step" hidden>
      <p class="wf-tip">Хаяг баталгаажлаа. Энэ нь шинэ бүртгэл байна.</p>${profileFields(null, team)}${consent}</div>`,
    '<button class="wf-btn" type="button" data-wf="cancel">Болих</button><button class="wf-btn wf-primary" type="submit">Код авах</button>');
  dialog.classList.add('hs-dialog');
  form.addEventListener('click', showPolicy);
  const fields = form.elements, submit = form.querySelector('[type="submit"]'), again = dialog.querySelector('[data-again]');
  let step = 'email', email = '', ticket = '', timer;

  function show(next) {
    step = next;
    for (const part of dialog.querySelectorAll('[data-step]')) {
      part.hidden = part.dataset.step !== next;
      // Fields of a hidden step must not hold back the form.
      for (const input of part.querySelectorAll('input,select')) input.disabled = part.hidden;
    }
    submit.textContent = { email: 'Код авах', code: 'Нэвтрэх', profile: 'Бүртгүүлэх' }[next];
    dialog.querySelector(`[data-step="${next}"] input`).focus();
  }
  function wait(seconds) {
    clearTimeout(timer);
    again.disabled = seconds > 0;
    again.textContent = seconds > 0 ? `Код дахин илгээх (${seconds})` : 'Код дахин илгээх';
    if (seconds > 0) timer = setTimeout(wait, 1000, seconds - 1);
  }
  async function send() {
    await askCode(email);
    dialog.querySelector('[data-sent]').textContent = `${email} хаяг руу код илгээлээ. Ирэхгүй бол спам хавтсаа шалгана уу.`;
    wait(30);
  }
  const attempt = async action => {
    if (form.inert) return;
    form.inert = true;
    showError('');
    try { await action(); } catch (error) { showError(error.message); } finally { form.inert = false; }
  };
  again.onclick = () => attempt(async () => { await send(); fields.code.value = ''; fields.code.focus(); });
  dialog.addEventListener('close', () => clearTimeout(timer), { once: true });
  const finish = account => { dialog.close(); onDone(account); };
  form.onsubmit = event => {
    event.preventDefault();
    if (step === 'email') attempt(async () => { email = fields.email.value.trim(); await send(); form.inert = false; show('code'); });
    else if (step === 'code') attempt(async () => {
      const answer = await enterCode(email, fields.code.value.replace(/\s/g, ''));
      if (answer.account) return finish(answer.account);
      ticket = answer.ticket;
      form.inert = false;
      show('profile');
    });
    else save(async () => {
      const account = await register({ ticket, ...profileOf(fields), consent: consentVersion });
      dialog.addEventListener('close', () => onDone(account), { once: true });
    });
  };
  show('email');
  return dialog;
}

/** Both sides already hold records of different households. Closing the window keeps everything. */
export const askJoin = (inAccount, onPhone) => new Promise(resolve => {
  const { dialog, form } = openDialog('Тэмдэглэлээ нэгтгэх үү?', 'Энэ утас болон бүртгэлд хоёуланд нь тэмдэглэл байна', 'layers',
    `<p class="wf-tip">Бүртгэлд ${inAccount}, энэ утсан дээр ${onPhone} тэмдэглэл байна. Нэг өрхийнх бол нэгтгэнэ үү. Өөр айлынх бол утсан дээрхийг арилгана уу. Арилгасныг сэргээх боломжгүй.</p>`,
    '<button class="wf-btn" type="button" data-drop>Утсан дээрхийг арилгах</button><button class="wf-btn wf-primary" type="submit">Нэгтгэх</button>');
  dialog.classList.add('hs-dialog');
  let keep = true;
  dialog.querySelector('[data-drop]').onclick = () => { keep = false; dialog.close(); };
  form.onsubmit = event => { event.preventDefault(); dialog.close(); };
  dialog.addEventListener('close', () => resolve(keep), { once: true });
});

/** `onLeave(everywhere)` and `onDeleted(erase)` look after the records on this phone. */
export function openAccount({ team = false, note = '', onSaved, onLeave, onDeleted }) {
  const account = currentAccount();
  const { dialog, form, save, showError } = openDialog('Миний бүртгэл', esc(account.email), 'user', `
    ${note ? `<p class="wf-tip">${esc(note)}</p>` : ''}
    ${profileFields(account, team)}
    ${account.consent ? '' : `<p class="wf-tip">Нууцлалын бодлого шинэчлэгдсэн байна. Уншаад зөвшөөрснөөр тэмдэглэл дахин илгээгдэнэ.</p>${consent}`}
    <button type="button" class="wf-text-btn" data-leave="here">Энэ утаснаас гарах</button>
    <button type="button" class="wf-text-btn" data-leave="everywhere">Бүх утаснаас гарах</button>
    <button type="button" class="wf-text-btn wf-remove" data-delete>Бүртгэлээ устгах</button>`,
    '<button class="wf-btn" type="button" data-wf="cancel">Хаах</button><button class="wf-btn wf-primary" type="submit">Хадгалах</button>');
  dialog.classList.add('hs-dialog');
  form.addEventListener('click', showPolicy);
  form.onsubmit = event => {
    event.preventDefault();
    save(async () => {
      await saveAccount({ ...profileOf(form.elements, account), ...(form.elements.consent?.checked ? { consent: consentVersion } : {}) });
      onSaved();
    });
  };
  for (const button of dialog.querySelectorAll('[data-leave]')) button.onclick = async () => {
    if (form.inert) return;
    form.inert = true;
    showError('');
    try { await onLeave(button.dataset.leave === 'everywhere'); dialog.close(); }
    catch (error) { showError(error.message); }
    finally { form.inert = false; }
  };
  dialog.querySelector('[data-delete]').onclick = () => { if (!form.inert) { dialog.close(); confirmDelete({ team, onDeleted }); } };
  return dialog;
}

function confirmDelete({ team, onDeleted }) {
  const { dialog, form, save } = openDialog('Бүртгэлээ устгах', 'Энэ үйлдлийг буцаах боломжгүй', 'alert', `
    <p class="wf-tip">Таны и-мэйл, нэр, байршил, өрхийн бүх тэмдэглэл серверээс бүрмөсөн устаж, бүх утаснаас гарна. ${team
      ? 'Админы эрх хасагдана. Багийн хяналтын цэг, тестийн бүртгэл багт үлдэнэ.' : 'Баг таны өрхийг цаашид харахгүй.'}</p>
    <label class="wf-check"><input type="checkbox" name="erase"><span>Энэ утсан дээрх өрхийн тэмдэглэлийг бас устгах</span></label>`,
    '<button class="wf-btn" type="button" data-wf="cancel">Болих</button><button class="wf-btn wf-delete" type="submit">Бүрмөсөн устгах</button>');
  dialog.classList.add('hs-dialog');
  form.onsubmit = event => {
    event.preventDefault();
    const erase = form.elements.erase.checked;
    save(async () => { await deleteAccount(); await onDeleted(erase); });
  };
}
