// Simulates a phone photo of the card: perspective, light colour and direction, sensor
// crosstalk, printer error, phone tone curve, blur and noise. Shared by the card tests.
import { BIOSCAN_KIT, CARD, MARKERS, cardShapes } from '../src/kits.js';
import { homography } from '../src/card-reader.js';

const linear = Float64Array.from({ length: 256 }, (_, i) => i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4);
export const decode = v => linear[Math.round(v)];
const encode = v => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
export const analyte = key => BIOSCAN_KIT.analytes.find(item => item.key === key);
const same = rgb => rgb;

export function between(key, position, print = same) {
  const steps = analyte(key).steps, i = Math.min(steps.length - 2, Math.floor(position)), t = position - i;
  const [a, b] = [steps[i], steps[i + 1]].map(step => print(step.rgb).map(decode));
  return a.map((v, c) => Math.round(encode(v * (1 - t) + b[c] * t)));
}

// The card as a lookup map, so every image pixel costs one array read.
function drawCard(pads, print) {
  const map = new Uint8Array(CARD.width * CARD.height);
  const colors = [[1, 1, 1]];
  const padColors = new Set(Object.values(pads));
  for (const { x, y, w, h, rgb } of cardShapes(BIOSCAN_KIT, pads)) {
    colors.push((padColors.has(rgb) ? rgb : print(rgb)).map(decode));
    for (let row = Math.round(y - h / 2); row < Math.round(y + h / 2); row++) {
      map.fill(colors.length - 1, row * CARD.width + Math.round(x - w / 2), row * CARD.width + Math.round(x + w / 2));
    }
  }
  return { map, colors };
}

function boxBlur(pixels, width, height, radius) {
  for (const [lines, length, along, across] of [[height, width, 3, width * 3], [width, height, width * 3, 3]]) {
    const source = pixels.slice();
    for (let line = 0; line < lines; line++) for (let c = 0; c < 3; c++) {
      const at = i => source[line * across + Math.min(length - 1, Math.max(0, i)) * along + c];
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += at(i);
      for (let i = 0; i < length; i++) {
        pixels[line * across + i * along + c] = sum / (2 * radius + 1);
        sum += at(i + radius + 1) - at(i - radius);
      }
    }
  }
}

export function photograph(pads, {
  width = 620, height = 820, corners = [[80, 70], [540, 78], [532, 752], [88, 744]], light = [1, 1, 1],
  shade = () => 1, exposure = 0.8, crosstalk = 0, contrast = 0, noise = 1.5, blur = 0, print = same,
} = {}) {
  const inverse = homography(corners.map(([x, y]) => ({ x, y })), MARKERS);
  const { map, colors } = drawCard(pads, print);
  const pixels = new Float32Array(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (const dx of [-0.25, 0.25]) for (const dy of [-0.25, 0.25]) {
    const card = inverse(x + dx, y + dy);
    const inside = card.x > 20 && card.y > 20 && card.x < CARD.width - 20 && card.y < CARD.height - 20;
    const color = inside ? colors[map[Math.floor(card.y) * CARD.width + Math.floor(card.x)]] : [0.06, 0.05, 0.04];
    const mean = (color[0] + color[1] + color[2]) / 3;
    const strength = exposure * shade(card.x, card.y) / 4;
    for (let c = 0; c < 3; c++) pixels[(y * width + x) * 3 + c] += (color[c] * (1 - crosstalk) + mean * crosstalk) * light[c] * strength;
  }
  if (blur) boxBlur(pixels, width, height, blur);
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let i = 0; i < width * height; i++) for (let c = 0; c < 3; c++) {
    const v = encode(Math.min(1, pixels[i * 3 + c])) / 255;
    data[i * 4 + c] = 255 * (v + contrast * (v * v * (3 - 2 * v) - v)) + random() * 2 * noise;
  }
  return { data, width, height };
}
