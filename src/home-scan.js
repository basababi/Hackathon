import { icon } from './icons.js';
import { evaluateReading } from './color-reading.js';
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

const demoSampleNames = {
  pTest: 'P сорьцын талбар', pLow: 'P лавлах · бага', pMedium: 'P лавлах · дунд', pHigh: 'P лавлах · өндөр',
  nTest: 'N сорьцын талбар', nLow: 'N лавлах · бага', nMedium: 'N лавлах · дунд', nHigh: 'N лавлах · өндөр',
  phTest: 'pH сорьцын талбар', phLow: 'pH лавлах · бага', phMedium: 'pH лавлах · дунд', phHigh: 'pH лавлах · өндөр',
};
const demoAnalytes = [
  { key: 'phosphate', name: 'Фосфат (P)', points: ['pTest', 'pLow', 'pMedium', 'pHigh'] },
  { key: 'nitrate', name: 'Нитрат (N)', points: ['nTest', 'nLow', 'nMedium', 'nHigh'] },
  { key: 'ph', name: 'pH', points: ['phTest', 'phLow', 'phMedium', 'phHigh'] },
];
const demoLevels = { low: 'Бага өнгөтэй ойролцоо', medium: 'Дунд өнгөтэй ойролцоо', high: 'Өндөр өнгөтэй ойролцоо', unread: 'Өнгийг ялгаж чадсангүй' };

function evaluatePadDemo(samples) {
  const results = demoAnalytes.map(({ key, name, points: [test, low, medium, high] }) => ({
    key,
    name,
    color: '#' + samples[test].rgb.map(value => value.toString(16).padStart(2, '0')).join('').toUpperCase(),
    ...evaluateReading({ test: samples[test], low: samples[low], medium: samples[medium], high: samples[high] }),
  }));
  const uncertain = results.some(result => result.issue);
  return {
    status: 'unread',
    issue: uncertain ? 'ambiguous' : null,
    results,
    message: uncertain
      ? 'Зарим талбарын өнгө тодорхойгүй байна. Тэмдэглэгээг өнгөт талбарын төвд шилжүүлж дахин унших эсвэл гараар сонгоно уу.'
      : 'Өнгүүдийг энэ зурагт байгаа зохиомол лавлахтай харьцууллаа. Энэ нь бодит хөрсний хэмжилт биш.',
  };
}

function demoScanMarkup(result) {
  return `<div class="pad-demo-scan-banner">Зураг дахь зохиомол лавлахтай өнгө харьцуулсан жишээ · mg/L утга биш</div>
    <div class="pad-demo-scan-rows">${result.results.map(row => `
      <article class="pad-demo-scan-row" data-level="${row.status}">
        <span class="pad-demo-color" style="--pad-demo-color:${row.color}" aria-label="Уншсан жишээ өнгө ${row.color}"></span>
        <div><strong>${row.name}</strong><small>${demoLevels[row.status]}</small><small>${row.issue ? row.message : 'Зургийн жишээ карттай харьцуулсан'}</small></div>
      </article>`).join('')}</div>
    <p class="pad-demo-footnote">Жишээ картын ангиллыг бордооны зөвлөгөө, хөрсний бодит үнэлгээ гэж ойлгож болохгүй.</p>`;
}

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
      <p>Өнгөний картын өнгө, утгууд зохиомол. Энд зураг дээрх өнгийг жишээ карттай харьцуулна; бодит агууламж, зөвлөгөө гаргахгүй, өрхийн бүртгэлд хадгалахгүй.</p>
    </aside>
    <p class="pad-demo-instruction">Зургаа оруулаад доорх 12 цэгийг дарааллаар тэмдэглэнэ: P сорьц ба P-ийн бага/дунд/өндөр лавлах, дараа нь N, pH.</p>
    ${photoFields}
    <section class="pad-demo-scan-output" data-pad-demo-scan-output aria-live="polite" hidden></section>
    <details class="pad-demo-presets"><summary>Баримтад өгсөн бэлэн жишээ тохиолдлууд</summary>
      <label class="pad-demo-select"><span>Жишээ тохиолдол</span><select data-pad-demo-case>
        <option value="good">А · Зөв гэрэлтүүлэг</option>
        <option value="lighting">Б · Муу гэрэлтүүлэг</option>
        <option value="outside">В · Хүрээнээс гадуур</option>
      </select></label>
      <section data-pad-demo-results aria-live="polite">${demoCaseMarkup('good')}</section>
      <p class="pad-demo-footnote">Эдгээр мөр нь зургийн уншилт биш, баримтад оруулсан зохиомол үр дүн юм.</p>
    </details>
    <p class="pad-demo-footnote">Эдгээр зохиомол жишээг бодит PAD-ийн калибровк, бордооны зөвлөгөө, хөрсний үнэлгээнд ашиглаж болохгүй.</p>`;
  const { dialog, form } = openDialog(
    'PAD уншилтын жишээ демо',
    'Хариу тодорхойгүй үед дүнг хүчээр гаргахгүй байх урсгал',
    'scan',
    body,
    '<button class="wf-btn" type="button" data-wf="cancel">Хаах</button>',
  );
  dialog.classList.add('hs-dialog', 'pad-demo-dialog');
  const panel = form.querySelector('[data-wf="photoPanel"]');
  panel.querySelector('.wf-empty strong').textContent = 'Зохиомол өнгөний картын зургийг оруулна уу';
  panel.querySelector('.wf-empty p').textContent = 'Зурагт P, N, pH-ийн сорьцын талбар болон тухайн мөр бүрийн бага, дунд, өндөр өнгөний лавлах бүтнээрээ харагдсан байх хэрэгтэй.';
  const scanOutput = form.querySelector('[data-pad-demo-scan-output]');
  photoReader(dialog, () => { scanOutput.hidden = true; }, result => {
    scanOutput.innerHTML = demoScanMarkup(result);
    scanOutput.hidden = false;
  }, { sampleNames: demoSampleNames, evaluate: evaluatePadDemo });
  form.querySelector('[data-pad-demo-case]').addEventListener('change', (event) => {
    form.querySelector('[data-pad-demo-results]').innerHTML = demoCaseMarkup(event.target.value);
  });
  return dialog;
}

function colorLabel(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (max < 42 || delta / max < 0.28) return 0;
  let hue;
  if (max === r) hue = 60 * (((g - b) / delta) % 6);
  else if (max === g) hue = 60 * ((b - r) / delta + 2);
  else hue = 60 * ((r - g) / delta + 4);
  if (hue < 0) hue += 360;
  if (hue < 28 || hue >= 335) return 1;
  if (hue >= 25 && hue < 70) return 4;
  if (hue >= 68 && hue < 168) return 2;
  if (hue >= 165 && hue <= 280) return 3;
  return 0;
}

function detectBioScanDemoCard(source, maxSide = 600) {
  const sourceWidth = source.videoWidth || source.naturalWidth || source.width;
  const sourceHeight = source.videoHeight || source.naturalHeight || source.height;
  if (!sourceWidth || !sourceHeight) return false;
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
  canvas.width = Math.max(1, Math.round(sourceWidth * scale));
  canvas.height = Math.max(1, Math.round(sourceHeight * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const width = canvas.width;
  const height = canvas.height;
  const labels = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < labels.length; i++, p += 4) {
    labels[i] = colorLabel(data[p], data[p + 1], data[p + 2]);
  }

  const visited = new Uint8Array(labels.length);
  const queue = new Int32Array(labels.length);
  const markers = [];
  const minimumArea = Math.max(36, Math.floor(labels.length * 0.00012));
  for (let color = 1; color <= 4; color++) {
    let largest = null;
    for (let start = 0; start < labels.length; start++) {
      if (labels[start] !== color || visited[start]) continue;
      let head = 0, tail = 0, sumX = 0, sumY = 0;
      queue[tail++] = start;
      visited[start] = 1;
      while (head < tail) {
        const index = queue[head++];
        const x = index % width;
        const y = Math.floor(index / width);
        sumX += x; sumY += y;
        const addNeighbor = next => {
          if (next < 0 || next >= labels.length || visited[next] || labels[next] !== color) return;
          visited[next] = 1;
          queue[tail++] = next;
        };
        if (x > 0) addNeighbor(index - 1);
        if (x < width - 1) addNeighbor(index + 1);
        if (y > 0) addNeighbor(index - width);
        if (y < height - 1) addNeighbor(index + width);
      }
      if (!largest || tail > largest.area) largest = { color, area: tail, x: sumX / tail, y: sumY / tail };
    }
    if (!largest || largest.area < minimumArea) return false;
    markers.push(largest);
  }

  const center = markers.reduce((point, marker) => ({ x: point.x + marker.x / 4, y: point.y + marker.y / 4 }), { x: 0, y: 0 });
  const ordered = [...markers].sort((a, b) => Math.atan2(a.y - center.y, a.x - center.x) - Math.atan2(b.y - center.y, b.x - center.x));
  const area = Math.abs(ordered.reduce((sum, point, index) => {
    const next = ordered[(index + 1) % ordered.length];
    return sum + point.x * next.y - next.x * point.y;
  }, 0)) / 2;
  if (area < labels.length * 0.035) return false;
  const sequence = ordered.map(marker => marker.color).join('');
  return ['1234', '2341', '3412', '4123', '1432', '4321', '3214', '2143'].includes(sequence);
}

export function openHouseholdBioScanDemo() {
  const body = `<aside class="pad-demo-notice bioscan-demo-notice">
      <strong>ХЯНАЛТТАЙ DEMO СОРЬЦ · ЖИНХЭНЭ ХӨРСНИЙ ХЭМЖИЛТ БИШ</strong>
      <p>Энэ нэг хэвлэмэл картыг уншиж, BioScan-ийн үр дүнгийн дэлгэцийг үзүүлнэ. Картын өнгө нь лабораториор баталгаажсан хэмжилт биш бөгөөд бодит сорьцын шинжилгээ гэж тайлагнахгүй.</p>
    </aside>
    <a class="bioscan-demo-print" href="/assets/bioscan-demo-card.svg" target="_blank" rel="noopener">BioScan demo картаа нээж хэвлэх ↗</a>
    <div class="bioscan-demo-actions">
      <button class="wf-btn bioscan-demo-camera" type="button" data-bioscan-start>${icon('camera', 19)}Камераар шууд уншуулах</button>
      <label class="wf-btn bioscan-demo-pick">${icon('upload', 19)}Зураг сонгох<input data-bioscan-upload type="file" accept="image/*"></label>
    </div>
    <input data-bioscan-camera type="file" accept="image/*" capture="environment" hidden>
    <div class="bioscan-live-wrap" data-bioscan-live-wrap hidden>
      <div class="bioscan-live-stage"><video data-bioscan-live-video muted playsinline></video><div class="bioscan-live-guide"><span>Картаа бүтнээр нь хүрээнд багтаа</span></div></div>
      <p class="bioscan-live-status" data-bioscan-camera-status aria-live="polite">Камерын дүрсийг хүлээж байна…</p>
      <button class="wf-btn bioscan-native-fallback" data-bioscan-native-open type="button" hidden>Утасны camera-р зураг авах</button>
      <button class="wf-text-button bioscan-stop-camera" data-bioscan-stop type="button">Камерыг зогсоох</button>
    </div>
    <figure class="bioscan-demo-preview" data-bioscan-preview hidden><img alt="Уншуулсан BioScan demo карт" data-bioscan-image></figure>
    <section class="bioscan-demo-output" data-bioscan-output aria-live="polite" hidden></section>`;
  const { dialog, form, showError } = openDialog(
    'BioScan · хяналттай demo',
    'Нэг тусгай demo картыг утсаар уншуулна',
    'scan',
    body,
    '<button class="wf-btn" type="button" data-wf="cancel">Хаах</button>',
  );
  dialog.classList.add('hs-dialog', 'pad-demo-dialog', 'bioscan-demo-dialog');
  const preview = form.querySelector('[data-bioscan-preview]');
  const image = form.querySelector('[data-bioscan-image]');
  const output = form.querySelector('[data-bioscan-output]');
  const liveWrap = form.querySelector('[data-bioscan-live-wrap]');
  const liveVideo = form.querySelector('[data-bioscan-live-video]');
  const cameraStatus = form.querySelector('[data-bioscan-camera-status]');
  const nativeOpen = form.querySelector('[data-bioscan-native-open]');
  let liveStream = null;
  let cameraFrame = 0;
  let cameraRun = 0;
  let objectUrl = '';
  const stopLiveCamera = () => {
    cameraRun++;
    if (cameraFrame) cancelAnimationFrame(cameraFrame);
    cameraFrame = 0;
    liveStream?.getTracks().forEach(track => track.stop());
    liveStream = null;
    liveVideo.pause();
    liveVideo.srcObject = null;
    liveWrap.hidden = true;
    startButton.disabled = false;
  };
  const onFile = file => {
    if (!file) return;
    if (!file.type?.startsWith('image/')) {
      showError('Зургийн файл сонгоно уу.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      showError('20 МБ хүртэл хэмжээтэй зураг сонгоно уу.');
      return;
    }
    stopLiveCamera();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(file);
    showError('');
    preview.hidden = false;
    output.hidden = true;
    image.onload = () => {
      if (!detectBioScanDemoCard(image)) {
        output.innerHTML = '<div class="bioscan-demo-unread"><strong>Demo карт танигдсангүй</strong><p>Картаа бүтнээр нь, дөрвөн өнгөт булангийн тэмдэгтэй нь кадрт багтаан дахин авна уу.</p></div>';
        output.hidden = false;
        return;
      }
      const scanTime = new Date().toLocaleString('mn-MN', { dateStyle: 'medium', timeStyle: 'short' });
      output.innerHTML = `<article class="bioscan-demo-result" data-level="high">
        <header class="bioscan-report-head">
          <div><span class="bioscan-report-kicker">BIOSCAN · ЖИШЭЭ КЕЙС B-01</span><h3>Өндөр эрсдэлийн ангилал</h3><p>Төслийн загварын улаан ангиллыг харуулж байна.</p></div>
          <span class="bioscan-risk-chip">УЛААН · DEMO</span>
        </header>
        <div class="bioscan-report-meta">
          <div><span>Зургийн танилт</span><strong>Амжилттай</strong></div>
          <div><span>Картын тоо</span><strong>1 · 1 жишээ кейс</strong></div>
          <div><span>Нянгийн тоо</span><strong>Хэмжээгүй</strong></div>
          <div><span>Зураг уншуулсан</span><strong>${scanTime}</strong></div>
        </div>
        <section class="bioscan-action-priority">
          <span class="bioscan-section-label">Хэрэв бодит сорьц улаан ангилалтай гарвал</span>
          <h4>Одоо хийх аюулгүй алхмууд</h4>
          <ol>
            <li><strong>Өртөлтийг багасга.</strong> Сэжигтэй хөрстэй шууд хүрэлцэхгүй, тухайн хэсэгт гутал өмс. Сорьцтой ажиллахдаа иж бүрдлийн хамгаалах зааврыг мөрдөж, боломжтой бол ус нэвтрэхгүй бээлий хэрэглээд гараа савантай усаар угаа.</li>
            <li><strong>Үр дүнг баталгаажуул.</strong> Шинэ сорьцыг төслийн төлөвлөсөн коли-титрийн лабораторийн аргатай тулгуул. Нэг өнгөт уншилтаар талбайг “цэвэр” эсвэл “бохир” гэж эцэслэн дүгнэхгүй.</li>
            <li><strong>BioHeal-ийг баталгаагүй тунгаар бүү хэрэглэ.</strong> Аюулгүй байдал, үр нөлөө болон зөвшөөрөгдсөн шошго батлагдсан үед л ахуйн хэрэглэх заавар гаргана.</li>
          </ol>
        </section>
        <section class="bioscan-pilot-plan">
          <div class="bioscan-pilot-heading"><div><span class="bioscan-section-label">Төслийн туршилтын санал</span><h4>BioHeal-ийн тунг хэрхэн харуулах вэ?</h4></div><strong>1–2 шахмал / 7 хоног</strong></div>
          <p>Энэ тоо төслийн баримтад пилотын санал байдлаар орсон; баталгаажсан хэрэглэгчийн тун биш. Пилотод зөвхөн удирдагч, лабораторийн баталсан протоколоор хэрэглэнэ.</p>
        </section>
        <section class="bioscan-monitoring-plan">
          <span class="bioscan-section-label">Пилотын хяналтын мөчлөг</span>
          <div class="bioscan-timeline"><span>Суурь хэмжилт</span><i aria-hidden="true"></i><span>Сар бүр</span><i aria-hidden="true"></i><span>Төгсгөлийн хэмжилт</span></div>
          <p>Нэг ижил сорьц авах зааврыг баримталж, өнгөний үр дүнг лабораторийн дүнтэй тулган тэмдэглэнэ. Төслийн баримтад энэ давтамж пилотын төлөвлөгөө гэж дурдсан.</p>
        </section>
        <details class="bioscan-evidence">
          <summary>Энэ зөвлөмжийн үндэслэл ба хязгаар</summary>
          <p>BioScan-ийн улаан/шар/ногоон босгыг лабораторийн коли-титртэй тулгах ажил төслийн дараагийн шатанд төлөвлөгдсөн. Баримтад ≥60 хос дээж дээр ≥80% тохирол нь зорилт гэж бичсэн; одоогоор баталгаажсан үзүүлэлт биш.</p>
          <p>Өрх бүрт хэдэн бодит PAD хэрэглэхийг төслийн материал тогтоогоогүй. Нэг demo карт нь зөвхөн нэг preset кейсийг үзүүлнэ; хашааг бүхэлд нь төлөөлөх сорьцын тоо биш.</p>
          <nav aria-label="Ариун цэврийн аюулгүй ажиллагааны эх сурвалж"><a href="https://www.cdc.gov/sth/about/index.html" target="_blank" rel="noopener">CDC · бохирдсон хөрстэй харьцах</a><a href="https://www.cdc.gov/global-water-sanitation-hygiene/about/workers_handlingwaste.html" target="_blank" rel="noopener">CDC · хүний хаягдалтай ажиллах</a></nav>
        </details>
        <p class="bioscan-demo-disclaimer"><strong>Demo гэдгийг анхаар:</strong> апп дөрвөн булангийн тэмдгээр картыг таньж, урьдчилан тохируулсан кейс харуулсан. Картын өнгөнөөс нян, коли-титр эсвэл бодит бохирдлын түвшин хэмжээгүй. Энэ үр дүн өрхийн бүртгэлд хадгалагдахгүй.</p>
      </article>`;
      output.hidden = false;
    };
    image.onerror = () => {
      output.innerHTML = '<div class="bioscan-demo-unread"><strong>Зургийг нээж чадсангүй</strong><p>Өөр зураг сонгоод дахин оролдоно уу.</p></div>';
      output.hidden = false;
    };
    image.src = objectUrl;
  };
  const cameraInput = form.querySelector('[data-bioscan-camera]');
  const uploadInput = form.querySelector('[data-bioscan-upload]');
  const startButton = form.querySelector('[data-bioscan-start]');
  const stopButton = form.querySelector('[data-bioscan-stop]');
  const finishLiveScan = () => {
    const width = liveVideo.videoWidth;
    const height = liveVideo.videoHeight;
    if (!width || !height) return;
    const scale = Math.min(1, 1400 / Math.max(width, height));
    const snapshot = document.createElement('canvas');
    snapshot.width = Math.max(1, Math.round(width * scale));
    snapshot.height = Math.max(1, Math.round(height * scale));
    snapshot.getContext('2d').drawImage(liveVideo, 0, 0, snapshot.width, snapshot.height);
    stopLiveCamera();
    showError('');
    preview.hidden = false;
    output.hidden = true;
    image.src = snapshot.toDataURL('image/jpeg', 0.94);
  };
  const startLiveCamera = async () => {
    stopLiveCamera();
    showError('');
    preview.hidden = true;
    output.hidden = true;
    liveWrap.hidden = false;
    nativeOpen.hidden = true;
    cameraStatus.textContent = 'Камерын зөвшөөрөл хүлээж байна…';
    const run = cameraRun;
    if (!navigator.mediaDevices?.getUserMedia) {
      cameraStatus.textContent = 'Энэ browser live camera-г дэмжихгүй байна. Доорх утасны camera сонголтыг ашиглана уу.';
      nativeOpen.hidden = false;
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 1280 } },
      });
      if (!dialog.open || run !== cameraRun) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      liveStream = stream;
      liveVideo.srcObject = stream;
      const videoTrack = stream.getVideoTracks()[0];
      try {
        const focusModes = videoTrack?.getCapabilities?.().focusMode;
        if (focusModes?.includes('continuous')) {
          await videoTrack.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
        }
      } catch { /* Continuous autofocus is optional and not supported by every mobile browser. */ }
      await liveVideo.play();
      if (run !== cameraRun) return;
      startButton.disabled = true;
      cameraStatus.textContent = 'Картаа бүтнээр нь хүрээнд багтаа. Апп автоматаар танина.';
      const startedAt = performance.now();
      let lastScanAt = 0;
      let lastHintAt = 0;
      let stableFrames = 0;
      let fallbackShown = false;
      const scanFrame = now => {
        if (run !== cameraRun || !liveStream) return;
        if (liveVideo.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && now - lastScanAt >= 300) {
          lastScanAt = now;
          const detected = detectBioScanDemoCard(liveVideo, 420);
          stableFrames = detected ? stableFrames + 1 : 0;
          if (stableFrames >= 3) {
            cameraStatus.textContent = 'Demo карт танигдлаа. Үр дүнг бэлдэж байна…';
            cameraFrame = 0;
            finishLiveScan();
            return;
          }
          if (now - lastHintAt > 1800) {
            cameraStatus.textContent = detected
              ? `Карт харагдлаа · хөдөлгөөнгүй барина уу (${stableFrames}/3)`
              : now - startedAt > 18000
                ? 'Одоогоор танигдсангүй. Дөрвөн буланг бүтэн харуулж, сүүдэр болон гялбааг багасгана уу.'
                : 'Дөрвөн өнгөт буланг бүтнээр нь харуулж, гэрэл жигд байлгана уу.';
            if (!detected && now - startedAt > 12000 && !fallbackShown) {
              nativeOpen.hidden = false;
              fallbackShown = true;
            }
            lastHintAt = now;
          }
        }
        cameraFrame = requestAnimationFrame(scanFrame);
      };
      cameraFrame = requestAnimationFrame(scanFrame);
    } catch (error) {
      if (run !== cameraRun) return;
      liveStream?.getTracks().forEach(track => track.stop());
      liveStream = null;
      liveVideo.srcObject = null;
      startButton.disabled = false;
      const messages = {
        NotAllowedError: 'Камерын зөвшөөрөл хаалттай байна. Messenger/browser-ийн site settings-ээс camera-г зөвшөөрөх эсвэл доорх утасны camera сонголтыг дарна уу.',
        NotFoundError: 'Ашиглах камер олдсонгүй. Зураг сонгох сонголтыг ашиглана уу.',
        NotReadableError: 'Камер өөр апп-д ашиглагдаж байна. Бусад camera аппыг хаагаад дахин оролдоно уу.',
        SecurityError: 'Энэ browser camera-д хандахыг хориглолоо. Хуудсыг HTTPS холбоосоор нээх эсвэл зураг оруулна уу.',
      };
      cameraStatus.textContent = messages[error?.name] || 'Live camera нээгдсэнгүй. Доорх утасны camera сонголт эсвэл зураг оруулахыг ашиглана уу.';
      nativeOpen.hidden = false;
    }
  };
  startButton.addEventListener('click', startLiveCamera);
  stopButton.addEventListener('click', () => {
    stopLiveCamera();
    startButton.disabled = false;
    nativeOpen.hidden = true;
    cameraStatus.textContent = 'Камер зогслоо. Камераа дахин асаах эсвэл зураг сонгож болно.';
    liveWrap.hidden = false;
  });
  nativeOpen.addEventListener('click', () => {
    stopLiveCamera();
    cameraInput.click();
  });
  cameraInput.addEventListener('change', event => {
    onFile(event.currentTarget.files?.[0]);
    event.currentTarget.value = '';
  });
  uploadInput.addEventListener('click', stopLiveCamera);
  uploadInput.addEventListener('change', event => {
    onFile(event.currentTarget.files?.[0]);
    event.currentTarget.value = '';
  });
  dialog.addEventListener('close', () => {
    stopLiveCamera();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }, { once: true });
  return dialog;
}
