// Reads a photographed BioScan card. Pure functions: no DOM, no network, no stored images.
//
// Method, after Nixon, Outlaw & Leung (PLoS ONE 2020, doi:10.1371/journal.pone.0230561):
//   1. linearise the photo, 2. divide out uneven illumination, 3. map camera RGB to the known
//   patch colours with a 3 × 3 least-squares matrix, 4. refuse a photo that fails quality limits.
// That study used RAW flash/no-flash pairs. A browser exposes neither, so every photo carries its
// own patches, and the grey ramp also undoes the phone's tone curve.
// A test colour is then compared with the scale printed on the same card in the same photo.
import { BLUR_PATCH, CALIBRATION, MARKERS, WHITE_PROBES } from './kits.js';

const LIMITS = {
  pattern: 0.5,        // Simulated photos: the card scores 0.8 or more even in deep shadow, wrong corners below 0.1.
  pixelsPerUnit: 0.25, // The smallest patch must cover enough pixels.
  whiteClip: 0.985,    // Paper brighter than this has lost its colour.
  whiteDark: 0.14,     // Linear paper brightness below this leaves the dark patches in sensor noise.
  lightRatio: 2.2,     // Brightest / darkest paper across the card.
  lightResidual: 0.12, // A shadow edge does not follow a smooth light field.
  edge: 20,            // 10–90 % width of a printed edge, in card units.
  fit: 9,              // Median colour error (CIELAB ΔE) of the corrected patches.
  scaleGap: 7,
  uneven: 9,
};

export const CARD_ISSUES = {
  missing: 'Картын 4 өнгөт буланг бүтнээр нь кадрт багтаана уу.',
  small: 'Карт хол байна. Утсаа ойртуулна уу.',
  dark: 'Гэрэл хүрэлцэхгүй байна. Илүү гэрэлтэй газар оролдоно уу.',
  bright: 'Хэт гэрэлтэй эсвэл гялбаатай байна. Утас, картаа бага зэрэг хазайлгана уу.',
  shadow: 'Карт дээр сүүдэр туссан эсвэл гэрэл жигд бус байна. Сүүдрээ холдуулна уу.',
  blur: 'Зураг бүдэг байна. Утсаа хөдөлгөөнгүй барина уу.',
  color: 'Картын өнгө таарахгүй байна. Картыг өнгөтөөр, шүүлтүүргүй хэвлэсэн эсэхийг шалгана уу.',
};

const decode = Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});
const encode = v => {
  const c = Math.min(1, Math.max(0, v));
  return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
};
const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
export const colorDistance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const toHex = linear => '#' + linear.map(v => encode(v).toString(16).padStart(2, '0')).join('').toUpperCase();

export function labFromLinear([r, g, b]) {
  const f = t => t > 216 / 24389 ? Math.cbrt(t) : (t * 24389 / 27 + 16) / 116;
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const y = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b);
  const z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

// Gaussian elimination with partial pivoting. Returns null for a degenerate system.
function solve(matrix, vector) {
  const n = vector.length;
  const rows = matrix.map((row, i) => [...row, vector[i]]);
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(rows[r][c]) > Math.abs(rows[pivot][c])) pivot = r;
    if (Math.abs(rows[pivot][c]) < 1e-12) return null;
    [rows[c], rows[pivot]] = [rows[pivot], rows[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const factor = rows[r][c] / rows[c][c];
      for (let k = c; k <= n; k++) rows[r][k] -= factor * rows[c][k];
    }
  }
  return rows.map((row, i) => row[n] / row[i]);
}

function leastSquares(inputs, outputs, weights) {
  const n = inputs[0].length;
  const normal = Array.from({ length: n }, () => Array(n).fill(0));
  const right = Array(n).fill(0);
  inputs.forEach((row, i) => {
    for (let a = 0; a < n; a++) {
      right[a] += weights[i] * row[a] * outputs[i];
      for (let b = 0; b < n; b++) normal[a][b] += weights[i] * row[a] * row[b];
    }
  });
  return solve(normal, right);
}

export function homography(from, to) {
  const rows = [], values = [];
  from.forEach(({ x, y }, i) => {
    const { x: u, y: v } = to[i];
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]);
    values.push(u, v);
  });
  const h = solve(rows, values);
  return h && ((x, y) => {
    const d = h[6] * x + h[7] * y + 1;
    return { x: (h[0] * x + h[1] * y + h[2]) / d, y: (h[3] * x + h[4] * y + h[5]) / d };
  });
}

function estimateWhiteGains(data) {
  const sum = [0, 0, 0];
  let count = 0;
  const step = Math.max(1, Math.floor(data.length / 16000)) * 4;
  for (let p = 0; p < data.length; p += step) {
    const max = Math.max(data[p], data[p + 1], data[p + 2]);
    const min = Math.min(data[p], data[p + 1], data[p + 2]);
    if (max >= 85 && max - min <= max * 0.38) {
      for (let c = 0; c < 3; c++) sum[c] += data[p + c];
      count++;
    }
  }
  if (count < 16) return [1, 1, 1];
  const average = sum.map(v => v / count);
  const target = Math.min(240, Math.max(...average, 195));
  return average.map(v => Math.min(2.2, Math.max(0.85, target / Math.max(1, v))));
}

export function colorLabel(r, g, b) {
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  if (max < 46 || delta < 18) return 0;
  const sat = delta / max;
  if (sat < 0.22) return 0;
  let hue;
  if (max === r) hue = 60 * (((g - b) / delta) % 6);
  else if (max === g) hue = 60 * ((b - r) / delta + 2);
  else hue = 60 * ((r - g) / delta + 4);
  if (hue < 0) hue += 360;
  if ((hue >= 332 || hue <= 16) && sat >= 0.28 && r >= 68 && r - g >= 16 && r - b >= 16) return 1;
  if (hue >= 88 && hue <= 178 && sat >= 0.22 && g >= 52 && g - r >= 12) return 2;
  if (hue >= 186 && hue <= 256 && sat >= 0.24 && b >= 56 && b - r >= 14) return 3;
  if (hue >= 24 && hue <= 68 && sat >= 0.3 && r >= 80 && g >= 68 && Math.min(r, g) - b >= 20) return 4;
  return 0;
}

// Marker colours in clockwise order. The reversed order is a mirrored front-camera image.
const sequences = new Set(['1234', '2341', '3412', '4123', '1432', '4321', '3214', '2143']);

function convex(points) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = points[i], b = points[(i + 1) % 4], c = points[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1 || (sign && Math.sign(cross) !== sign)) return false;
    sign = Math.sign(cross);
  }
  return true;
}

function paperInside(data, width, height, corners, gains) {
  let light = 0;
  for (const [u, v] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75], [0.5, 0.2], [0.5, 0.8], [0.22, 0.5], [0.78, 0.5]]) {
    const mix = key => (corners[0][key] * (1 - u) + corners[1][key] * u) * (1 - v) + (corners[3][key] * (1 - u) + corners[2][key] * u) * v;
    const x = Math.min(width - 1, Math.max(0, Math.round(mix('x'))));
    const y = Math.min(height - 1, Math.max(0, Math.round(mix('y'))));
    const p = (y * width + x) * 4;
    const sum = [0, 1, 2].reduce((total, c) => total + Math.min(255, data[p + c] * gains[c]), 0);
    if (sum / 3 >= 85) light++;
  }
  return light >= 3;
}

function markerCandidates(data, width, height, gains) {
  const total = width * height;
  const labels = new Uint8Array(total);
  // Runs for every pixel of every live frame, so the white balance comes from tables.
  const [red, green, blue] = gains.map(gain => Uint8Array.from({ length: 256 }, (_, v) => Math.min(255, Math.round(v * gain))));
  for (let i = 0, p = 0; i < total; i++, p += 4) labels[i] = colorLabel(red[data[p]], green[data[p + 1]], blue[data[p + 2]]);
  const queue = new Int32Array(total);
  const groups = [[], [], [], [], []];
  const minimumArea = Math.max(20, Math.floor(total * 0.00007));
  for (let start = 0; start < total; start++) {
    const color = labels[start];
    if (!color) continue;
    let head = 0, tail = 0, sumX = 0, sumY = 0, minX = width, maxX = 0, minY = height, maxY = 0;
    queue[tail++] = start;
    labels[start] = 0;
    while (head < tail) {
      const index = queue[head++];
      const x = index % width, y = (index - x) / width;
      sumX += x; sumY += y;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          const next = ny * width + nx;
          if (labels[next] !== color) continue;
          labels[next] = 0;
          queue[tail++] = next;
        }
      }
    }
    if (tail < minimumArea) continue;
    const w = maxX - minX + 1, h = maxY - minY + 1;
    if (Math.max(w, h) / Math.min(w, h) > 3.6 || tail / (w * h) < 0.25) continue;
    groups[color].push({ color, area: tail, x: sumX / tail, y: sumY / tail });
  }
  return groups.slice(1).map(group => group.sort((a, b) => b.area - a.area).slice(0, 8));
}

// Every set of red, green, blue and yellow marker centres that could be a card.
export function cornerSets({ data, width, height }) {
  if (width * height < 64) return [];
  const gains = estimateWhiteGains(data);
  const [reds, greens, blues, yellows] = markerCandidates(data, width, height, gains);
  const found = [];
  for (const red of reds) for (const green of greens) for (const blue of blues) for (const yellow of yellows) {
    const markers = [red, green, blue, yellow];
    const areas = markers.map(marker => marker.area);
    if (Math.max(...areas) / Math.min(...areas) > 10) continue;
    const cx = (red.x + green.x + blue.x + yellow.x) / 4, cy = (red.y + green.y + blue.y + yellow.y) / 4;
    const ordered = [...markers].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
    if (!sequences.has(ordered.map(marker => marker.color).join('')) || !convex(ordered)) continue;
    const area = Math.abs(ordered.reduce((sum, point, i) => {
      const next = ordered[(i + 1) % 4];
      return sum + point.x * next.y - next.x * point.y;
    }, 0)) / 2;
    if (area < width * height * 0.015 || Math.max(...areas) > area * 0.45) continue;
    const edges = ordered.map((point, i) => Math.hypot(ordered[(i + 1) % 4].x - point.x, ordered[(i + 1) % 4].y - point.y));
    if (Math.min(...edges) / Math.max(...edges) < 0.25 || !paperInside(data, width, height, ordered, gains)) continue;
    found.push(markers);
  }
  return found;
}

// What the card file puts under 33 points: the calibration patches, and bare paper around them.
const PATTERN = [...CALIBRATION, ...WHITE_PROBES.map(point => ({ ...point, rgb: [255, 255, 255] }))];

function correlation(a, b) {
  const mean = values => values.reduce((sum, v) => sum + v, 0) / values.length;
  const meanA = mean(a), meanB = mean(b);
  let both = 0, onlyA = 0, onlyB = 0;
  a.forEach((v, i) => {
    both += (v - meanA) * (b[i] - meanB);
    onlyA += (v - meanA) ** 2;
    onlyB += (b[i] - meanB) ** 2;
  });
  return onlyA && onlyB ? both / Math.sqrt(onlyA * onlyB) : 0;
}

// How closely the picture follows the card if its corners lie at `markers`: 1 is a perfect match.
// The colour of the light does not matter, because each channel is compared on its own.
function resemblance({ data, width, height }, markers) {
  const project = homography(MARKERS, markers);
  if (!project) return 0;
  const seen = [[], [], []];
  for (const { x, y } of PATTERN) {
    const point = project(x, y);
    const px = Math.round(point.x), py = Math.round(point.y);
    if (!(px >= 0 && py >= 0 && px < width && py < height)) return 0;
    for (let c = 0; c < 3; c++) seen[c].push(data[(py * width + px) * 4 + c]);
  }
  return seen.reduce((sum, values, c) => sum + correlation(values, PATTERN.map(({ rgb }) => rgb[c])), 0) / 3;
}

// Returns the marker centres, or null. Things beside the card, and the card's own patches when a
// corner is out of the frame, can have the marker colours too. Only the printed pattern tells them apart.
export function locateCard(image) {
  let best = null, likeness = LIMITS.pattern;
  for (const markers of cornerSets(image)) {
    const value = resemblance(image, markers);
    if (value > likeness) [best, likeness] = [markers, value];
  }
  return best;
}

// Median of a grid in the middle of a patch, away from its printed edge.
function samplePatch(image, project, { x, y, w, h }, share = 0.44) {
  const channels = [[], [], []];
  const steps = 9;
  for (let i = 0; i < steps; i++) for (let j = 0; j < steps; j++) {
    const point = project(x + w * share * (i / (steps - 1) - 0.5), y + h * share * (j / (steps - 1) - 0.5));
    const px = Math.round(point.x), py = Math.round(point.y);
    if (px < 0 || py < 0 || px >= image.width || py >= image.height) return null;
    const p = (py * image.width + px) * 4;
    for (let c = 0; c < 3; c++) channels[c].push(decode[image.data[p + c]]);
  }
  return { x, y, rgb: channels.map(median), channels };
}

function edgeWidth(image, project) {
  const profile = [];
  for (let offset = -30; offset <= 30; offset += 1.5) {
    let sum = 0;
    for (const side of [-12, -6, 0, 6, 12]) {
      const point = project(BLUR_PATCH.x + side, BLUR_PATCH.y - BLUR_PATCH.h / 2 + offset);
      const x = Math.min(image.width - 1.001, Math.max(0, point.x)), y = Math.min(image.height - 1.001, Math.max(0, point.y));
      const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
      const at = (dx, dy) => image.data[((y0 + dy) * image.width + x0 + dx) * 4 + 1];
      sum += (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy;
    }
    profile.push(sum / 5);
  }
  const high = median(profile.slice(0, 6)), low = median(profile.slice(-6));
  if (high - low < 30) return Infinity;
  const start = profile.findIndex(v => v < high - 0.1 * (high - low));
  const end = profile.findIndex(v => v < low + 0.1 * (high - low));
  return (end - start) * 1.5;
}

const fail = (issue, quality = {}) => ({ ok: false, issue, message: CARD_ISSUES[issue], quality, results: [] });

// Builds the photo's own colour correction from the paper, the grey ramp and the colour patches.
function correction(image, project) {
  const whites = WHITE_PROBES.map(probe => samplePatch(image, project, probe, 0.8));
  const patches = CALIBRATION.map(patch => samplePatch(image, project, patch));
  if ([...whites, ...patches].some(sample => !sample)) return fail('missing');
  if (whites.filter(white => Math.max(...white.rgb) > LIMITS.whiteClip).length > 1) return fail('bright');
  if (median(whites.map(white => white.rgb[1])) < LIMITS.whiteDark) return fail('dark');

  const basis = (x, y) => [1, x / 1000, y / 1000, x * y / 1e6];
  const light = leastSquares(whites.map(({ x, y }) => basis(x, y)), whites.map(white => white.rgb[1]), whites.map(() => 1));
  const field = (x, y) => basis(x, y).reduce((sum, term, i) => sum + term * light[i], 0);
  const levels = whites.map(({ x, y }) => field(x, y));
  const lightRatio = Math.max(...levels) / Math.min(...levels);
  const lightResidual = Math.max(...whites.map((white, i) => Math.abs(white.rgb[1] / levels[i] - 1)));
  if (Math.min(...levels) <= 0 || lightRatio > LIMITS.lightRatio || lightResidual > LIMITS.lightResidual) return fail('shadow', { lightRatio, lightResidual });

  const even = ({ x, y, rgb }) => rgb.map(v => v / field(x, y));
  const paper = [0, 1, 2].map(c => median(whites.map(white => even(white)[c])));
  const ramp = CALIBRATION.map((patch, i) => patch.neutral && { known: decode[patch.rgb[0]], seen: even(patches[i]) })
    .filter(Boolean).concat({ known: 1, seen: paper }).sort((a, b) => a.known - b.known);
  for (let c = 0; c < 3; c++) {
    if (ramp.some((step, i) => i && step.seen[c] <= ramp[i - 1].seen[c])) return fail('color');
  }
  const flatten = (v, c) => {
    let i = 1;
    while (i < ramp.length - 1 && v > ramp[i].seen[c]) i++;
    const a = ramp[i - 1], b = ramp[i];
    return Math.max(0, a.known + (v - a.seen[c]) / (b.seen[c] - a.seen[c]) * (b.known - a.known));
  };

  const inputs = patches.map(patch => even(patch).map(flatten)).concat([[1, 1, 1]]);
  const targets = CALIBRATION.map(patch => patch.rgb.map(v => decode[v])).concat([[1, 1, 1]]);
  // Dark patches matter as much to the eye as bright ones, so weight by the inverse of brightness.
  const weights = targets.map(rgb => 1 / (0.1 + rgb[1]));
  const matrix = [0, 1, 2].map(c => leastSquares(inputs, targets.map(rgb => rgb[c]), weights));
  if (matrix.some(row => !row)) return fail('color');
  const apply = sample => {
    const linear = even(sample).map(flatten);
    return matrix.map(row => Math.max(0, row[0] * linear[0] + row[1] * linear[1] + row[2] * linear[2]));
  };
  const fit = median(patches.map((patch, i) => colorDistance(labFromLinear(apply(patch)), labFromLinear(targets[i]))));
  const quality = { fit, lightRatio, lightResidual };
  return fit > LIMITS.fit ? fail('color', quality) : { ok: true, apply, quality };
}

// Position along the printed scale: 0 is the first step, 1.5 lies halfway between the 2nd and 3rd.
export function placeOnScale(color, scale) {
  let best = { off: Infinity, position: 0, gap: 0 };
  for (let i = 0; i < scale.length - 1; i++) {
    const line = scale[i + 1].map((v, c) => v - scale[i][c]);
    const gap = Math.hypot(...line);
    const along = line.reduce((sum, v, c) => sum + v * (color[c] - scale[i][c]), 0) / (gap * gap);
    const t = Math.min(1, Math.max(0, along));
    const off = colorDistance(color, scale[i].map((v, c) => v + t * line[c]));
    if (off < best.off) best = { off, position: i + t, gap };
  }
  return { ...best, matched: best.off <= Math.max(12, best.gap * 0.4) };
}

function readAnalyte(image, project, apply, analyte) {
  const scale = analyte.steps.map(step => labFromLinear(apply(samplePatch(image, project, step))));
  if (scale.some((lab, i) => i && colorDistance(lab, scale[i - 1]) < LIMITS.scaleGap)) return null;
  const sample = samplePatch(image, project, analyte.window, 0.34);
  const linear = apply(sample);
  const lab = labFromLinear(linear);
  const result = { key: analyte.key, hex: toHex(linear), lab: lab.map(v => Math.round(v * 10) / 10) };
  if (lab[0] < 42 && Math.hypot(lab[1], lab[2]) < 14) return { ...result, state: 'empty' };
  const count = sample.channels[0].length;
  const deviations = Array.from({ length: count }, (_, i) =>
    colorDistance(lab, labFromLinear(apply({ ...analyte.window, rgb: sample.channels.map(channel => channel[i]) })))).sort((a, b) => a - b);
  if (deviations[Math.floor(count * 0.8)] > LIMITS.uneven) return { ...result, state: 'uneven' };
  const { position, matched, off } = placeOnScale(lab, scale);
  return { ...result, state: matched ? 'read' : 'outside', position, step: Math.round(position) + 1, off };
}

export function readCard(image, kit) {
  const markers = locateCard(image);
  if (!markers) return fail('missing');
  const project = homography(MARKERS, markers);
  if (!project) return fail('missing');
  const scale = Math.min(
    Math.hypot(markers[1].x - markers[0].x, markers[1].y - markers[0].y) / 806,
    Math.hypot(markers[3].x - markers[0].x, markers[3].y - markers[0].y) / 1220,
  );
  if (scale < LIMITS.pixelsPerUnit) return fail('small', { scale });
  const colors = correction(image, project);
  if (!colors.ok) return colors;
  const edge = edgeWidth(image, project);
  const quality = { ...colors.quality, scale, edge };
  if (edge > LIMITS.edge) return fail('blur', quality);
  const results = kit.analytes.map(analyte => readAnalyte(image, project, colors.apply, analyte));
  return results.some(result => !result) ? fail('color', quality) : { ok: true, issue: null, message: '', quality, results };
}

// Several live frames of one card. Hand movement and sensor noise show up as spread between frames.
export function combineReadings(readings) {
  const first = readings[0];
  const results = first.results.map((_, i) => {
    const rows = readings.map(reading => reading.results[i]);
    const read = rows.filter(row => row.state === 'read');
    if (read.length <= rows.length / 2) return rows.find(row => row.state !== 'read');
    const position = median(read.map(row => row.position));
    const spread = Math.max(...read.map(row => Math.abs(row.position - position)));
    const typical = read.reduce((a, b) => Math.abs(a.position - position) <= Math.abs(b.position - position) ? a : b);
    return { ...typical, position, spread, step: Math.round(position) + 1, state: spread > 0.4 ? 'unsteady' : 'read' };
  });
  return { ...first, results, frames: readings.length };
}
