// The local cut (`temporalWgsl.ts`, `preBlurWgsl.ts`, `spPreWeight`; #1598): a pixel that holds no history — the road a car just uncovered —
// starts it from the wide pre-blur over its surface, counted as the samples it holds, at most half the young history's settled count. It
// started from its one draw, counting none: one image's probes and jitter at a pixel, half of it at the next image, a third at the one
// after, young for eight — the comet tail of speckles along the whole path behind every car.
import test from 'node:test'
import assert from 'node:assert/strict'
import { preBlur } from './preBlur.fixture.ts'
import { SCREEN_PROBE_FLAGS as F } from './screen/screenProbeLayout.ts'
import { temporalPixel } from './temporalPixel.fixture.ts'

const grey = (c: number) => [c, c, c]

/** The wide pre-blur over the pixel's surface: its light and occlusion's amount, the weight it holds and its samples' effective count
 *  (the weight unless named). */
type Wide = { light: number; occlusion: number; support: number; count?: number }

/** A road pixel a car just uncovered — no history; this image's draw 0.3 (a few rays in a thousand moving), its occlusion texel 0.2 under
 *  a 3 × 3 box of 0.6 ± 0.05 — with the wide pre-blur `wide` or none, under `flags`, the probes' noise `noise` (-1: an estimate). */
const uncovered = (wide?: Wide, flags?: number, noise?: number) =>
  temporalPixel(
    {
      fresh: [...grey(0.3), 0.004],
      ...(noise !== undefined && { noise }),
      occlusion: [0, 1, 0, 0.2],
      hood: [
        [0, 1, 0, 0.6],
        [0.05, 0.05, 0.05, 0.05],
      ],
      ...(wide && {
        wide: {
          light: grey(wide.light),
          occlusion: [0, 1, 0, wide.occlusion],
          support: wide.support,
          count: wide.count,
        },
      }),
    },
    flags,
  )

/** A frames count read back from its word: fifteen codes over the longest history of ten, a third of an image apart. */
const near = (frames: number, expected: number) => Math.abs(frames - expected) < 0.34

test('a pixel a car uncovers starts its history from the wide pre-blur over its surface and counts its samples: no draw shown', () => {
  // The road round it 0.8, its occlusion 0.62 on its side of the contact's edge, seventeen samples of weight one.
  const pixel = uncovered({ light: 0.8, occlusion: 0.62, support: 17 })
  assert.ok(
    Math.abs(pixel.light[0]! - 0.8) < 0.01,
    `the road's light, not the draw 0.3: ${pixel.light}`,
  )
  assert.ok(
    Math.abs(pixel.occlusion - 0.62) < 3e-3,
    `the road's occlusion, not the 3 × 3 mean 0.6 nor the texel 0.2: ${pixel.occlusion}`,
  )
  assert.ok(
    near(pixel.frames, 3) && near(pixel.occlusionFrames, 3),
    `four samples, half the young history's eight: ${pixel.frames}, ${pixel.occlusionFrames}`,
  )
  assert.ok(pixel.aside, 'still young: its neighbours’ histories are blended over it')
  assert.deepEqual(
    pixel.asked.map(({ radius, taps, stop }) => [radius, taps, stop]),
    [[16, 16, [0.6, 0.05]]],
    'one pre-blur: a probe tile of 16, sixteen taps, stopped at the 3 × 3 mean and its deviation',
  )
})

test('a seed counts the effective samples its pre-blur holds, one at the least, half the young history’s settled count at the most', () => {
  // Three samples: two images counted, exactly as the word codes them.
  const few = uncovered({ light: 0.8, occlusion: 0.62, support: 3, count: 3 })
  assert.equal(few.frames, 2)
  // Two neighbours of a weight of a half each: a support of two, an effective count of (1 + ½ + ½)² / (1 + ¼ + ¼) = 8 / 3.
  const thin = uncovered({ light: 0.8, occlusion: 0.62, support: 2, count: 4 / 1.5 })
  assert.ok(near(thin.frames, 4 / 1.5 - 1), `${thin.frames}`)
  assert.ok(near(uncovered({ light: 0.8, occlusion: 0.62, support: 64 }).frames, 3), 'held to four')
  // The pre-blur's own count: nine samples of weight one on a flat surface.
  const flat = preBlur(0, 1).count
  assert.ok(Math.abs(flat - 9) < 1e-6, `${flat}`)
})

test('the next image takes its draw at the share of the samples the seed counts: a fifth, where the draw alone took a half', () => {
  const first = uncovered({ light: 0.8, occlusion: 0.62, support: 17 })
  const next = temporalPixel({
    fresh: [...grey(0.3), 0.004],
    occlusion: [0, 1, 0, 0.62],
    hood: [
      [0, 1, 0, 0.62],
      [0.05, 0.05, 0.05, 0.05],
    ],
    kept: {
      light: first.light,
      occlusion: [0, 1, 0, first.occlusion],
      counts: [first.frames, 0, first.occlusionFrames],
    },
  })
  assert.ok(
    Math.abs(next.light[0]! - 0.7) < 0.025,
    `0.8 less a fifth of the 0.5 off: ${next.light}`,
  )
  assert.equal(
    next.preBlurred,
    false,
    'far from any mover, a history that holds images is not pre-blurred',
  )
})

test('a pixel starts from its own sample, counting none, where no neighbour on its surface weighs, its light is an estimate or no history is kept', () => {
  const alone = uncovered()
  assert.ok(Math.abs(alone.light[0]! - 0.3) < 0.01, `its own draw: ${alone.light}`)
  assert.ok(Math.abs(alone.occlusion - 0.6) < 3e-3, `the 3 × 3 mean: ${alone.occlusion}`)
  assert.deepEqual([alone.frames, alone.occlusionFrames], [0, 0])
  const wide = { light: 0.8, occlusion: 0.62, support: 17 }
  const estimate = uncovered(wide, undefined, -1)
  assert.deepEqual(
    [estimate.asked.length, estimate.frames],
    [0, 0],
    'an estimate is no measure to start from',
  )
  assert.ok(Math.abs(estimate.light[0]! - 0.3) < 0.01, `the estimate whole: ${estimate.light}`)
  const off = uncovered(wide, F.occlusion | F.occlusionTemporal | F.youngHistory)
  assert.deepEqual([off.asked.length, off.frames], [0, 0], 'no history kept: nothing to start')
})
