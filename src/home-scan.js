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
  if (r > 105 && r > g * 1.32 && r > b * 1.24) return 1;
  if (g > 82 && g > r * 1.22 && g > b * 1.08) return 2;
  if (b > 92 && b > r * 1.22 && b > g * 1.08) return 3;
  if (r > 105 && g > 95 && b < Math.min(r, g) * 0.72 && Math.abs(r - g) < 110) return 4;
  return 0;
}

function detectBioScanDemoCard(image) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 600 / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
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

function formatBioScanTime(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ulaanbaatar",
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const part = type => parts.find(item => item.type === type)?.value || "";
  return `${part("year")}.${part("month")}.${part("day")} · ${part("hour")}:${part("minute")} УБ`;
}

function bioscanResultMarkup(scanTime) {
  const mode = {
    level: 3,
    label: 'Өндөр · 3-р түвшин',
    shortLabel: 'Өндөр',
    headline: 'Анхаарах түвшин · Арчилгаа шаардлагатай',
    plainSummary: 'Үнэр болон бохирдлын ачаалал өндөр бүсэд байгаа тул био-бэлдмэл хийж задралыг дэмжих жишээ төлөвлөгөө гарлаа.',
    color: 'high',
    range: { ammonium: '150–250', nitrate: '80–150', ph: '8.2–8.6' },
    dose: '2 шахмал',
    doseDetail: '50 г/шахмал · нийт 100 г',
    interval: '5 хоног тутам',
    duration: '6 долоо хоног',
    retest: '7 хоногийн дараа',
    advice: 'Өндөр түвшний demo жишээ. Бэлдмэлийн хуваарийг мөрдөж, товлосон өдөр дахин хэмжинэ.',
  };
  const indicators = [
    {
      key: 'ammonium',
      plainTitle: 'Үнэрийн ачаалал',
      chemName: 'Аммони · NH₄⁺',
      statusText: 'Өндөр',
      tone: 'high',
      value: `${mode.range.ammonium} мг/л`,
      meaning: 'Хурц үнэр гарах, органик задрал удаашрах түвшинд байна.',
      safeLabel: 'Зорилтот бүс: < 50 мг/л',
      currentLabel: `Одоо: ${mode.range.ammonium} мг/л`,
      // Visual track: 0–250 mg/L scale (green safe zone 0–22%, warning 22–56%, high 56–100%).
      trackStyle: '--safe-start:0%;--safe-end:22%;--warn-end:56%;--marker-start:60%;--marker-end:96%;',
      ticks: ['0 · Бага', '50 · Хэвийн', '150+', '250 мг/л'],
    },
    {
      key: 'nitrate',
      plainTitle: 'Бохирдлын хуримтлал',
      chemName: 'Нитрат · NO₃⁻',
      statusText: 'Их',
      tone: 'high',
      value: `${mode.range.nitrate} мг/л`,
      meaning: 'Хөрсөнд шим тэжээл болон бохирдлын үлдэгдэл их хуримтлагджээ.',
      safeLabel: 'Зорилтот бүс: < 40 мг/л',
      currentLabel: `Одоо: ${mode.range.nitrate} мг/л`,
      // Visual track: 0–160 mg/L scale (green safe zone 0–25%, warning 25–50%, high 50–100%).
      trackStyle: '--safe-start:0%;--safe-end:25%;--warn-end:50%;--marker-start:52%;--marker-end:94%;',
      ticks: ['0 · Бага', '40 · Хэвийн', '80+', '150 мг/л'],
    },
    {
      key: 'ph',
      plainTitle: 'Хөрсний орчин',
      chemName: 'Хүчиллэг / шүлтлэг · pH',
      statusText: 'Шүлтлэг',
      tone: 'medium',
      value: `${mode.range.ph} pH`,
      meaning: 'Шүлтлэг тал руугаа хэлбийсэн тул ашигтай нянгийн идэвх суларч болзошгүй.',
      safeLabel: 'Тохиромжтой орчин: 6.5–7.5 pH',
      currentLabel: `Одоо: ${mode.range.ph} pH`,
      // Visual pH track: 5.0 to 9.0 (safe middle 6.5–7.5 sits at 37.5%–62.5%; 8.2–8.6 sits at 80%–90%).
      trackStyle: '--safe-start:37.5%;--safe-end:62.5%;--marker-start:78%;--marker-end:92%;',
      ticks: ['5.0 Хүчиллэг', '6.5–7.5 Хэвийн', '9.0 Шүлтлэг'],
      isCenterSafe: true,
    },
  ];
  const circumference = 2 * Math.PI * 40;
  const scale = [
    ['1', 'Бага', 'Хэвийн', 'low'],
    ['2', 'Дунд', 'Ажиглах', 'medium'],
    ['3', 'Өндөр', 'Арчлах', 'high'],
    ['4', 'Маш өндөр', 'Яаралтай', 'critical'],
  ].map(([level, label, hint, tone]) => {
    const isCurrent = level === String(mode.level);
    const isReached = Number(level) <= mode.level;
    return `<li class="bioscan-level-step${isReached ? ' is-reached' : ''}${isCurrent ? ' is-active' : ''}" data-tone="${tone}"${isCurrent ? ' aria-current="step"' : ''}>
      <span class="bioscan-stage-node">${level}</span>
      <strong>${label}</strong>
      <small>${hint}</small>
    </li>`;
  }).join('');

  const indicatorCards = indicators.map(item => `
    <article class="bioscan-metric-card" data-tone="${item.tone}">
      <div class="bioscan-metric-top">
        <div class="bioscan-metric-title">
          <strong>${item.plainTitle}</strong>
          <small>${item.chemName}</small>
        </div>
        <span class="bioscan-metric-badge" data-tone="${item.tone}">${item.statusText}</span>
      </div>
      <p class="bioscan-metric-meaning">${item.meaning}</p>
      <div class="bioscan-meter${item.isCenterSafe ? ' is-center-safe' : ''}" style="${item.trackStyle}" aria-label="${item.plainTitle}: ${item.currentLabel}, ${item.safeLabel}">
        <div class="bioscan-meter-bar">
          <span class="bioscan-meter-safe" title="${item.safeLabel}"></span>
          <span class="bioscan-meter-range"></span>
        </div>
        <div class="bioscan-meter-ticks">
          ${item.ticks.map(t => `<span>${t}</span>`).join('')}
        </div>
      </div>
      <div class="bioscan-metric-foot">
        <span class="bioscan-metric-safe">${item.safeLabel}</span>
        <strong class="bioscan-metric-num">${item.value}</strong>
      </div>
    </article>`).join('');

  return `<article class="bioscan-demo-result" data-level="${mode.color}">
    <header class="bioscan-report-head" data-level="${mode.color}">
      <div class="bioscan-report-copy">
        <div class="bioscan-head-badges">
          <span class="bioscan-report-kicker">BioScan · demo кейс B-03</span>
          <span class="bioscan-demo-pill">Бодит хэмжилт биш</span>
        </div>
        <h3>${mode.headline}</h3>
        <p>${mode.plainSummary}</p>
        <div class="bioscan-head-tags">
          <span class="bioscan-risk-chip" data-level="${mode.color}">${mode.label}</span>
        </div>
      </div>
      <div class="bioscan-gauge" role="img" aria-label="Дөрвөн түвшнээс гурав дахь жишээ ангилал">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle class="bioscan-gauge-track" cx="50" cy="50" r="40"></circle>
          <circle class="bioscan-gauge-value" cx="50" cy="50" r="40" stroke-dasharray="${(circumference * mode.level / 4).toFixed(2)} ${circumference.toFixed(2)}" transform="rotate(-90 50 50)"></circle>
        </svg>
        <span class="bioscan-gauge-label"><strong>${mode.level}</strong><small>/ 4</small></span>
      </div>
    </header>

    <div class="bioscan-report-meta">
      <div><span class="bioscan-meta-icon">${icon('check', 16)}</span><span><small>Карт танилт</small><strong>Амжилттай</strong></span></div>
      <div><span class="bioscan-meta-icon">${icon('clock', 16)}</span><span><small>Скан хийсэн · Улаанбаатар</small><strong>${scanTime}</strong></span></div>
    </div>

    <section class="bioscan-level-summary" data-level="${mode.color}">
      <div class="bioscan-level-heading">
        <div>
          <span class="bioscan-section-label">ЕРӨНХИЙ ҮНЭЛГЭЭ</span>
          <h4>4 шатлалт ангиллын 3-р шат</h4>
          <p>1–2-р түвшин нь хэвийн, харин 3-р түвшин нь үнэр ба бохирдол хуримтлагдсан тул арчилгаа эхлүүлэх дохио юм.</p>
        </div>
      </div>
      <ol class="bioscan-level-scale" aria-label="Төслийн дөрвөн түвшний ангилал">${scale}</ol>

      <div class="bioscan-reading-panel">
        <div class="bioscan-reading-head">
          <div>
            <span class="bioscan-section-label">ЭНГИЙН ТАЙЛБАР</span>
            <strong>Юу нь өндөр гарсан бэ?</strong>
          </div>
          <span class="bioscan-range-note">Жишээ лавлах утга</span>
        </div>
        <p class="bioscan-reading-intro">Тоонуудыг хэвийн бүстэй харьцуулж зураасаар харуулав. Ногоон хэсэг нь тохиромжтой түвшин, улбар шар нь одоогийн жишээ байрлал.</p>
        <div class="bioscan-metric-list" aria-label="Үзүүлэлт бүрийн энгийн тайлбар">${indicatorCards}</div>
        <details class="bioscan-range-details">
          <summary>Эдгээр тоо хаанаас гарсан бэ?</summary>
          <p>Эдгээр нь төслийн ангиллын хүснэгтэд 3-р түвшинд өгсөн жишиг хязгаарууд юм. Камер зурагнаас аммони, нитрат эсвэл pH-ийн бодит тоон утга хэмжээгүй.</p>
        </details>
      </div>
    </section>

    <section class="bioscan-next-steps" data-level="${mode.color}">
      <span class="bioscan-section-label">ОДОО ЯАХ ВЭ?</span>
      <h4>Хэрэглэх ба дахин шалгах төлөвлөгөө</h4>
      <article class="bioscan-step-card is-primary-step">
        <span class="bioscan-step-number">1</span>
        <div>
          <small>Био-бэлдмэл хийх (жишээ хуваарь)</small>
          <strong>${mode.dose} · ${mode.interval}</strong>
          <div class="bioscan-step-chips">
            <span>1 шахмал = 50 г</span>
            <span>Нийт 100 г/удаа</span>
            <span>Хугацаа: ${mode.duration}</span>
          </div>
          <p>Тогтмол хийснээр үнэр буурч, органик задрал жигдэрнэ.</p>
        </div>
      </article>
      <article class="bioscan-step-card">
        <span class="bioscan-step-number">2</span>
        <div>
          <small>Үр дүнгээ нягтлах</small>
          <strong>${mode.retest} дахин шалгах</strong>
          <p>Ижил цэгээс шинэ сорьц авч, түвшин буурсан эсэхийг харьцуулна.</p>
        </div>
      </article>
    </section>

    <div class="bioscan-support-actions" aria-label="Зөвлөгөө авах сонголтууд">
      <button class="wf-btn wf-primary" type="button" data-bioscan-open-advice aria-expanded="false">Онлайн зөвлөгөөтэй танилцах</button>
      <a class="wf-btn bioscan-call-button" href="tel:+97689706917">Шууд залгаж зөвлөгөө авах · 8970-6917</a>
    </div>

    <section class="bioscan-online-advice" data-bioscan-online-advice hidden>
      <span class="bioscan-section-label">BIOSCAN · ОНЛАЙН ЗӨВЛӨГӨӨ</span>
      <h4>${mode.label} үед анхаарах нь</h4>
      <p>${mode.advice}</p>
      <ol>
        <li>Бэлдмэлийг хэрэглэхдээ бүтээгдэхүүний шошго болон хамгаалах зааврыг мөрдөнө.</li>
        <li>${mode.retest} ижил цэгээс шинэ сорьц авч хэмжилтийг давтана.</li>
        <li>Түвшин буурахгүй эсвэл улам өсвөл лабораторийн шинжилгээгээр баталгаажуулж, мэргэжлийн зөвлөгөө авна.</li>
      </ol>
    </section>

    <details class="bioscan-evidence">
      <summary>Карт хэрхэн танигдсан бэ?</summary>
      <p>Картын дөрвөн булангийн өнгөт маркер олдсон. Тусгай demo карт танигдахад систем урьдчилан тохируулсан жишээ кейсийг харуулдаг; өнгөнөөс хөрсний бодит агууламж тооцоогүй.</p>
    </details>

    <p class="bioscan-demo-disclaimer"><strong>Demo хязгаар:</strong> Камер картын тэмдэглэгээг таньсан. Дээрх 3-р түвшин, лавлах хүрээ болон хэрэглэх хуваарь нь жишээ мэдээлэл юм.</p>
  </article>`;
}
export function openHouseholdBioScanDemo() {
  const body = `<aside class="pad-demo-notice bioscan-demo-notice">
      <strong>DEMO КАРТ · БОДИТ ХӨРСНИЙ ХЭМЖИЛТ БИШ</strong>
      <p>Картаа таньсны дараа 3-р түвшний жишээ зөвлөмжийг харуулна.</p>
    </aside>
    <a class="bioscan-demo-print" href="/assets/bioscan-demo-card.svg" target="_blank" rel="noopener">BioScan demo картаа нээж хэвлэх ↗</a>
    <div class="bioscan-demo-actions">
      <label class="wf-btn bioscan-demo-pick">${icon('camera', 19)}Камераар зураг авах<input data-bioscan-camera type="file" accept="image/*" capture="environment"></label>
      <label class="wf-btn bioscan-demo-pick">${icon('upload', 19)}Зураг сонгох<input data-bioscan-upload type="file" accept="image/*"></label>
    </div>
    <p class="pad-demo-instruction">Картаа бүхэлд нь дөрвөн өнгөт булангийн тэмдэгтэй нь зурагт багтаана. Энэ demo карт танигдвал үр дүн дэлгэцэнд шууд гарна.</p>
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
  let objectUrl = '';
  const onFile = file => {
    if (!file || !file.type.startsWith('image/')) {
      showError('Зургийн файл сонгоно уу.');
      return;
    }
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
      const scanTime = formatBioScanTime();
      output.innerHTML = bioscanResultMarkup(scanTime);
      output.hidden = false;
      const adviceBtn = output.querySelector('[data-bioscan-open-advice]');
      adviceBtn.addEventListener('click', () => {
        const advice = output.querySelector('[data-bioscan-online-advice]');
        const opening = advice.hidden;
        advice.hidden = !opening;
        adviceBtn.setAttribute('aria-expanded', String(opening));
        if (opening) advice.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    };
    image.onerror = () => {
      output.innerHTML = '<div class="bioscan-demo-unread"><strong>Зургийг нээж чадсангүй</strong><p>Өөр зураг сонгоод дахин оролдоно уу.</p></div>';
      output.hidden = false;
    };
    image.src = objectUrl;
  };
  for (const input of [form.querySelector('[data-bioscan-camera]'), form.querySelector('[data-bioscan-upload]')]) {
    input.addEventListener('change', event => {
      onFile(event.currentTarget.files?.[0]);
      event.currentTarget.value = '';
    });
  }
  dialog.addEventListener('close', () => { if (objectUrl) URL.revokeObjectURL(objectUrl); }, { once: true });
  return dialog;
}
