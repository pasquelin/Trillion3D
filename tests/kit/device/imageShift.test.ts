import test from 'node:test'
import assert from 'node:assert/strict'
import { meanShift, windowShifts } from './imageShift.ts'

const WIDTH = 64,
  HEIGHT = 64

/** A grey RGBA gradient, `paint` writing over it. */
function image(paint: (pixels: Uint8Array, k: number, x: number, y: number) => void = () => {}) {
  const pixels = new Uint8Array(WIDTH * HEIGHT * 4)
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      const k = (y * WIDTH + x) * 4
      pixels.fill(40 + x + y, k, k + 3)
      pixels[k + 3] = 255
      paint(pixels, k, x, y)
    }
  return pixels
}

/** A square of `side` texels from (`at`, `at`) drawn red at 200. */
const patch = (at: number, side: number) =>
  image((p, k, x, y) => {
    if (x >= at && x < at + side && y >= at && y < at + side) p[k] = 200
  })

test('one image moves nothing', () => {
  const a = image()
  assert.deepEqual(meanShift(a, a), [0, 0, 0])
  assert.deepEqual(windowShifts(a, a, WIDTH), { shift: 0, error: 0 })
})

test('a noise of zero mean shifts no window, a patch left in one place shifts its own', () => {
  const reference = image()
  // A step up or down, texel by texel: zero on average over any whole window.
  const noisy = image((p, k, x, y) => p.fill(p[k] + ((x + y) % 2 ? 2 : -2), k, k + 3))
  assert.ok(Math.abs(meanShift(noisy, reference)[0]) < 1e-9)
  assert.deepEqual(windowShifts(noisy, reference, WIDTH), { shift: 0, error: 2 })
  const cell = patch(8, 8)
  assert.ok(meanShift(cell, reference)[0] < 3, 'diluted over the whole image')
  assert.ok(windowShifts(cell, reference, WIDTH).shift > 100, 'whole in its window')
  assert.ok(windowShifts(reference, cell, WIDTH).shift > 100, 'darker as brighter')
})

test('a patch of half a window across the corner of four lies whole in a sliding one', () => {
  // Texels 6 to 9: across the corner of the windows at 0 and 8, inside the one at 4.
  const { shift } = windowShifts(patch(6, 4), image(), WIDTH)
  assert.ok(shift > 25, `${shift}: sixteen texels of 64 moved by about 140`)
})

test('an edge drawn a texel aside errs in its windows, whatever its column', () => {
  // A column of texels brighter, the next darker: a moved edge, zero on average where a window holds
  // both, which its shift misses and its error does not.
  for (const at of [19, 20]) {
    const moved = image((p, k, x) => {
      if (x === at) p.fill(p[k] + 60, k, k + 3)
      if (x === at + 1) p.fill(p[k] - 60, k, k + 3)
    })
    const { error } = windowShifts(moved, image(), WIDTH)
    assert.equal(error, 15, `at ${at}: two columns of eight at 60, over a window of 64`)
  }
})

test('the windows reach the last texels of a side the stride does not divide', () => {
  // 66 texels wide: windows every 4 end at 63, and the last one lies against the edge.
  const width = 66,
    pixels = (paint: boolean) => {
      const p = new Uint8Array(width * 8 * 4)
      for (let y = 0; y < 8; y++)
        if (paint) p.fill(200, (y * width + 65) * 4, (y * width + 65) * 4 + 3)
      return p
    }
  assert.ok(windowShifts(pixels(true), pixels(false), width).shift > 20, 'the last column is seen')
})
