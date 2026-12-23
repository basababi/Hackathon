import test from 'node:test';
import assert from 'node:assert/strict';
import { BIOSCAN_KIT } from '../src/kits.js';
import { labFromLinear, placeOnScale, readCard } from '../src/card-reader.js';
import { analyte, between, decode, photograph } from './card-photo.js';

// An inkjet that prints everything paler and warmer than the card file asks for.
const cheapPrinter = ([r, g, b]) => [r + (255 - r) * 0.12, g + (255 - g) * 0.08, b + (235 - b) * 0.1].map(Math.round);
const scenes = {
  'even daylight': {},
  'warm lamp': { light: [1, 0.78, 0.5], exposure: 0.85 },
  'cool shade': { light: [0.74, 0.9, 1], exposure: 0.6 },
  'light from one side': { shade: x => 1.1 - x / 1000 * 0.45 },
  'phone tone curve and crosstalk': { contrast: 0.6, crosstalk: 0.18, light: [1, 0.9, 0.75] },
  'tilted phone': { corners: [[130, 110], [500, 80], [560, 760], [60, 730]] },
  'card turned sideways': { width: 820, height: 620, corners: [[744, 80], [752, 540], [78, 532], [70, 88]] },
  'noisy video frame': { width: 480, height: 640, corners: [[60, 50], [420, 56], [414, 590], [66, 584]], noise: 4, contrast: 0.4, light: [1, 0.88, 0.7] },
  'cheap printer under a warm lamp': { print: cheapPrinter, light: [1, 0.85, 0.65] },
};

for (const [name, scene] of Object.entries(scenes)) {
  test('reads the colour on the card rather than a preset: ' + name, () => {
    for (const truth of [{ ammonium: 0, nitrate: 2, ph: 2 }, { ammonium: 1.5, nitrate: 0.5, ph: 3.4 }, { ammonium: 3, nitrate: 3, ph: 0 }]) {
      const pads = Object.fromEntries(Object.entries(truth).map(([key, position]) => [key, between(key, position, scene.print)]));
      const reading = readCard(photograph(pads, scene), BIOSCAN_KIT);
      assert.equal(reading.ok, true, reading.issue + ' ' + JSON.stringify(reading.quality));
      for (const { key, state, position } of reading.results) {
        assert.equal(state, 'read', key);
        // The same colours without a camera: a blend of two steps is not exactly halfway in CIELAB.
        const lab = rgb => labFromLinear(rgb.map(decode));
        const ideal = placeOnScale(lab(pads[key]), analyte(key).steps.map(step => lab((scene.print || (rgb => rgb))(step.rgb)))).position;
        assert.ok(Math.abs(position - ideal) <= 0.15, `${key}: ${position} instead of ${ideal}`);
      }
    }
  });
}
