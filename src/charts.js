import { icon } from "./icons.js";
import { monthlySeries } from "./data.js";

export function sparkline(values, color) {
  if (!values.length || !values.some((v) => v > 0)) return "";
  const slice = values.slice(-6);
  const max = Math.max(...slice) || 1;
  const barW = 7;
  const gap = 4.5;
  const w = slice.length * barW + (slice.length - 1) * gap;
  const h = 34;
  const bars = slice
    .map((v, i) => {
      const x = i * (barW + gap);
      const bh = v > 0 ? Math.max(7, Math.round((v / max) * (h - 2))) : 6;
      const y = h - bh;
      const last = i === slice.length - 1;
      const fill = v > 0 ? color : "#d8e3da";
      const opacity = v > 0 ? (last ? 1 : 0.36 + (i / slice.length) * 0.28) : 0.65;
      return `<rect x="${x}" y="1" width="${barW}" height="${h - 2}" rx="${barW / 2}" fill="#eef3ef"/><rect x="${x}" y="${y}" width="${barW}" height="${bh}" rx="${barW / 2}" fill="${fill}" opacity="${opacity.toFixed(2)}"/>`;
    })
    .join("");
  return `<svg class="spark" aria-hidden="true" viewBox="0 0 ${w} ${h}">${bars}</svg>`;
}

const shortMonth = (m) => Number(m.slice(5)) + " сар";

export function trendCard(records, months) {
  const series = monthlySeries(records, months);
  const measured = series.filter((s) => s.percent !== null);
  const current = series.at(-1);
  const latest = measured.at(-1) ?? null;
  const first = measured[0] ?? null;
  const focus = current.percent !== null ? current : latest;
  const delta =
    measured.length >= 2 && first && latest
      ? latest.percent - first.percent
      : null;

  const w = 368;
  const h = 186;
  const left = 38;
  const right = 352;
  const top = 34;
  const base = 152;
  const chartH = base - top;
  const slot = (right - left) / series.length;
  const barW = months === 12 ? 16 : months === 6 ? 28 : 40;

  const grid = [0, 25, 50, 75, 100]
    .map((v) => {
      const gy = base - (v / 100) * chartH;
      return `<text class="trend-axis" x="${left - 8}" y="${gy + 3.5}" text-anchor="end">${v}%</text><line x1="${left}" y1="${gy}" x2="${right}" y2="${gy}" stroke="#e4ece6" stroke-width="1" stroke-dasharray="3 4"/>`;
    })
    .join("");

  const bars = series
    .map((s, i) => {
      const cx = left + slot * i + slot / 2;
      const bx = cx - barW / 2;
      const r = barW / 2;
      const isFocus = focus && s.month === focus.month;
      const monthLabel =
        months === 12 ? String(Number(s.month.slice(5))) : shortMonth(s.month);

      if (s.percent === null) {
        const tip = `${s.month.replace("-", ".")}: Уншилт бүртгэгдээгүй`;
        return `<g class="chart-target is-empty" tabindex="0" role="img" aria-label="${tip}" data-tip="${tip}">
          <rect x="${bx}" y="${top}" width="${barW}" height="${chartH}" rx="${r}" fill="url(#trend-hatch)" stroke="#d3dfd6" stroke-width="1"/>
          <text class="trend-month" x="${cx}" y="175" text-anchor="middle">${monthLabel}</text>
        </g>`;
      }

      const barH =
        s.percent === 0
          ? 10
          : Math.max(14, Math.round((s.percent / 100) * chartH));
      const barR = Math.min(r, barH / 2);
      const by = base - barH;
      const tip = `${s.month.replace("-", ".")}: ${s.high} / ${s.total} цэг (${s.percent}%)`;
      const fill = isFocus ? "url(#trend-bar-focus)" : "url(#trend-bar-sage)";
      const stripeOverlay = isFocus
        ? ""
        : `<rect x="${bx}" y="${by}" width="${barW}" height="${barH}" rx="${barR}" fill="url(#trend-bar-stripe)" pointer-events="none"/>`;
      const calloutY = Math.max(4, by - 25);
      const badge = isFocus
        ? `<g class="trend-callout" pointer-events="none">
            <rect x="${cx - 21}" y="${calloutY}" width="42" height="19" rx="9.5" fill="#0d4a35"/>
            <text x="${cx}" y="${calloutY + 12.5}" text-anchor="middle" fill="#ffffff" font-size="9.5" font-weight="700">${s.percent}%</text>
            <circle cx="${cx}" cy="${by}" r="4.2" fill="#ffffff" stroke="#0d4a35" stroke-width="2.4"/>
          </g>`
        : "";

      return `<g class="chart-target${isFocus ? " is-focus" : ""}" tabindex="0" role="img" aria-label="${tip}" data-tip="${tip}">
        <rect x="${bx}" y="${top}" width="${barW}" height="${chartH}" rx="${r}" fill="#f1f6f2"/>
        <rect class="trend-bar" x="${bx}" y="${by}" width="${barW}" height="${barH}" rx="${barR}" fill="${fill}"/>
        ${stripeOverlay}
        ${badge}
        <text class="trend-month${isFocus ? " is-focus" : ""}" x="${cx}" y="175" text-anchor="middle">${monthLabel}</text>
      </g>`;
    })
    .join("");

  const headlineValue = focus ? focus.percent : 0;
  const deltaBadge =
    delta !== null
      ? `<span class="delta ${delta > 0 ? "up" : ""}" title="Эхний болон сүүлийн хэмжсэн сарын зөрүү">${delta < 0 ? "↘" : delta > 0 ? "↗" : "="} ${Math.abs(delta)} н.х.</span>`
      : "";
  const statusPill =
    current.percent === null && latest
      ? `<span class="trend-status-pill">${shortMonth(latest.month)}-ын дүн · энэ сард уншилт алга</span>`
      : !measured.length
        ? `<span class="trend-status-pill">Уншилт бүртгэгдээгүй</span>`
        : `<span class="trend-status-pill">${current.high} / ${current.total} өндөр цэг</span>`;

  const footText = current.total
    ? `Энэ сард ${current.total} цэгээс ${current.high} нь өндөр ангилалтай.`
    : latest
      ? `Энэ сард уншилт хараахан алга. Сүүлд ${shortMonth(latest.month)}д ${latest.total} цэгээс ${latest.high} нь өндөр байсан.`
      : "Энэ хугацаанд уншилт бүртгэгдээгүй.";

  return `<section class="card trend-card">
    <div class="card-head">
      <div>
        <h2>Бохирдлын хандлага</h2>
        <p>Өндөр ангилалтай цэгийн эзлэх хувь</p>
      </div>
      <div class="trend-periods" role="group" aria-label="Хандлагын хугацаа">
        ${[3, 6, 12]
          .map(
            (m) =>
              `<button type="button" class="trend-period" data-months="${m}" aria-pressed="${m === months}">${m} сар</button>`,
          )
          .join("")}
      </div>
    </div>
    <div class="trend-number">
      <strong>${headlineValue}<small>%</small></strong>
      ${deltaBadge}
      ${statusPill}
    </div>
    <div class="plot">
      <svg viewBox="0 0 ${w} ${h}" aria-label="Өндөр ангилалтай цэгийн хувь, сараар">
        <defs>
          <pattern id="trend-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="7" height="7" fill="#f5f8f5"/>
            <line x1="0" y1="0" x2="0" y2="7" stroke="#d4e0d7" stroke-width="2.4"/>
          </pattern>
          <pattern id="trend-bar-stripe" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="7" stroke="#ffffff" stroke-opacity="0.24" stroke-width="2.4"/>
          </pattern>
          <linearGradient id="trend-bar-focus" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#1c845d"/>
            <stop offset="100%" stop-color="#0b4632"/>
          </linearGradient>
          <linearGradient id="trend-bar-sage" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#8cc5a7"/>
            <stop offset="100%" stop-color="#6ba788"/>
          </linearGradient>
        </defs>
        ${grid}
        ${bars}
      </svg>
    </div>
    <div class="chart-foot" id="chart-note">${icon("info", 15)}<span>${footText}</span><a class="text-link" href="#analysis">Тайлан үзэх</a></div>
  </section>`;
}
