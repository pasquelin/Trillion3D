// The reference capture on the device (`referenceCapture.ts`), on generated scenes drawn by
// `createWorld` (`referenceCapturePage.ts`): two worlds' references of one still lit view are as
// close as the views they hold; each sample is a new image of the still view, its noise one index
// on, the camera and the view's revision those of the held view; one ray a soft shadow is smoother
// in the reference than in the held frame; a flat wall is the same at one sample and at sixteen; with no
// random term the reference is one plain frame, the bloom's halo too; with the bounce on, its mean
// light is that of as many plain frames, each its own noise; a hard edge's pixel is the
// display of the light its samples see; a noisy wall's mean does not drift with the samples' count;
// an edge is drawn at its coverage; the mode off, a frame's draws, dispatches and targets are a
// world's that never had the option, and a capture leaves none behind; a planar mirror in view is
// refused.
//
//   node bench/dawn/proofs.ts tests/gpu/frame/reference-capture.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { runPageProof } from '../../kit/device/enginePageProof.ts'
import { fromUnorm8, srgbToLinear } from '../../../packages/math/src/color/color.ts'

/** Half the widest step of an 8-bit sRGB byte in linear light, and the display's dither, one step:
 *  what an edge pixel's light may be off by beside its samples. */
const STEP = srgbToLinear(fromUnorm8(255)) - srgbToLinear(fromUnorm8(254))
const BYTE = STEP / 2 + STEP
/** The display's dither, a step at most either way in each image (`ditherOf`): one image against the
 *  mean of sixteen is two steps apart at most, their means none. */
const DITHER = 2

type Readings = Record<string, Record<string, unknown> & { error?: string }>

let readings: Readings
const read = async () =>
  (readings ??= (await runPageProof(
    resolve(import.meta.dirname, 'referenceCapturePage.ts'),
    'referenceCapture',
  )) as unknown as Readings)

/** The readings of `point`, printed, refused where it failed. */
async function point(name: string) {
  const all = await read()
  const got = all[name]!
  console.log(name, JSON.stringify(got))
  assert.equal(got.error, undefined, `${name}: ${got.error} ${JSON.stringify(got.details)}`)
  return got as Record<string, never>
}

test('the references of one still lit view, each world opened afresh, are as close as the views the worlds hold', async () => {
  const { held, apart, shownApart } = await point('twice')
  assert.deepEqual(held, [true, true], 'the lit view holds')
  // Two worlds' held views already differ by a display step on some pixels (the frames each drew
  // to hold, its histories'): the reference adds no difference of its own.
  const [pixels, step] = apart as number[]
  const [, shownStep] = shownApart as number[]
  assert.ok(step! <= shownStep!, `${pixels} px at most ${step} apart, the views ${shownStep}`)
})

test('each sample is a new image, its noise one index on; one ray a soft shadow is smoother in the reference than in the frame the view holds', async () => {
  const { samples, roughness, band, reads } = await point('samples')
  const drawn = samples as { noise: number; verdict: string }[]
  assert.equal(drawn.length, 16, 'one new image a sample')
  assert.equal(new Set(drawn.map((s) => s.noise)).size, 16, 'a noise index of its own each')
  for (const { verdict } of drawn) assert.ok(['drawn', 'noiseFinal'].includes(verdict), verdict)
  assert.ok(band > 20, `a penumbra of ${band} pixels`)
  assert.equal(reads, 1, 'the last sample’s image read alone, its frame having summed them all')
  const { one: frame, reference } = roughness as { one: number; reference: number }
  assert.ok(reference < frame, `the reference ${reference} smoother than one frame ${frame}`)
})

test('no pass sees motion while the samples draw, and a flat wall is the same at one sample and at sixteen', async () => {
  const { views, stillView, cameraMoved, motion } = await point('samples')
  assert.deepEqual(views, [stillView], 'the view’s revision that of the held view')
  assert.equal(cameraMoved, false, 'the engine camera that of the held view, bit for bit')
  for (const word of motion as ({ moved: boolean } | null)[])
    assert.ok(word === null || !word.moved, 'no motion measured')
  const { largest, meanApart } = await point('flatWall')
  assert.ok(largest <= DITHER, `the wall within the dither: ${largest}`)
  assert.ok(Math.abs(meanApart) <= 0.5, `and the same light: ${meanApart}`)
})

test('with no random term the reference is one plain frame, on the far wall and in the bloom’s halo, whatever the display', async () => {
  const { held, light, truth, accumulated } = await point('direct')
  type Region = { largest: number; mean: number }
  type Read = Record<'halo' | 'far', Region>
  const { halo, far } = light as Record<string, number>
  assert.deepEqual(held, [true, true])
  assert.ok(halo! > far! + 8, `the emitter's halo: ${halo}, the far wall ${far}`)
  // What the temporal antialiasing changes, against the frame a world with it holds: told, not bound.
  console.log(`reference minus the antialiased frame, mean steps: ${JSON.stringify(accumulated)}`)
  for (const [display, read] of Object.entries(truth as Record<string, Read>))
    for (const [region, at] of Object.entries(read))
      assert.ok(
        at.largest <= 1,
        `${display}, ${region}: a pixel ${at.largest} steps from the plain frame, the mean ${at.mean}`,
      )
})

test('a reference sample is drawn as a plain frame: the bounce on, the mean light of sixteen samples is that of sixteen plain frames, a noise index each', async () => {
  const { held, frames, noises, apart, heldApart } = await point('plainMean')
  assert.equal(held, true)
  assert.deepEqual([frames, noises], [16, 16], 'sixteen plain frames, a noise index each')
  // The frame the view holds is one draw of the bounce's noise, on its final phase: told, not bound.
  console.log(`the held frame minus the plain frames' mean, steps: ${JSON.stringify(heldApart)}`)
  for (const [region, steps] of Object.entries(apart as Record<string, number>))
    assert.ok(
      Math.abs(steps) <= 0.25,
      `${region}: the reference ${steps} steps from the plain frames`,
    )
})

test('a hard edge’s pixel is the display of the light its samples see, not the mean of the displayed images', async () => {
  const { seen, patch, edge, worst, afterCurve } = await point('edge')
  assert.ok(seen > 0.25 && seen < 0.75, `the edge's pixel half covered: ${seen}`)
  // The proof tells the two apart: accumulated after the tone curve, the pixel would be far off.
  assert.ok(Math.abs(afterCurve - patch) > 4, `after the curve ${afterCurve}, the display ${patch}`)
  assert.ok(
    worst <= 1,
    `the edge ${edge} (worst row ${worst} off), the display of its light ${patch}, after the curve ${afterCurve}`,
  )
})

test('a noisy wall’s mean light is the same at sixteen samples and at sixty-four', async () => {
  const { held, apart, worst } = await point('count')
  assert.deepEqual(held, [true, true])
  assert.ok(worst <= 0.25, `a quarter's mean apart by ${worst} steps: ${JSON.stringify(apart)}`)
})

test('an edge is drawn at its coverage: within 1/N parallel to a side, within 1/factor turned', async () => {
  const { worst0, worst20 } = await point('edges')
  assert.ok(worst0 <= 1 / 16 + BYTE, `straight: ${worst0}`)
  assert.ok(worst20 <= 1 / 4 + BYTE, `turned: ${worst20}`)
})

test('the mode off draws and holds what a world never given it does; a capture leaves nothing behind', async () => {
  const { never, off, after, neverLeft, offLeft, afterLeft } = await point('off')
  assert.deepEqual(off, never)
  assert.deepEqual(after, never)
  // Within each world, its ledger after the capture is the one before: the readback rings too.
  assert.deepEqual([neverLeft, offLeft, afterLeft], [{}, {}, {}])
})

test('a capture with a planar mirror in view is refused by name, the view held before it', async () => {
  const { held, refused } = await point('mirror')
  assert.equal(held, true)
  assert.equal(refused, 'REFERENCE_PLANAR_MIRROR')
})

test('a reference taken with the meter caught mid-adaptation is the one taken with the meter settled, within the A/A bound', async () => {
  const got = await point('exposure')
  const { held, adapting, meanApart } = got
  const [caught, references, views] = [got.caught, got.references, got.views] as number[][]
  assert.deepEqual(held, [true, true, true], 'each view held before its meter was moved')
  assert.equal(adapting, true, 'the meter caught on its way')
  // The A/A bound: two settled worlds' references, or their held views, a display step apart.
  const bound = Math.max(references![1]!, views![1]!)
  console.log(`A/A bound ${bound}; caught ${JSON.stringify(caught)}, mean ${meanApart}`)
  assert.ok(caught![1]! <= bound, `the caught reference ${caught![1]} apart, the bound ${bound}`)
})
