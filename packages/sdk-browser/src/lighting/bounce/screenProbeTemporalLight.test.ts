// The light a pixel keeps (`temporalWgsl.ts`), the reference's per-pixel law: this image's read of the probes blended with the
// pixel's history — its light, its rough specular and its back alike — at `1 / (1 + N)`, `N` the images the history holds and this
// one, the longest at most, cut by the share of the light that moves to `(1 − fast) · longest`; at `1 / (1 + 4N)` where the pixel
// read no probe and `N` is one at least. The cut count is the one kept for the next image, with this image's share that moves.
// With no history, this image's read whole.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SCREEN_PROBE_FLAGS } from './screen/screenProbeLayout.ts'
import { LONGEST, temporalPixel } from './temporalPixel.fixture.ts'

const ROAD = {
  occlusion: [0, 1, 0, 0.6],
  hood: [
    [0, 1, 0, 0.6],
    [0.05, 0.05, 0.05, 0.05],
  ],
}
/** Whether `a` is `b` to what the 11-11-10 word the light is kept in holds (a sixty-fourth), and a thousandth. */
const near = (a: number, b: number) => Math.abs(a - b) <= b / 64 + 1e-3

/** The fixture's motion: a share moving past a fiftieth cuts, over a tenth (inverse fraction ten), at most nine tenths. The share
 *  `moving` of a light for a fast amount `fast` above none (`spFastAmount`: `(10 · moving − 0.2) / 0.8`). */
const movingFor = (fast: number) => (0.2 + 0.8 * fast) / 10

/** A pixel whose history holds `frames` images (the share `fastHeld` of their light moving) of no light, rough specular nor back; the
 *  probes read one for all three this image, the share `moving` of it moving (none: it read no probe). */
const pixelOf = (frames: number, moving: number, fastHeld = 0) =>
  temporalPixel({
    ...ROAD,
    fresh: [1, 1, 1, moving],
    rough: [1, 1, 1],
    back: [1, 1, 1],
    kept: {
      light: [0, 0, 0],
      rough: [0, 0, 0],
      back: [0, 0, 0],
      occlusion: [0, 1, 0, 0.6],
      counts: [frames, fastHeld, LONGEST],
    },
  })

test('the light, its rough specular and its back take this image’s read at 1 / (1 + N), N the images the history holds and this one', () => {
  // Histories of 1, 3 and 7 images, and one held at the longest: N is 2, 4, 8 and the longest, ten.
  for (const [held, N] of [
    [1, 2],
    [3, 4],
    [7, 8],
    [LONGEST, LONGEST],
  ]) {
    const pixel = pixelOf(held!, 0.004)
    for (const [what, value] of [
      ['light', pixel.light[0]!],
      ['rough specular', pixel.rough[0]!],
      ['back', pixel.back[0]!],
    ] as const)
      assert.ok(
        near(value, 1 / (1 + N!)),
        `${held} images held: the ${what} ${value}, not 1/${1 + N!}`,
      )
    assert.ok(
      Math.abs(pixel.frames - N!) < 1e-9,
      `${held} images held: ${pixel.frames} kept, not ${N}`,
    )
  }
})

test('the share of the light that moves cuts the count to (1 − fast) · longest: the light blended by the cut count, which is the one kept', () => {
  // A fast amount of 0.6 leaves four images of the ten, 0.8 two, the most (0.9) one.
  for (const [fast, N] of [
    [0.6, 4],
    [0.8, 2],
    [0.9, 1],
  ]) {
    const pixel = pixelOf(LONGEST, movingFor(fast!))
    assert.ok(
      near(pixel.light[0]!, 1 / (1 + N!)),
      `fast ${fast}: ${pixel.light[0]}, not 1/${1 + N!}`,
    )
    assert.ok(Math.abs(pixel.frames - N!) < 0.7, `fast ${fast}: ${pixel.frames} kept, not ${N}`)
  }
  // Past its most the amount is held there: one image, never none.
  const most = pixelOf(LONGEST, 0.5)
  assert.ok(near(most.light[0]!, 1 / 2), `${most.light[0]}`)
})

test('the history’s own share that moves cuts too, held to its most; what is kept is this image’s share, not the history’s', () => {
  // This image still (0.004 moving: no amount), its history's share 0.6: four images.
  const still = pixelOf(LONGEST, 0.004, 0.6)
  assert.ok(near(still.light[0]!, 1 / 5), `${still.light[0]}`)
  assert.ok(Math.abs(still.frames - 4) < 1e-9, `${still.frames} kept`)
  assert.equal(still.fastHeld, 0, 'this image moves none: none kept')
  // The history's share past the most is held to it: one image.
  assert.ok(near(pixelOf(LONGEST, 0.004, 1).light[0]!, 1 / 2))
  // A moving image keeps its own share.
  assert.ok(pixelOf(LONGEST, movingFor(0.6)).fastHeld > 0.5)
})

test('a pixel that read no probe leans on its history: 1 / (1 + 4N), its count kept, not dropped', () => {
  for (const [held, N] of [
    [1, 2],
    [LONGEST, LONGEST],
  ]) {
    const pixel = pixelOf(held!, 0)
    assert.ok(
      near(pixel.light[0]!, 1 / (1 + 4 * N!)),
      `${held} held: ${pixel.light[0]}, not 1/${1 + 4 * N!}`,
    )
    assert.ok(Math.abs(pixel.frames - N!) < 1e-9, `${held} held: ${pixel.frames} kept, not ${N}`)
  }
  assert.equal(pixelOf(LONGEST, 0).aside, false, 'a settled history: not set aside')
})

test('a pixel with no history shows this image’s read whole and counts none, and keeps this image’s share that moves', () => {
  const pixel = temporalPixel({ ...ROAD, fresh: [0.8, 0.8, 0.8, 0.004] })
  assert.ok(near(pixel.light[0]!, 0.8), `${pixel.light}`)
  assert.deepEqual([pixel.frames, pixel.aside], [0, true], 'newly seen: young, filtered')
  assert.equal(pixel.fastHeld, 0, 'its light still')
  // Half of its light moving: the most, 0.9, kept for the next image, which takes it as its history's share.
  const moving = temporalPixel({ ...ROAD, fresh: [0.8, 0.8, 0.8, 0.5] })
  assert.equal(moving.frames, 0)
  assert.ok(moving.fastHeld > 0.85, `${moving.fastHeld}`)
  // Where no history is read, none is kept.
  const unread = temporalPixel(
    { ...ROAD, fresh: [0.8, 0.8, 0.8, 0.5] },
    SCREEN_PROBE_FLAGS.occlusion | SCREEN_PROBE_FLAGS.youngHistory,
  )
  assert.equal(unread.fastHeld, 0)
})

test('a pixel that read nothing and holds nothing keeps nothing, set aside: the filter fills it from its neighbours', () => {
  const pixel = temporalPixel({ ...ROAD, fresh: [0, 0, 0, 0] })
  assert.deepEqual(pixel.word, [0, 0, 0, 0], 'no word of its own')
  assert.equal(pixel.aside, true)
})
