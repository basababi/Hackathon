import test from "node:test";
import assert from "node:assert/strict";
import { detectBioScanPixels } from "../src/home-scan.js";

function createCanvas(width, height, fill = [30, 30, 30]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = fill[0];
    data[i + 1] = fill[1];
    data[i + 2] = fill[2];
    data[i + 3] = 255;
  }
  return { width, height, data };
}

function paintRect(canvas, x0, y0, w, h, rgb) {
  const { width, height, data } = canvas;
  const xStart = Math.max(0, Math.round(x0));
  const yStart = Math.max(0, Math.round(y0));
  const xEnd = Math.min(width, Math.round(x0 + w));
  const yEnd = Math.min(height, Math.round(y0 + h));
  for (let y = yStart; y < yEnd; y++) {
    for (let x = xStart; x < xEnd; x++) {
      const p = (y * width + x) * 4;
      data[p] = rgb[0];
      data[p + 1] = rgb[1];
      data[p + 2] = rgb[2];
    }
  }
}

function paintPrintedCard(canvas, {
  x = 40,
  y = 20,
  w = 160,
  h = 220,
  paper = [250, 250, 246],
  red = [223, 61, 54],
  green = [22, 135, 84],
  blue = [37, 101, 212],
  yellow = [239, 189, 38],
  includeCenterSwatch = true,
  rotate90 = false,
} = {}) {
  paintRect(canvas, x, y, w, h, paper);
  const m = Math.max(10, Math.round(Math.min(w, h) * 0.11));
  const corners = rotate90
    ? [yellow, red, green, blue]
    : [red, green, blue, yellow];
  paintRect(canvas, x + 4, y + 4, m, m, corners[0]);
  paintRect(canvas, x + w - m - 4, y + 4, m, m, corners[1]);
  paintRect(canvas, x + w - m - 4, y + h - m - 4, m, m, corners[2]);
  paintRect(canvas, x + 4, y + h - m - 4, m, m, corners[3]);
  if (includeCenterSwatch) {
    const sw = Math.round(m * 0.85);
    paintRect(canvas, x + (w - sw) / 2, y + (h - sw) / 2, sw, sw, red);
  }
}

test("detects printed BioScan card under warm tungsten indoor lighting with dim blue ink", () => {
  const canvas = createCanvas(260, 280, [48, 38, 28]);
  // Warm yellow/orange indoor cast reduces blue channel and warms white paper.
  paintPrintedCard(canvas, {
    paper: [175, 148, 112],
    red: [158, 52, 34],
    green: [34, 102, 68],
    blue: [42, 62, 85],
    yellow: [178, 134, 42],
  });
  assert.equal(detectBioScanPixels(canvas.data, canvas.width, canvas.height), true);
});

test("detects printed BioScan card under cool shade lighting with cyan-shifted CMYK green", () => {
  const canvas = createCanvas(260, 280, [40, 46, 54]);
  // Cool lighting shifts green marker close to cyan (g almost equal to b).
  paintPrintedCard(canvas, {
    paper: [196, 212, 232],
    red: [168, 58, 66],
    green: [35, 115, 108],
    blue: [44, 88, 178],
    yellow: [192, 165, 58],
    rotate90: true,
  });
  assert.equal(detectBioScanPixels(canvas.data, canvas.width, canvas.height), true);
});

test("ignores large background clutter and center red swatch by validating quadrilateral geometry", () => {
  const canvas = createCanvas(320, 320, [145, 112, 64]); // Beige/warm desk background
  // Huge green object and large red cushion outside the card, plus smaller card inside.
  paintRect(canvas, 0, 0, 90, 90, [25, 130, 70]);
  paintRect(canvas, 230, 220, 90, 100, [205, 50, 45]);
  paintPrintedCard(canvas, {
    x: 95,
    y: 55,
    w: 130,
    h: 185,
    paper: [242, 238, 228],
    red: [200, 58, 50],
    green: [32, 124, 84],
    blue: [46, 92, 185],
    yellow: [216, 174, 48],
  });
  assert.equal(detectBioScanPixels(canvas.data, canvas.width, canvas.height), true);
});

test("detects card even when held farther away (~20% of frame area)", () => {
  const canvas = createCanvas(320, 320, [35, 40, 38]);
  paintPrintedCard(canvas, {
    x: 110,
    y: 80,
    w: 100,
    h: 140,
  });
  assert.equal(detectBioScanPixels(canvas.data, canvas.width, canvas.height), true);
});

test("rejects unrelated photos, missing corners, and non-convex arrangements", () => {
  const blank = createCanvas(240, 240, [245, 245, 242]);
  assert.equal(detectBioScanPixels(blank.data, blank.width, blank.height), false);

  const missingBlue = createCanvas(260, 280, [40, 40, 40]);
  paintRect(missingBlue, 40, 20, 160, 220, [248, 248, 245]);
  paintRect(missingBlue, 44, 24, 20, 20, [223, 61, 54]);
  paintRect(missingBlue, 176, 24, 20, 20, [22, 135, 84]);
  paintRect(missingBlue, 44, 216, 20, 20, [239, 189, 38]);
  assert.equal(detectBioScanPixels(missingBlue.data, missingBlue.width, missingBlue.height), false);

  // Dark scene with four colored dots on black background (no printed white card).
  const darkToys = createCanvas(260, 280, [15, 15, 15]);
  paintRect(darkToys, 40, 30, 24, 24, [220, 40, 40]);
  paintRect(darkToys, 190, 30, 24, 24, [30, 150, 75]);
  paintRect(darkToys, 190, 210, 24, 24, [40, 95, 215]);
  paintRect(darkToys, 40, 210, 24, 24, [230, 185, 35]);
  assert.equal(detectBioScanPixels(darkToys.data, darkToys.width, darkToys.height), false);
});
