import test from 'node:test';
import assert from 'node:assert/strict';
import { BIOSCAN_KIT, CARD, cardShapes } from '../src/kits.js';
import { combineReadings, placeOnScale, readCard } from '../src/card-reader.js';
import { analyte, between, photograph } from './card-photo.js';

test('an uncovered window is empty while a colourless pad is the first step', () => {
  const reading = readCard(photograph({ nitrate: analyte('nitrate').steps[0].rgb }), BIOSCAN_KIT);
  assert.deepEqual(reading.results.map(result => result.state), ['empty', 'read', 'empty']);
  assert.equal(reading.results[1].step, 1);
});

test('a colour that is not on the scale is refused instead of rounded to the nearest step', () => {
  const reading = readCard(photograph({ ammonium: [40, 90, 200], nitrate: [60, 160, 70], ph: between('ph', 1) }), BIOSCAN_KIT);
  assert.deepEqual(reading.results.map(result => result.state), ['outside', 'outside', 'read']);
});

for (const [issue, scene] of Object.entries({
  bright: { exposure: 1.6 },
  dark: { exposure: 0.11 },
  shadow: { shade: (x, y) => x + y < 1100 ? 1 : 0.55 },
  blur: { blur: 9 },
  small: { corners: [[250, 300], [400, 300], [400, 527], [250, 527]] },
  // Clogged ink: every colour is wrong in its own way, which no single correction can undo.
  color: { print: rgb => rgb[0] === rgb[1] ? rgb : rgb.map((v, c) => Math.min(255, Math.max(0, v + (rgb[(c + 1) % 3] * 7) % 90 - 45))) },
})) {
  test('a poor photo is refused with a reason: ' + issue, () => {
    const pads = { ammonium: between('ammonium', 2), nitrate: between('nitrate', 1), ph: between('ph', 3) };
    const reading = readCard(photograph(pads, scene), BIOSCAN_KIT);
    assert.equal(reading.issue, issue, JSON.stringify(reading.quality));
    assert.deepEqual(reading.results, []);
    assert.ok(reading.message);
  });
}

// The strips and scales use the marker colours too, so two patches can pose as the missing corners.
for (const [side, corners] of Object.entries({
  bottom: [[90, 250], [530, 262], [560, 960], [40, 940]],
  top: [[90, -120], [540, -110], [532, 560], [88, 552]],
  left: [[-60, 70], [430, 78], [424, 752], [-70, 744]],
  right: [[200, 70], [690, 78], [684, 752], [194, 744]],
})) {
  test('a card cut off by the frame asks for its corners: ' + side, () => {
    assert.equal(readCard(photograph({ ammonium: between('ammonium', 2) }, { corners }), BIOSCAN_KIT).issue, 'missing');
  });
}

for (const [thing, [x0, y0, x1, y1], color] of [
  ['yellow cloth', [0, 700, 110, 815], [235, 190, 40]],
  ['blue cup', [540, 700, 618, 815], [40, 90, 200]],
  ['red lid', [0, 0, 80, 70], [215, 60, 50]],
  ['green leaf', [548, 0, 618, 70], [30, 130, 70]],
]) {
  test('a coloured thing beside the card does not pass for a corner: ' + thing, () => {
    const photo = photograph({ ammonium: between('ammonium', 2), nitrate: between('nitrate', 1), ph: between('ph', 3) },
      { corners: [[130, 120], [500, 126], [494, 640], [136, 634]] });
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) photo.data.set(color, (y * photo.width + x) * 4);
    assert.deepEqual(readCard(photo, BIOSCAN_KIT).results.map(result => result.step), [3, 2, 4]);
  });
}

test('frames that disagree are reported as unsteady', () => {
  const frame = position => ({ ok: true, results: [{ key: 'ammonium', state: 'read', position, lab: [0, 0, 0] }] });
  assert.equal(combineReadings([frame(1), frame(1.05), frame(0.98)]).results[0].state, 'read');
  assert.equal(combineReadings([frame(1), frame(1.05), frame(1.9)]).results[0].state, 'unsteady');
});

test('scale position is measured between the two nearest printed steps', () => {
  const scale = [[90, 0, 0], [70, 20, 0], [50, 40, 0]];
  assert.ok(Math.abs(placeOnScale([80, 10, 0], scale).position - 0.5) < 1e-9);
  assert.equal(placeOnScale([20, 70, 0], scale).matched, false);
});

test('card shapes stay on the paper and never overlap', () => {
  const shapes = cardShapes(BIOSCAN_KIT);
  shapes.forEach((a, i) => {
    assert.ok(a.x - a.w / 2 >= 0 && a.x + a.w / 2 <= CARD.width && a.y - a.h / 2 >= 0 && a.y + a.h / 2 <= CARD.height);
    for (const b of shapes.slice(i + 1)) {
      assert.ok(Math.abs(a.x - b.x) >= (a.w + b.w) / 2 - 0.01 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2 - 0.01);
    }
  });
});
