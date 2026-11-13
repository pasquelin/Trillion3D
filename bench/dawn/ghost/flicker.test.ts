// The still-view flicker on frames whose second differences are known by construction: a still
// sequence has none, an even drift none, an alternating pixel twice its step at every inner frame.
import test from 'node:test'
import assert from 'node:assert/strict'
import { stillFlicker } from './flicker.ts'

/** A 4 × 4 grey picture, `set` changing what it wants. */
function frame(set: (rgba: Uint8Array) => void = () => {}) {
  const rgba = new Uint8Array(64).fill(128)
  set(rgba)
  return { width: 4, height: 4, rgba }
}

test('a still sequence does not flicker', () => {
  assert.deepEqual(stillFlicker(Array.from({ length: 5 }, () => frame())), {
    frames: 5,
    over3: 0,
    over10: 0,
    over25: 0,
  })
})

/** Frame `t` of five: pixel 5's red alternates by 10 (second difference 20), pixel 7's blue by 5
 *  (10, not above 10), pixel 12's red spikes by 40 at frame 2 (40, 80, 40), pixel 9's green
 *  drifts evenly (0) and pixel 2's alpha alternates (not colour). */
function* flickering() {
  for (let t = 0; t < 5; t++)
    yield frame((rgba) => {
      rgba[5 * 4] = t % 2 ? 110 : 100
      rgba[7 * 4 + 2] = t % 2 ? 5 : 0
      rgba[12 * 4] = t === 2 ? 40 : 0
      rgba[9 * 4 + 1] = 50 + 10 * t
      rgba[2 * 4 + 3] = t % 2 ? 0 : 255
    })
}

// 3 inner frames × 16 pixels = 48 pairs: above 3, pixels 5, 7 and 12 at each (9); above 10,
// pixels 5 and 12 (6); above 25, pixel 12 (3).
test('an alternating or spiking pixel flickers, an even drift and the alpha do not', () => {
  assert.deepEqual(stillFlicker(flickering()), {
    frames: 5,
    over3: 9 / 48,
    over10: 6 / 48,
    over25: 3 / 48,
  })
})

test('fewer than three frames, or a frame of another size, is refused', () => {
  assert.throws(() => stillFlicker([frame(), frame()]), /BENCH_GHOST_FRAMES/)
  const small = { width: 2, height: 2, rgba: new Uint8Array(16) }
  assert.throws(() => stillFlicker([frame(), frame(), small]), /BENCH_GHOST_SIZE/)
})
