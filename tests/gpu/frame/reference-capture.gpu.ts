// The reference capture on the device (`referenceCapture.ts`), on generated scenes drawn by
// `createWorld` (`referenceCapturePage.ts`): two worlds' references of one still lit view are as
// close as the views they hold; each sample is a new image of the still view, its noise one index
// on, the camera and the view's revision those of the held view; one ray a soft shadow is smoother
// in the reference than in its samples; a flat wall is the same at one sample and at sixteen; the
// effect chain is drawn and one exposure serves the image; an edge is drawn at its coverage; the
// mode off, a frame's draws, dispatches and targets are a world's that never had the option, and a
// capture leaves none behind.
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

test('each sample is a new image, its noise one index on; one ray a soft shadow is smoother in the reference than in its samples', async () => {
  const { samples, roughness, band, spread, reads } = await point('samples')
  const drawn = samples as { noise: number; verdict: string }[]
  assert.equal(drawn.length, 16, 'one new image a sample')
  assert.equal(new Set(drawn.map((s) => s.noise)).size, 16, 'a noise index of its own each')
  for (const { verdict } of drawn) assert.ok(['drawn', 'noiseFinal'].includes(verdict), verdict)
  assert.ok(band > 20, `a penumbra of ${band} pixels`)
  assert.equal(reads, 16, 'each sample read back')
  console.log(`the penumbra moves ${spread} a pixel from sample to sample`)
  const { samples: frame, reference } = roughness as { samples: number; reference: number }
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

test('the reference holds the effect chain and one exposure for the whole image', async () => {
  const { ring, far, ringOne, farApart, farMeanApart } = await point('bloom')
  assert.ok(ring > far + 8, `the emitter's halo: ${ring} around it, ${far} far from it`)
  assert.ok(Math.abs(ring - ringOne) < 6, `the halo the frame shows: ${ringOne}`)
  assert.ok(farApart <= DITHER, `the far wall within the dither of the frame: ${farApart}`)
  assert.ok(Math.abs(farMeanApart) <= 0.5, `at the exposure the view holds: ${farMeanApart}`)
})

test('an edge is drawn at its coverage: within 1/N parallel to a side, within 1/factor turned', async () => {
  const { worst0, worst20 } = await point('edges')
  assert.ok(worst0 <= 1 / 16 + BYTE, `straight: ${worst0}`)
  assert.ok(worst20 <= 1 / 4 + BYTE, `turned: ${worst20}`)
})

test('the mode off draws and holds what a world never given it does; a capture leaves nothing behind', async () => {
  const { never, off, after } = await point('off')
  assert.deepEqual(off, never)
  assert.deepEqual(after, never)
})

test('a sharp edge reflected in a planar mirror is as narrow in the reference as the edge seen directly', async () => {
  const { held, reference: ramps, shown, reflectedLight } = await point('mirror')
  const reference = ramps as { direct: number; reflected: number }
  assert.equal(held, true)
  assert.ok(reflectedLight > 100, `the reflection drawn: ${reflectedLight}`)
  console.log(`ramps, reference ${JSON.stringify(reference)}, frame ${JSON.stringify(shown)}`)
  assert.ok(
    reference.reflected <= reference.direct,
    `reflected ${reference.reflected} px, direct ${reference.direct}`,
  )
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
