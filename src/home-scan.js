import { icon } from './icons.js';
import { openDialog, photoFields, photoReader } from './workflows.js';

function inputStep() {
  return `<section data-hs="input" class="hs-input">
    <div class="wf-mode" role="group" aria-label="Шалгах аргаа сонгох">
      <button type="button" data-hs="photo" aria-pressed="true">${icon('camera', 19)}Зураг + гараар</button>
      <button type="button" data-hs="manual" aria-pressed="false">${icon('layers', 19)}Гараар оруулах</button>
    </div>
    ${photoFields}
    <div class="hs-pads">
      <p class="hs-pad-hint">Энэ прототип зурагнаас өнгийг автоматаар уншихгүй, зургийг хадгалахгүй. Иж бүрдлийн өөрийн өнгөний лавлахтай тулгасан утгыг гараар оруулна.</p>
      <label><span>Фосфат (PO₄³⁻)</span><div><input name="phosphate" type="number" min="1" max="22.5" step="0.1" inputmode="decimal" required><small>Хандны уусмал · mg/L · 1–22.5</small></div></label>
      <label><span>Нитрат (NO₃⁻)</span><div><input name="nitrate" type="number" min="10" max="100" step="0.1" inputmode="decimal" required><small>Хандны уусмал · mg/L · 10–100</small></div></label>
      <label><span>pH</span><div><input name="ph" type="number" min="5" max="8.5" step="0.1" inputmode="decimal" required><small>5.0–8.5</small></div></label>
    </div>
    <label class="hs-kit"><span>Иж бүрдлийн нэр <small>заавал биш</small></span><input name="kit" type="text" maxlength="100" placeholder="Жишээ: шинжилгээний цаасан иж бүрдэл"></label>
  </section>
  <section data-hs="review" class="hs-review" aria-label="Тестийн дүн" hidden>
    <div class="hs-result"><span class="hs-result-icon">${icon('leaf',28)}</span><div><p data-hs="source"></p><h3 tabindex="-1">Гурван үзүүлэлтийн хураангуй</h3></div></div>
    <div class="hs-readings" data-hs="readings"></div>
    <p class="hs-next" data-hs="advice"></p>
    <p class="hs-caution">Эндхэн гарах зөвлөмж нь танай бодит цаасны calibration chart, үйлдвэрлэгчийн заавар, лабораторийн баталгаатай харьцуулж баталгаажуулах явцын эхний ээлжийн тойм юм.</p>
  </section>`;
}

export function openHouseholdTest({ onSave }) {
  const footer = `<button class="wf-btn" type="button" data-wf="cancel">Цуцлах</button>
    <button class="wf-btn" type="button" data-hs="back" hidden>Буцах</button>
    <button class="wf-btn wf-primary" type="submit" data-hs="submit">Дүн харах</button>`;
  const { dialog, form, save, showError } = openDialog(
    'Тестээ шалгах', 'Хашааны хөрсний тест', 'scan', inputStep(), footer
  );
  dialog.classList.add('hs-dialog');
  const part = key => dialog.querySelector(`[data-hs="${key}"]`);
  const panel = dialog.querySelector('[data-wf="photoPanel"]');
  const cancel = dialog.querySelector('[data-wf="cancel"]');
  const submit = part('submit');
  const id = crypto.randomUUID();
  let usePhoto = true;
  let record = null;
  const reader = photoReader(dialog, () => showError(''));

  panel.querySelector('.wf-empty strong').textContent = 'Гурван секторын цаасны тестийг зураглана уу';
  panel.querySelector('.wf-empty p').textContent = 'Сорьц бэлтгэх болон урвалын хугацаанд тухайн иж бүрдлийн зааврыг мөрдөнө. Зураг авсны дараа өнгөний лавлахаас уншсан утгыг гараар оруулна. Апп өнгийг автоматаар хэмжихгүй.';
  function setMethod(photo) {
    if (usePhoto === photo) return;
    reader.stopCamera();
    showError('');
    usePhoto = photo;
    part('photo').setAttribute('aria-pressed', String(photo));
    part('manual').setAttribute('aria-pressed', String(!photo));
    panel.hidden = !photo;
  }
  function phAdvice(value) {
    if (value < 6.5) return 'Хүчиллэг (pH < 6.5). Талбайн хэмжээ, ургамлын эрүүл мэндийг лабораторийн pH шинжилгээгээр давхар шалгана.';
    if (value <= 7.5) return 'Хэмжилтийн дагуу саармаг орчим (pH 6.5–7.5). Хамгийн түрүүнд ургамлын төрөлд тохирох сорьц, лабораторийн жишиг шаардлагатай.';
    return 'Шүлтлэг (pH > 7.5). Хандын бэлтгэл болон цаасан индикаторыг давах замаар давтан шалгана.';
  }
  function review(method) {
    const readings = {
      phosphate: form.elements.phosphate.valueAsNumber,
      nitrate: form.elements.nitrate.valueAsNumber,
      ph: form.elements.ph.valueAsNumber,
    };
    record = {
      id,
      date: new Date().toISOString(),
      method,
      status: 'unread',
      kit: form.elements.kit.value.trim(),
      readings,
      note: form.elements.note?.value?.trim() || 'Фосфат, нитрат, pH утгыг иж бүрдлийн өнгөний лавлахтай тулган гараар оруулсан.',
    };
    part('source').textContent = method === 'manual' ? 'Хэрэглэгчийн гараар оруулсан утга' : 'Зураг авсан · утгыг хэрэглэгч гараар оруулсан';
    part('readings').innerHTML = `
      <div><span>Фосфат</span><strong>${readings.phosphate} mg/L</strong><small>Хандны уусмал · өгүүлэлд судалсан PAD-ийн хүрээ 1–22.5 mg/L</small></div>
      <div><span>Нитрат</span><strong>${readings.nitrate} mg/L</strong><small>Хандны уусмал · өгүүлэлд судалсан PAD-ийн хүрээ 10–100 mg/L</small></div>
      <div><span>pH</span><strong>${readings.ph}</strong><small>${phAdvice(readings.ph)}</small></div>`;
    part('advice').textContent = 'Бэлдмэл, нунтаг шингэрүүлэлт нэмэхээс өмнө бүтээгдэхүүний шошго болон ургамлын сорьцтой лабораторийн шинжилгээг давхар шалгана. Фосфат, нитратыг үнэмлэхүй нөөц гэж тооцохгүй.';
    part('review').dataset.level = 'unread';
    part('review').hidden = part('back').hidden = false;
    part('input').hidden = cancel.hidden = true;
    submit.textContent = 'Дүнгээ хадгалах';
    showError('');
    part('review').querySelector('h3').focus();
  }
  part('photo').onclick = () => setMethod(true);
  part('manual').onclick = () => setMethod(false);
  part('back').onclick = () => {
    record = null;
    part('input').hidden = cancel.hidden = false;
    part('review').hidden = part('back').hidden = true;
    submit.textContent = 'Дүн харах';
    showError('');
    if (usePhoto) panel.querySelector('canvas').hidden ? panel.querySelector('[data-wf="camera"]').focus() : panel.querySelector('canvas').focus();
    else form.elements.phosphate.focus();
  };
  form.onsubmit = event => {
    event.preventDefault();
    if (record) {
      save(() => onSave(record));
      return;
    }
    if (usePhoto) {
      const preview = panel.querySelector('canvas');
      if (preview.hidden) {
        showError('Эхлээд гурван секторын цаасны тестийг зураг авна уу. Зураггүйгээр утга гаргахыг сонгоно уу.');
        panel.querySelector('[data-wf="camera"]').focus();
        return;
      }
      review('camera');
    } else {
      review('manual');
    }
  };
  const listeners = new AbortController();
  const leave = () => dialog.close();
  window.addEventListener('hashchange', leave, { signal: listeners.signal });
  window.addEventListener('pagehide', () => { reader.stopCamera(); leave(); }, { signal: listeners.signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) reader.stopCamera();
  }, { signal: listeners.signal });
  dialog.addEventListener('close', () => listeners.abort(), { once: true });
  return dialog;
}

const demoCases = {
  good: {
    title: 'А · Зөв гэрэлтүүлэгтэй зураг',
    summary: 'Жишээ хүснэгтэд өндөр итгэлцэлтэй гэж тэмдэглэсэн үр дүн.',
    rows: [
      ['Фосфат', '#8499CF', '12 mg/L', '7', 'Өндөр', 'Урьдчилсан жишээ утга'],
      ['Нитрат', '#EBAE67', '59 mg/L', '5', 'Өндөр', 'Урьдчилсан жишээ утга'],
      ['pH', '#7AAB6B', '6.85', '—', 'Өндөр', 'Урьдчилсан жишээ утга'],
    ],
  },
  lighting: {
    title: 'Б · Гэрэлтүүлэг муу зураг',
    summary: 'Жишээ хүснэгтэд нитратын өнгө тодорхойгүй тул дахин уншихаар тэмдэглэсэн.',
    rows: [
      ['Фосфат', '#BED4E5', '5 mg/L', '5', 'Өндөр', 'Урьдчилсан жишээ утга'],
      ['Нитрат', '#969696', '—', '104', 'Бага', 'Итгэлцэл бага · дахин зураг авах эсвэл гараар унших'],
      ['pH', '#BBCA5D', '6.04', '—', 'Өндөр', 'Урьдчилсан жишээ утга'],
    ],
  },
  outside: {
    title: 'В · Хүрээнээс гадуур жишээ',
    summary: 'Жишээ хүснэгтэд pH лавлах хүрээнээс давсан тул тоон утга өгөхгүй.',
    rows: [
      ['Фосфат', '#6688B9', '15 mg/L', '5', 'Өндөр', 'Урьдчилсан жишээ утга'],
      ['Нитрат', '#FDDAA7', '25 mg/L', '4', 'Өндөр', 'Урьдчилсан жишээ утга'],
      ['pH', '#4E65C4', '> 8.5', '14', 'Өндөр', 'Хүрээнээс дээш · тоон утга гаргахгүй'],
    ],
  },
};

function demoCaseMarkup(key) {
  const sample = demoCases[key] || demoCases.good;
  return `<div class="pad-demo-case">
    <h3>${sample.title}</h3>
    <p>${sample.summary}</p>
    <div class="pad-demo-rows">${sample.rows.map(([name, color, value, delta, confidence, output]) => `
      <article class="pad-demo-row">
        <span class="pad-demo-color" style="--pad-demo-color:${color}" aria-label="Жишээ өнгө ${color}"></span>
        <div><strong>${name}</strong><small>Жишээ RGB өнгө ${color} · хазайлт ${delta}</small></div>
        <div class="pad-demo-result"><strong>${value}</strong><small>${confidence} итгэлцэл · ${output}</small></div>
      </article>`).join('')}</div>
  </div>`;
}

export function openHouseholdPadDemo() {
  const body = `<aside class="pad-demo-notice" aria-label="Жишээ өгөгдлийн анхааруулга">
      <strong>ЖИШЭЭ ӨГӨГДӨЛ · БОДИТ ХӨРСНИЙ ХЭМЖИЛТ БИШ</strong>
      <p>Өнгө, хазайлт, утгууд нь зохиомол жишээ. Энэ цонх камерын зураг уншихгүй, бодит зөвлөгөө гаргахгүй, өрхийн бүртгэлд хадгалахгүй.</p>
    </aside>
    <label class="pad-demo-select"><span>Жишээ тохиолдол</span><select data-pad-demo-case>
      <option value="good">А · Зөв гэрэлтүүлэг</option>
      <option value="lighting">Б · Муу гэрэлтүүлэг</option>
      <option value="outside">В · Хүрээнээс гадуур</option>
    </select></label>
    <section data-pad-demo-results aria-live="polite">${demoCaseMarkup('good')}</section>
    <p class="pad-demo-footnote">Эдгээр зохиомол жишээг бодит PAD-ийн калибровк, бордооны зөвлөгөө, хөрсний үнэлгээнд ашиглаж болохгүй.</p>`;
  const { dialog, form } = openDialog(
    'PAD уншилтын жишээ демо',
    'Хариу тодорхойгүй үед дүнг хүчээр гаргахгүй байх урсгал',
    'scan',
    body,
    '<button class="wf-btn" type="button" data-wf="cancel">Хаах</button>',
  );
  form.querySelector('[data-pad-demo-case]').addEventListener('change', (event) => {
    form.querySelector('[data-pad-demo-results]').innerHTML = demoCaseMarkup(event.target.value);
  });
  return dialog;
}
