import { icon } from './icons.js';
import { BIOSCAN_KIT } from './kits.js';
import { combineReadings, readCard } from './card-reader.js';
import { blankPoster, cameraProblem, inApp, shareAsset } from './native.js';
import { fieldDateTime } from './schedule.js';
import { openDialog } from './workflows.js';

const FRAMES = 5;
const tones = ['low', 'medium', 'high', 'critical'];
const levelNames = ['Бага', 'Дунд', 'Өндөр', 'Маш өндөр'];
const phNames = ['Хүчиллэг', 'Сул хүчиллэг', 'Саармаг', 'Сул шүлтлэг', 'Шүлтлэг'];
const phTones = ['high', 'medium', 'low', 'medium', 'high'];
const headlines = [
  'Картын хамгийн бага шатлал',
  'Ажиглах шатлал · Дахин шалгаарай',
  'Анхаарах шатлал · Арчилгаагаа нягтлаарай',
  'Хамгийн өндөр шатлал · Мэргэжлийн хүнд хандаарай',
];
const problems = {
  empty: 'Энэ нүхэнд тестийн цаас алга. Цаасаа хар тэмдгийг бүтэн далдалж тавиарай.',
  uneven: 'Цаасны өнгө жигд биш байна. Ирмэг, толбо, гялбаагүй хэсгийг нүхний голд тавиарай.',
  outside: 'Энэ өнгө картын шатлалд таарахгүй байна. Тестийн цаас, унших хугацаагаа шалгаарай.',
  unsteady: 'Зураг бүрд өөр уншигдлаа. Утсаа хөдөлгөөнгүй барьж дахин оролдоорой.',
};
const uploadGlyph = '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4m-5 5 5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>';

export function stepText({ position, step }) {
  const low = Math.floor(position);
  return Math.abs(position - Math.round(position)) <= 0.25 ? `${step}-р шатлал` : `${low + 1}–${low + 2}-р шатлалын хооронд`;
}

// The highest step among the pollution indicators. pH has no better or worse end.
export function overallStep(results, kit = BIOSCAN_KIT) {
  const steps = results.filter(row => row.state === 'read' && kit.analytes.find(item => item.key === row.key)?.levels).map(row => row.step);
  return steps.length ? Math.max(...steps) : null;
}

export function scanRecord(reading, { id, method, date = new Date(), kit = BIOSCAN_KIT }) {
  const results = reading.results.filter(row => row.state === 'read')
    .map(({ key, position, step, lab }) => ({ key, position: Math.round(position * 100) / 100, step, lab }));
  const step = overallStep(reading.results, kit);
  return {
    id, method, date: date.toISOString(), kit: kit.name,
    // An uncalibrated scale names a printed step. It must not raise or clear a soil warning.
    status: kit.calibrated && step ? ['low', 'medium', 'high', 'high'][step - 1] : 'unread',
    note: 'Картын лавлах өнгөтэй харьцуулсан уншилт.' + (kit.calibrated ? '' : ' Лабораторийн баталгаажуулалт хийгдээгүй.'),
    scan: { card: kit.id, calibrated: kit.calibrated, results },
  };
}

function metric(analyte, result) {
  const head = badge => `<div class="bioscan-metric-top"><div class="bioscan-metric-title"><strong>${analyte.title}</strong><small>${analyte.chem}</small></div>${badge}</div>`;
  if (result.state !== 'read') {
    return `<article class="bioscan-metric-card" data-tone="medium">${head('<span class="bioscan-metric-badge" data-tone="medium">Уншигдсангүй</span>')}<p class="bioscan-metric-meaning">${problems[result.state]}</p></article>`;
  }
  const { levels, steps } = analyte;
  const tone = (levels ? tones : phTones)[result.step - 1];
  const name = (levels ? levelNames : phNames)[result.step - 1];
  const place = result.position / (steps.length - 1) * 100;
  const track = levels ? '--safe-start:0%;--safe-end:17%;--warn-end:50%;' : '--safe-start:37.5%;--safe-end:62.5%;';
  const ticks = levels ? levelNames : ['Хүчиллэг', 'Саармаг', 'Шүлтлэг'];
  return `<article class="bioscan-metric-card" data-tone="${tone === 'critical' ? 'high' : tone}">
    ${head(`<span class="bioscan-metric-badge" data-tone="${tone === 'critical' ? 'high' : tone}">${name}</span>`)}
    <div class="bioscan-meter${levels ? '' : ' is-center-safe'}" style="${track}--marker-start:${Math.max(0, place - 3).toFixed(1)}%;--marker-end:${Math.min(100, place + 3).toFixed(1)}%;" role="img" aria-label="${analyte.title}: ${stepText(result)}">
      <div class="bioscan-meter-bar"><span class="bioscan-meter-safe"></span><span class="bioscan-meter-range"></span></div>
      <div class="bioscan-meter-ticks">${ticks.map(tick => `<span>${tick}</span>`).join('')}</div>
    </div>
    <div class="bioscan-metric-foot"><span class="bioscan-metric-safe"><i class="bioscan-swatch" style="background:${result.hex}"></i>Уншсан өнгө ${result.hex}</span><strong class="bioscan-metric-num">${stepText(result)}</strong></div>
  </article>`;
}

export function reportMarkup(reading, { sample = false, date = new Date(), kit = BIOSCAN_KIT } = {}) {
  const level = overallStep(reading.results, kit);
  const tone = level ? tones[level - 1] : 'medium';
  const length = 2 * Math.PI * 40;
  const count = reading.results.filter(row => row.state === 'read').length;
  const scale = levelNames.map((label, i) => `<li class="bioscan-level-step${level > i ? ' is-reached' : ''}${level === i + 1 ? ' is-active' : ''}" data-tone="${tones[i]}"${level === i + 1 ? ' aria-current="step"' : ''}>
      <span class="bioscan-stage-node">${i + 1}</span><strong>${label}</strong></li>`).join('');
  return `<article class="bioscan-result" data-level="${tone}">
    <header class="bioscan-report-head" data-level="${tone}">
      <div class="bioscan-report-copy">
        <div class="bioscan-head-badges"><span class="bioscan-report-kicker">BioScan · ${kit.id}</span>
          ${sample ? '<span class="bioscan-pill">Жишээ карт</span>' : kit.calibrated ? '' : '<span class="bioscan-pill">Урьдчилсан уншилт</span>'}</div>
        <h3 tabindex="-1">${level ? headlines[level - 1] : 'Бохирдлын үзүүлэлт уншигдсангүй'}</h3>
        <p>${reading.results.length} үзүүлэлтээс ${count} нь уншигдлаа.${level ? ' Аммони, нитратын хамгийн өндөр шатлалыг харуулав.' : ''}</p>
      </div>
      <div class="bioscan-gauge" role="img" aria-label="${level ? `Дөрвөн шатлалаас ${level}` : 'Шатлал тодорхойгүй'}">
        <svg viewBox="0 0 100 100" aria-hidden="true"><circle class="bioscan-gauge-track" cx="50" cy="50" r="40"></circle>
          <circle class="bioscan-gauge-value" cx="50" cy="50" r="40" stroke-dasharray="${(length * (level || 0) / 4).toFixed(2)} ${length.toFixed(2)}" transform="rotate(-90 50 50)"></circle></svg>
        <span class="bioscan-gauge-label"><strong>${level || '—'}</strong><small>/ 4</small></span>
      </div>
    </header>
    <div class="bioscan-report-meta">
      <div><span class="bioscan-meta-icon">${icon('check', 16)}</span><span><small>Өнгөний засвар</small><strong>${reading.quality.fit < 3 ? 'Сайн' : 'Хангалттай'}${reading.frames ? ` · ${reading.frames} зураг` : ''}</strong></span></div>
      <div><span class="bioscan-meta-icon">${icon('clock', 16)}</span><span><small>Уншсан · Улаанбаатар</small><strong>${fieldDateTime(date).replaceAll('-', '.').replace('T', ' · ')}</strong></span></div>
    </div>
    <section class="bioscan-level-summary" data-level="${tone}">
      <div class="bioscan-level-heading"><div><span class="bioscan-section-label">ЕРӨНХИЙ ҮНЭЛГЭЭ</span><h4>${level ? `4 шатлалын ${level}-р шат` : 'Шатлал гараагүй'}</h4></div></div>
      <ol class="bioscan-level-scale" aria-label="Картын дөрвөн шатлал">${scale}</ol>
      <div class="bioscan-reading-panel">
        <div class="bioscan-reading-head"><div><span class="bioscan-section-label">УНШИЛТ</span><strong>Үзүүлэлт бүрийн өнгө</strong></div></div>
        <div class="bioscan-metric-list">${kit.analytes.map((analyte, i) => metric(analyte, reading.results[i])).join('')}</div>
        <details class="bioscan-range-details"><summary>Хэрхэн уншсан бэ?</summary>
          <p>Картын 20 лавлах өнгө, цагаан хэсгээр тухайн зургийн гэрэл болон утасны өнгийг засаж, тестийн цаасны өнгийг ижил зураг дээрх шатлалтай харьцуулсан. Зураг төхөөрөмжөөс гараагүй.</p></details>
      </div>
    </section>
    <section class="bioscan-next-steps" data-level="${tone}">
      <span class="bioscan-section-label">ОДОО ЯАХ ВЭ?</span><h4>Дараагийн алхам</h4>
      <article class="bioscan-step-card is-primary-step"><span class="bioscan-step-number">1</span><div><strong>Ижил цэгээс дахин шалгах</strong><p>Шинэ сорьц авч давтан уншуулбал санамсаргүй алдааг илрүүлнэ.</p></div></article>
      <article class="bioscan-step-card"><span class="bioscan-step-number">2</span><div><strong>Бэлдмэлийг шошгоны заавраар хэрэглэх</strong><p>Хэмжээ, давтамжийг «Хэрэглэх тов» хэсэгт оруулж сануулга авна.</p></div></article>
    </section>
    ${kit.calibrated ? '' : '<p class="bioscan-disclaimer"><strong>Урьдчилсан уншилт:</strong> картын өнгөний шатлал лабораторийн дүнтэй хараахан тулгагдаагүй. Агууламж (мг/л) гаргахгүй бөгөөд хашааны төлөвийн үнэлгээнд нөлөөлөхгүй.</p>'}
  </article>`;
}

function capture(source, limit, shade = 0) {
  const width = source.videoWidth || source.naturalWidth, height = source.videoHeight || source.naturalHeight;
  if (!width || !height) return null;
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, limit / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  if (shade) {
    context.fillStyle = `rgb(0 0 0 / ${shade})`;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  return canvas;
}
const read = canvas => readCard(canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height), BIOSCAN_KIT);

/**
 * `onSave(record, { canvas, reading, method })` gets the photo as well, which only the trial keeps. With `trial`
 * a card that could not be read can be saved too.
 */
export function openCardScan({ onSave, trial = false }) {
  const body = `<p class="bioscan-instruction">Урвалд орсон тестийн цаасаа BioScan картын нүхэнд тавиад картыг бүтнээр нь зурагт багтаана. Унших хугацааг тестийн заавраас харна.</p>
    <a class="bioscan-print" data-scan="print" href="/assets/bioscan-card.pdf" target="_blank" rel="noopener">BioScan картаа нээж хэвлэх ↗</a>
    <div class="bioscan-actions">
      <button type="button" class="wf-btn wf-primary bioscan-pick" data-scan="live">${icon('camera', 19)}<span>Камераар уншуулах</span></button>
      <label class="wf-btn bioscan-pick">${uploadGlyph}<span>Зураг сонгох</span><input data-scan="upload" type="file" accept="image/*"></label>
    </div>
    <input data-scan="native" type="file" accept="image/*" capture="environment" hidden>
    <div class="bioscan-viewfinder" data-scan="viewfinder" hidden>
      <div class="bioscan-viewfinder-stage"><video data-scan="video" muted playsinline poster="${blankPoster}"></video>
        <div class="bioscan-viewfinder-frame" aria-hidden="true"><i class="c-tl"></i><i class="c-tr"></i><i class="c-br"></i><i class="c-bl"></i></div></div>
      <p class="bioscan-viewfinder-status" data-scan="status" role="status"></p>
      <div class="bioscan-viewfinder-controls"><button type="button" class="wf-btn" data-scan="stop">Камер хаах</button></div>
    </div>
    <figure class="bioscan-preview" data-scan="preview" hidden><img alt="Уншуулсан карт" data-scan="image"></figure>
    <section data-scan="output" aria-live="polite" hidden></section>
    <button type="button" class="wf-text-btn" data-scan="sample">${icon('scan', 18)}Картгүй бол жишээ карт дээр турших</button>`;
  const { dialog, form, save, showError } = openDialog('BioScan', 'Тестийн цаасны өнгийг картаар уншина', 'scan', body,
    '<button class="wf-btn" type="button" data-wf="cancel">Хаах</button><button class="wf-btn wf-primary" type="submit" data-scan="save" hidden>Дүнгээ хадгалах</button>');
  dialog.classList.add('hs-dialog', 'bioscan-dialog');
  const part = name => form.querySelector(`[data-scan="${name}"]`);
  const video = part('video'), output = part('output');
  const id = crypto.randomUUID();
  let stream = null, timer = 0, frames = [], misses = 0, record = null, shot = null, attempt = 0;
  part('sample').hidden = trial;

  function stop() {
    attempt++;
    clearTimeout(timer);
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    frames = [];
    misses = 0;
    video.pause();
    video.srcObject = null;
    part('viewfinder').hidden = true;
  }
  function reset() {
    stop();
    showError('');
    record = shot = null;
    output.hidden = part('preview').hidden = part('save').hidden = true;
  }
  async function show(canvas, reading, { method, sample = false }) {
    part('image').src = canvas.toDataURL('image/jpeg', 0.9);
    // The result scrolls into view only after the picture above it has its final height.
    await part('image').decode().catch(() => {});
    part('preview').hidden = output.hidden = false;
    if (!sample) shot = { canvas, reading, method };
    part('save').hidden = !trial || sample;
    if (!reading.ok) {
      output.innerHTML = `<div class="bioscan-unread"><strong>Карт уншигдсангүй</strong><p>${reading.message}</p></div>`;
      return;
    }
    const date = new Date();
    output.innerHTML = reportMarkup(reading, { sample, date });
    if (!sample && reading.results.some(row => row.state === 'read')) {
      record = scanRecord(reading, { id, method, date });
      part('save').hidden = false;
    }
    output.querySelector('h3').focus({ preventScroll: true });
    output.scrollIntoView({ block: 'start' });
  }

  // Automatic exposure often whitens the paper until its colour is lost. Android cameras can be asked for less light.
  async function dim() {
    const [track] = stream.getVideoTracks();
    const range = track.getCapabilities?.().exposureCompensation;
    if (!range) return;
    const current = track.getSettings().exposureCompensation ?? 0;
    const next = Math.max(range.min, current - Math.max(range.step || 0, 0.5));
    if (next < current) await track.applyConstraints({ advanced: [{ exposureCompensation: next }] }).catch(() => {});
  }

  async function tick() {
    if (!stream) return;
    const canvas = !document.hidden && capture(video, 760);
    if (canvas) {
      const reading = read(canvas);
      if (reading.ok) {
        misses = 0;
        frames.push(reading);
        if (frames.length === FRAMES) {
          const combined = combineReadings(frames);
          stop();
          show(canvas, combined, { method: 'camera' });
          return;
        }
        part('status').textContent = `Уншиж байна… ${frames.length}/${FRAMES}. Утсаа хөдөлгөөнгүй барина уу.`;
      } else {
        // One blurred frame must not discard the good ones collected before it.
        if (++misses > 2) frames = [];
        if (!frames.length) part('status').textContent = reading.message;
        if (reading.issue === 'bright') await dim();
      }
    }
    if (stream) timer = setTimeout(tick, 220);
  }

  part('live').onclick = async () => {
    reset();
    if (!navigator.mediaDevices?.getUserMedia) { part('native').click(); return; }
    const current = attempt;
    part('viewfinder').hidden = false;
    part('status').textContent = 'Камер нээж байна…';
    try {
      const live = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      if (!dialog.open || current !== attempt) { live.getTracks().forEach(track => track.stop()); return; }
      stream = live;
      video.srcObject = live;
      await video.play();
      part('viewfinder').scrollIntoView({ block: 'center' });
      part('status').textContent = 'Картын 4 өнгөт буланг хүрээнд тааруулна уу.';
      tick();
    } catch (error) {
      if (current !== attempt) return;
      stop();
      showError(cameraProblem(error, 'картын зургаа сонгоно уу'));
    }
  };
  part('stop').onclick = stop;
  // Shows the whole camera picture, upright or sideways, because the whole picture is read.
  video.addEventListener('resize', () => {
    if (video.videoHeight) video.parentElement.style.setProperty('--ratio', video.videoWidth / video.videoHeight);
  });
  if (inApp) part('print').onclick = event => {
    event.preventDefault();
    shareAsset('/assets/bioscan-card.pdf', 'BioScan-card.pdf').catch(error => showError(error.message));
  };

  async function readImage(url, options) {
    reset();
    const current = attempt;
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
      if (!dialog.open || current !== attempt) return;
      // The sample is a drawing with pure white paper, which in a photo would mean overexposure.
      const canvas = capture(image, 1400, options.sample ? 0.1 : 0);
      show(canvas, read(canvas), options);
    } catch { if (current === attempt) showError('Зургийг нээж чадсангүй. JPEG эсвэл PNG зураг сонгоно уу.'); }
  }
  for (const [name, method] of [['upload', 'upload'], ['native', 'camera']]) {
    part(name).onchange = async event => {
      const file = event.currentTarget.files[0];
      event.currentTarget.value = '';
      if (!file) return;
      if (file.size > 25 * 1024 * 1024 || (file.type && !file.type.startsWith('image/'))) { showError('25 МБ хүртэлх зургийн файл сонгоно уу.'); return; }
      const url = URL.createObjectURL(file);
      await readImage(url, { method });
      URL.revokeObjectURL(url);
    };
  }
  part('sample').onclick = () => readImage('/assets/bioscan-card-sample.svg', { sample: true });
  form.onsubmit = event => {
    event.preventDefault();
    if (record || (trial && shot)) save(() => onSave(record, shot));
  };

  const listeners = new AbortController();
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); }, { signal: listeners.signal });
  window.addEventListener('pagehide', stop, { signal: listeners.signal });
  dialog.addEventListener('close', () => { stop(); listeners.abort(); }, { once: true });
  return dialog;
}
