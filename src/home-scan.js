import { icon } from './icons.js';
import { openDialog } from './workflows.js';

const body = `<section data-hs="input" class="hs-input">
    <div class="hs-pads">
      <p class="hs-pad-hint">Иж бүрдлийнхээ өнгөний лавлахтай тулгаж уншсан утгаа оруулна уу. Сорьц бэлтгэх, унших хугацааг иж бүрдлийн заавраас харна.</p>
      <label><span>Фосфат (PO₄³⁻)</span><div><input name="phosphate" type="number" min="1" max="22.5" step="0.1" inputmode="decimal" required><small>Хандны уусмал · mg/L · 1–22.5</small></div></label>
      <label><span>Нитрат (NO₃⁻)</span><div><input name="nitrate" type="number" min="10" max="100" step="0.1" inputmode="decimal" required><small>Хандны уусмал · mg/L · 10–100</small></div></label>
      <label><span>pH</span><div><input name="ph" type="number" min="5" max="8.5" step="0.1" inputmode="decimal" required><small>5.0–8.5</small></div></label>
    </div>
    <label class="hs-kit"><span>Иж бүрдлийн нэр <small>заавал биш</small></span><input name="kit" type="text" maxlength="100" placeholder="Савлагаан дээрх нэр"></label>
  </section>
  <section data-hs="review" class="hs-review" aria-label="Тестийн дүн" hidden>
    <div class="hs-result"><span class="hs-result-icon">${icon('leaf', 28)}</span><div><p>Гараар оруулсан утга</p><h3 tabindex="-1">Гурван үзүүлэлтийн хураангуй</h3></div></div>
    <div class="hs-readings" data-hs="readings"></div>
    <p class="hs-caution">Түргэвчилсэн тестийн дүн лабораторийн шинжилгээг орлохгүй. Шийдвэр гаргахын өмнө давтан шалгаж, шаардлагатай бол лабораториор баталгаажуулна уу.</p>
  </section>`;

function phText(value) {
  if (value < 6.5) return 'Хүчиллэг тал руу · 6.5-аас бага';
  return value <= 7.5 ? 'Саармаг орчим · 6.5–7.5' : 'Шүлтлэг тал руу · 7.5-аас их';
}

/** `values` is a saved test whose numbers are being corrected. */
export function openHouseholdTest({ onSave, values }) {
  const { dialog, form, save } = openDialog(values ? 'Тестийн дүн засах' : 'Тестийн дүн оруулах', 'Хашааны хөрсний тест', 'clipboard', body,
    `<button class="wf-btn" type="button" data-wf="cancel">Цуцлах</button>
     <button class="wf-btn" type="button" data-hs="back" hidden>Буцах</button>
     <button class="wf-btn wf-primary" type="submit" data-hs="submit">Дүн харах</button>`);
  dialog.classList.add('hs-dialog');
  const part = key => dialog.querySelector(`[data-hs="${key}"]`);
  const fields = form.elements;
  const id = crypto.randomUUID();
  let record = null;
  if (values) {
    for (const [name, value] of Object.entries(values.readings)) fields[name].value = value;
    fields.kit.value = values.kit;
  }

  function step(reviewing) {
    part('input').hidden = dialog.querySelector('[data-wf="cancel"]').hidden = reviewing;
    part('review').hidden = part('back').hidden = !reviewing;
    part('submit').textContent = reviewing ? 'Дүнгээ хадгалах' : 'Дүн харах';
    (reviewing ? part('review').querySelector('h3') : fields.phosphate).focus();
  }
  part('back').onclick = () => { record = null; step(false); };
  form.onsubmit = event => {
    event.preventDefault();
    if (record) { save(() => onSave(record)); return; }
    const readings = { phosphate: fields.phosphate.valueAsNumber, nitrate: fields.nitrate.valueAsNumber, ph: fields.ph.valueAsNumber };
    record = {
      id, ...(values ? { replaces: values.id } : { date: new Date().toISOString() }), method: 'manual', status: 'unread', kit: fields.kit.value.trim(), readings,
      note: 'Иж бүрдлийн өнгөний лавлахтай тулган гараар оруулсан.',
    };
    part('readings').innerHTML = `
      <div><span>Фосфат</span><strong>${readings.phosphate} mg/L</strong><small>Хандны уусмал</small></div>
      <div><span>Нитрат</span><strong>${readings.nitrate} mg/L</strong><small>Хандны уусмал</small></div>
      <div><span>pH</span><strong>${readings.ph}</strong><small>${phText(readings.ph)}</small></div>`;
    step(true);
  };
  return dialog;
}
