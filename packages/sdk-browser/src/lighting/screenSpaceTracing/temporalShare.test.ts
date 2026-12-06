// The reflections' temporal filter weighs the history and the new image each by one over its luma plus 4 (`hdrWeight`): read in
// linear light, a history darker than the new image keeps more than its seven eighths. Read where that blend averages — each channel
// over its luma plus 4, c / (L + 4), the light a display compresses — it keeps exactly `SCREEN_REFLECTION_FILTER_MOST` parts to the
// new one's one, and the clamp to the neighbourhood's box only brings it nearer: a still view forgets a change to a display step in
// `imagesToForget(SCREEN_REFLECTION_FILTER_MOST)` images, the wait the unsettled mask holds it for. Run in JavaScript from the
// shipped text.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { STILL } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { DISPLAY_STEPS, imagesToForget } from '../bounce/screen/historyReady.ts'
import { PIXEL, scope, temporalFiltered, type V } from './screenSpaceRun.fixture.ts'
import { SCREEN_REFLECTION_FILTER_MOST } from './temporalWgsl.ts'

const KEPT = SCREEN_REFLECTION_FILTER_MOST / (SCREEN_REFLECTION_FILTER_MOST + 1)
/** A plus whose box spans a dark and a bright neighbour around a bright centre: a dark history lies inside it, unclamped. */
const color = (at: V) =>
  at[0] === PIXEL[0]! && at[1] === PIXEL[1]!
    ? [3, 2, 1, 1]
    : at[0] === PIXEL[0]! + 1
      ? [40, 40, 40, 1]
      : [0, 0, 0, 1]
/** A colour as the blend averages it: each channel over its luma (r + 2g + b, the view's scale 1) plus 4. */
const compressed = (c: V) => c.slice(0, 3).map((x) => x / (c[0]! + 2 * c[1]! + c[2]! + 4))
const filtered = (history: V, cut = false) =>
  temporalFiltered(scope(STILL, 0, { temporal: [0, 0, 1, cut ? 1 : 0] }), color, history)
/** The share of its gap to the new image the history keeps, channel by channel, under `read`. */
const kept = (history: V, read: (c: V) => V) => {
  const [h, f, r] = [read(history), read(filtered(history, true)), read(filtered(history))]
  return h.map((_, i) => (r[i]! - f[i]!) / (h[i]! - f[i]!))
}

// Mutants: the blend of one eighth made one sixteenth (`HISTORY_BLEND = 16`), red on the share; the weights read in linear light
// (`hdrWeight` returning 1), red on the compressed share.
test('the filter keeps seven eighths of its history where its blend averages, more in linear light for a darker history', () => {
  const dark = [0.1, 0.1, 0.1, 1]
  for (const share of kept(dark, compressed)) assert.ok(Math.abs(share - KEPT) < 1e-9, `${share}`)
  for (const share of kept(dark, (c) => c.slice(0, 3))) assert.ok(share > KEPT + 0.05, `${share}`)
})

test('a still view forgets a darker history to a display step in the images the unsettled mask waits for', () => {
  const target = compressed(filtered([0, 0, 0, 1], true))
  const gap = (c: V) => maxOf(compressed(c).map((x, i) => Math.abs(x - target[i]!)))
  let history = [0, 0, 0, 1]
  const first = gap(history)
  for (let image = 0; image < imagesToForget(SCREEN_REFLECTION_FILTER_MOST); image++)
    history = filtered(history)
  assert.ok(gap(history) <= first / DISPLAY_STEPS, `${gap(history)} of ${first}`)
})
