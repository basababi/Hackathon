// «Асуудал мэдээлэх»: a letter that the person sees whole and sends from their own mail app.
// The errors that errors.js remembered leave the phone only inside that letter.
import { contactEmail } from './contact.js';
import { pageName, savedErrors } from './errors.js';
import { aboutPhone, inApp, shareText } from './native.js';
import { esc } from './ui.js';
import { openDialog } from './workflows.js';

/** What the team needs to find the problem. Nothing that the person recorded is in it. */
export async function problemDetails() {
  const { platform, version, model, system } = await aboutPhone();
  return [
    `Апп: ХөрсӨрх ${version ? `${version} · ${platform}` : 'вэб'}`,
    model && 'Утас: ' + model,
    'Систем: ' + system,
    `Хэсэг: ${pageName()} · ${innerWidth} × ${innerHeight} · ${navigator.onLine ? 'онлайн' : 'офлайн'}`,
    ...savedErrors().map(row => `Алдаа ${row.at} ${row.page} ${row.text}`)
  ].filter(Boolean).join('\n');
}
const subject = 'ХөрсӨрх: асуудал';
export const letterLink = text => `mailto:${contactEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;

export async function openReport() {
  const details = await problemDetails();
  const other = inApp ? 'Хуваалцах' : 'Хуулах';
  const { dialog, form, showError } = openDialog('Асуудал мэдээлэх', esc(contactEmail), 'help', `
    <label class="wf-field"><span>Юу болсон бэ?</span><textarea name="text" rows="4" maxlength="1000" placeholder="Юу хийж байхад юу болсныг бичнэ үү" required></textarea></label>
    <p class="wf-tip">Доорх мэдээлэл захидалд хавсарна. Өрхийн тэмдэглэл орохгүй. Захидлыг та өөрөө илгээнэ.</p>
    <pre class="wf-pre">${esc(details)}</pre>
    <p class="wf-tip" data-report="status" role="status" hidden></p>`,
    `<button class="wf-btn" type="button" data-report="pass">${other}</button><button class="wf-btn wf-primary" type="submit">Захидал нээх</button>`);
  dialog.classList.add('hs-dialog');
  const status = dialog.querySelector('[data-report="status"]');
  const say = message => { status.textContent = message; status.hidden = !message; if (message) status.scrollIntoView({ block: 'nearest' }); };
  const letter = () => form.elements.text.value.trim() + '\n\n---\n' + details;
  dialog.querySelector('[data-report="pass"]').onclick = async () => {
    if (!form.reportValidity()) return;
    showError('');
    try {
      const done = await shareText(subject, `${contactEmail}\n\n${letter()}`);
      say(done && `Бичвэрийг ${done}.`);
    } catch (error) { showError(error.message); }
  };
  form.onsubmit = event => {
    event.preventDefault();
    const link = document.createElement('a');
    link.href = letterLink(letter());
    link.click();
    // On a phone without a mail app nothing opens.
    say(`Захидал нээгдээгүй бол «${other}» товчийг дарна уу.`);
  };
}
