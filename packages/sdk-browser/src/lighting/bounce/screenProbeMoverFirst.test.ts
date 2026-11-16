// What the memory of the probes' light keeps beside a direction's light (#1598): its word — the hit it saw, the images it holds, whether a
// mover's light is in it —, the images climbing one at a time to the longest, and the importance sampling that gives a direction whose
// history is a mover's its ray first, so that the place a mover left takes its still light back the next image whatever the light's
// darkness there.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { historyReads } from './probeHistory.fixture.ts'
import { raysShader } from './screen/importanceWgsl.ts'
import { probeFilterShader } from './screen/probeFilterWgsl.ts'

const filter = probeFilterShader(8, [4, 2])
const rays = raysShader(8, 8, [4, 2])

/** The word's coding of the temporal filter of the probes, under a longest history of `longest` images. */
function words(longest: number) {
  return shaderRun<{
    spHistoryWord: (hit: number, images: number, mover: boolean) => number
    spWordImages: (word: number) => number
    spWordHit: (word: number) => number
    spWordMover: (word: number) => boolean
  }>(filter, ['spHistoryWord', 'spWordImages', 'spWordHit', 'spWordMover'], {
    sp: { counts: [longest, 0, 0, 0] },
  })
}

test('a direction’s word holds its halved hit, its images and the mover’s mark, a whole number a half float holds', () => {
  const ten = words(10)
  for (const [hit, images, mover] of [
    [0, 1, true],
    [20, 10, false],
    [127, 10, true],
    [64, 3, false],
  ] as const) {
    const word = ten.spHistoryWord(hit, images, mover)
    assert.ok(Number.isInteger(word) && Math.abs(word) < 2048, `${word}`)
    assert.deepEqual(
      [ten.spWordHit(word), ten.spWordImages(word), ten.spWordMover(word)],
      [hit, images, mover],
    )
  }
  // Past fifteen images each image up to fourteen, the last code the longest, and an image is never none.
  const thirty = words(30)
  assert.equal(thirty.spWordImages(thirty.spHistoryWord(5, 1, false)), 1)
  assert.equal(thirty.spWordImages(thirty.spHistoryWord(5, 14, false)), 14)
  assert.equal(thirty.spWordImages(thirty.spHistoryWord(5, 15, false)), 30)
  assert.equal(thirty.spWordImages(thirty.spHistoryWord(5, 0, false)), 0)
})

test('a still direction’s images climb an image at a time to the longest, whatever the longest', () => {
  for (const longest of [7, 10, 15, 30, 40]) {
    const { spHistoryWord, spWordImages } = words(longest)
    let images = 0
    const climbed: number[] = []
    for (let k = 0; k < 20; k++) {
      images = spWordImages(spHistoryWord(5, Math.min(images + 1, longest), false))
      climbed.push(images)
    }
    assert.equal(climbed[climbed.length - 1], longest, `${longest}: ${climbed}`)
    const most = Math.min(longest, 15)
    for (let k = 0; k + 1 < most; k++) assert.equal(climbed[k], k + 1, `${longest}: ${climbed}`)
  }
})

type RayPdf = {
  spRayPdf: (...args: [number, number[], number[], boolean, number, boolean]) => number
}

/** The probability the rays sort direction `t` by, its cosine lobes' being `cosine` (under the minimum of 0.005, or far above), its
 *  ray asked by a pixel the probe stands for. */
const pdfOf = (cosine: number, t: number[], share: number, mover: boolean) => {
  const scope = {
    sp: { weights: [0, 0, 0.005, 0] },
    spCosinePdf: () => cosine,
    spPdfWanted: () => true,
  }
  return shaderRun<RayPdf>(rays, ['spRayPdf'], scope).spRayPdf(0, t, [0, 0, 1], true, share, mover)
}

test('a direction whose history holds a mover’s light is sorted above every other, even where the lobes would give its ray away', () => {
  const under = pdfOf(0.001, [3, 3], 0.01, false)
  assert.ok(under < 0.005, `under the minimum, its ray given to another (${under})`)
  const first = pdfOf(0.001, [3, 3], 0.01, true)
  assert.ok(first > 1e30, 'above every other')
  assert.ok(first > pdfOf(1e6, [0, 0], 1, false), 'above the brightest direction the lobes see')
})

type Kept = { mover: boolean }
type Lighting = {
  spHistoryLighting: (P: number[], N: number[], depth: number, pixel: number[], t: number[]) => Kept
}

test('the importance sampling tells a direction’s history holds a mover’s light from the last image’s probes on its plane', () => {
  /** Whether the history of texel (0, 0) holds a mover's light, each probe round the point keeping `held[probe]` (an image else). */
  const mover = (held: Record<string, number>) => {
    const reads = historyReads((probe) => held[String(probe)] ?? 321)
    const { spHistoryLighting } = shaderRun<Lighting>(rays, ['spHistoryLighting'], reads)
    return spHistoryLighting([0, 0, 0.5], [0, 0, 1], 1, [0, 0], [0, 0]).mover
  }
  assert.equal(mover({}), false, 'none marked')
  assert.equal(mover({ '2,1': -321 }), true, 'a probe on its plane marked')
  assert.equal(mover({ '2,2': -321 }), false, 'the one off its plane is not read')
})
