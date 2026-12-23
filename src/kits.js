// The printed card, its colour references and the sampling positions share one definition.
// scripts/make-card.mjs draws the card from it and src/card-reader.js reads the photo with it.
//
// `calibrated` stays false until the scale has been compared with laboratory results.
// While it is false the app reports the closest printed step and never a concentration.
const hex = value => [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16));

export const CARD = { width: 1000, height: 1414 };

// Clockwise from the top-left corner. The reader identifies orientation from the colour order.
export const MARKERS = [
  { color: 1, x: 97, y: 97, size: 110, hex: '#df3d36' },
  { color: 2, x: 903, y: 97, size: 110, hex: '#168754' },
  { color: 3, x: 903, y: 1317, size: 110, hex: '#2565d4' },
  { color: 4, x: 97, y: 1317, size: 110, hex: '#efbd26' },
];

const NEUTRALS = ['#e6e6e6', '#bdbdbd', '#8c8c8c', '#5a5a5a', '#2b2b2b'];
const STRIP_TOP = [NEUTRALS[0], '#c8463c', NEUTRALS[2], '#e8c33a', '#c64f8e', NEUTRALS[4], '#3e62b0', '#f2c9d3', '#4e9a4b', '#8a5a32'];
const STRIP_BOTTOM = ['#e08a3c', NEUTRALS[1], '#7b4fa0', '#d9e6a8', NEUTRALS[3], '#3aa0b5', '#f6e7b0', '#a31d5e', '#b7d9e8', '#6e7f3a'];
const strip = (colors, y) => colors.map((value, i) => ({
  x: 200 + i * 66.6, y, w: 60, h: 60, hex: value, rgb: hex(value), neutral: NEUTRALS.includes(value),
}));

export const CALIBRATION = [...strip(STRIP_TOP, 285), ...strip(STRIP_BOTTOM, 990)];
export const BLUR_PATCH = CALIBRATION.find(patch => patch.hex === NEUTRALS[4]);

// Unprinted paper used to measure how evenly the card is lit.
export const WHITE_PROBES = [
  ...[285, 450, 640, 830, 990].flatMap(y => [{ x: 118, y }, { x: 882, y }]),
  ...[450, 640, 830].map(y => ({ x: 310, y })),
].map(point => ({ ...point, w: 26, h: 26 }));

function row(key, y, colors) {
  const width = colors.length === 5 ? 80 : 100;
  const pitch = 500 / colors.length;
  return {
    key,
    window: { x: 210, y, w: 120, h: 120 },
    steps: colors.map((value, i) => ({ x: 350 + pitch * (i + 0.5), y, w: width, h: 100, hex: value, rgb: hex(value) })),
  };
}

export const BIOSCAN_KIT = {
  id: 'BS-1',
  name: 'BioScan BS-1',
  calibrated: false,
  analytes: [
    { ...row('ammonium', 450, ['#f7f0c8', '#f0cf6b', '#dd9a33', '#a85a1e']), title: 'Үнэрийн ачаалал', chem: 'Аммони · NH₄⁺', short: 'аммони', levels: true },
    { ...row('nitrate', 640, ['#f9ebef', '#efa9c2', '#d9558c', '#a31d5e']), title: 'Бохирдлын хуримтлал', chem: 'Нитрат · NO₃⁻', short: 'нитрат', levels: true },
    { ...row('ph', 830, ['#e2603a', '#edb23c', '#b7c443', '#3f9a5b', '#2f6c9e']), title: 'Хөрсний орчин', chem: 'Хүчиллэг / шүлтлэг · pH', short: 'pH', levels: false },
  ],
};

// Flat colour rectangles of the card. `pads` maps an analyte to the colour lying on its window.
export function cardShapes(kit, pads = {}) {
  const shapes = [
    ...MARKERS.map(({ x, y, size, hex: value }) => ({ x, y, w: size, h: size, rgb: hex(value) })),
    ...CALIBRATION,
  ];
  for (const analyte of kit.analytes) {
    shapes.push(...analyte.steps);
    const { x, y } = analyte.window;
    // An uncovered window shows this dark mark, which tells an empty card from a colourless result.
    shapes.push(pads[analyte.key]
      ? { x, y, w: 92, h: 92, rgb: pads[analyte.key] }
      : { x, y, w: 56, h: 56, rgb: hex('#2b2b2b') });
  }
  return shapes;
}
