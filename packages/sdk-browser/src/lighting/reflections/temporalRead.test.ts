// How the reflections' accumulation reads a history in the last image (`temporalHistory`, run in JavaScript by `shaderRun`): the
// texels it loads and what it makes of them — a still view's point, on a texel's centre, takes that texel alone; a near mirror's
// hit's history, read sharp, goes through the temporal resolve's five-tap Catmull-Rom, texel by texel.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'

type Vec2 = [number, number]
type Read = { radiance: number[]; moment: number; count: number; valid: boolean; sharp: boolean }

const SIZE: Vec2 = [64, 32]
/** The depth of the points the tests read, in metres from the eye. */
const DEPTH = 10
/** A history texel as the stand-ins below tell it: its grey radiance, whether it holds, its moment, its count, its depth, and, where
 *  it is not grey, its colour. */
type Texel = [number, number, number, number, number, number[]?]
/** The history the tests write: texel (x, y) of radiance 1 + x + y / 100, moment 0.5, seven images, at the depth `DEPTH`. */
const field = ([x, y]: number[]): Texel => [1 + x + y / 100, 1, 0.5, 7, DEPTH]

/** The view the reads run under, every word the read's text takes as the frame writes it (`viewWrite.ts`): the last image's drawn
 *  size, no jitter, the setting's twelve images, its clamp, its history threshold of 3 % and its range, and a perspective's slab —
 *  a device depth `z` lies `1 / z` metres away (`reflectionLinearOfDevice`: its `A` none, its `B` one). */
const VIEW = {
  radiance: [...SIZE, 0, 0],
  jitter: [0, 0, 0, 0],
  denoise: [12, 1, 0.03, 10],
  slab: [0.01, 0, 1, 1],
}

/** The history read at `S` (pixels of the last image, a texel's centre at its index and a half), from the surface (`surface`)
 *  or the hit, over the texels `texel` gives, sharp where `sharp`; and the texels loaded. */
function readAt(S: Vec2, surface = false, texel: (at: number[]) => Texel = field, sharp = false) {
  const loads: number[][] = []
  const { temporalHistory } = shaderRun<{
    temporalHistory: (...args: unknown[]) => Read
  }>(wgslModule(REFLECTION_TEMPORAL_WGSL), ['temporalHistory'], {
    reflectionView: VIEW,
    historyIn: {},
    textureLoad: (_: object, at: number[]) => (loads.push([at[0], at[1]]), texel(at)),
    historyValid: (t: Texel) => t[1] > 0,
    texelRadiance: (t: Texel) => t[5] ?? [t[0], t[0], t[0]],
    historyMoment: (t: Texel) => t[2],
    historyCount: (t: Texel) => t[3],
    historyDepth: (t: Texel) => t[4],
    reflectionDenoised: (c: number[]) => c,
  })
  // The clip position of the point at `DEPTH` whose device position is the pixel `S`: `w` its depth, its device depth 1 / `DEPTH`.
  const ndc = [(S[0] / SIZE[0]) * 2 - 1, 1 - (S[1] / SIZE[1]) * 2]
  const clip = [ndc[0] * DEPTH, ndc[1] * DEPTH, 1, DEPTH]
  const read = temporalHistory(clip, [0, 0, 0], surface, [0, 0, 1], [0, 0, 1], 0.5, sharp)
  return { read, loads }
}

test('a still view’s point, within 1/256 of a pixel of a texel’s centre, reads that texel alone, bit for bit: one load, not four', () => {
  for (const surface of [false, true]) {
    const { read, loads } = readAt([20.5 + 1e-4, 10.5 - 1e-4], surface)
    assert.deepEqual(loads, [[20, 10]], 'one texel')
    assert.deepEqual(read, {
      radiance: [21.1, 21.1, 21.1],
      moment: 0.5,
      count: 7,
      valid: true,
      sharp: true,
    })
  }
  // Read sharp, the same one texel.
  assert.deepEqual(readAt([20.5 + 1e-4, 10.5], false, field, true).loads, [[20, 10]])
  // The surface's history refuses a texel whose depth is not the surface's, alone as among four.
  const far = readAt([20.5, 10.5], true, (at) => [...field(at).slice(0, 4), 2 * DEPTH] as Texel)
  assert.equal(far.read.valid, false)
})

test('a point a third of a pixel off a texel’s centre reads its four texels, weighed as they lie', () => {
  const { read, loads } = readAt([20.5 + 1 / 3, 10.5])
  assert.equal(loads.length, 4)
  // Along x a third of the way from texel 20 to 21: 21.1 + 1/3.
  assert.ok(Math.abs(read.radiance[0] - (21.1 + 1 / 3)) < 1e-9, `${read.radiance}`)
  assert.equal(read.sharp, false, 'a bilinear read softens')
})

/** A wave along x of half the Nyquist frequency, a period of four texels, about 1: 1 + cos(π/2 · (x + ½ − 33)) / 2, at its crest
 *  between texels 32 and 33. */
const wave = ([x, y]: number[]): Texel => [
  1 + 0.5 * Math.cos((Math.PI / 2) * (x + 0.5 - 33)),
  ...field([x, y]).slice(1),
] as Texel

test('read sharp, half a texel off, the hit’s history passes 1.25 √½ of half the Nyquist frequency, the temporal resolve’s five taps, where the bilinear read passes √½', () => {
  const kept = (sharp: boolean) => (readAt([33, 10.5], false, wave, sharp).read.radiance[0] - 1) / 0.5
  assert.ok(Math.abs(kept(true) - 1.25 * Math.SQRT1_2) < 1e-6, `${kept(true)}`)
  assert.ok(Math.abs(kept(false) - Math.SQRT1_2) < 1e-6, `${kept(false)}`)
  // Its weights sum to one: the moment and the count as they are.
  const { read } = readAt([33, 10.5], false, wave, true)
  assert.ok(Math.abs(read.moment - 0.5) < 1e-9 && Math.abs(read.count - 7) < 1e-9, `${read.count}`)
  assert.equal(read.sharp, true)
})

test('read sharp off both axes, twelve texels; where one of them holds no history, the four bilinearly; a channel its lobes sum below zero floored at zero, the others the Catmull-Rom’s', () => {
  assert.equal(readAt([33.3, 10.8], false, field, true).loads.length, 12)
  assert.equal(readAt([33.3, 10.8], false, field, false).loads.length, 4)
  // Texel (31, 10), the left tap's, holds none: the bilinear read, its four texels after the cross's.
  const hole = readAt([33.3, 10.8], false, (at) =>
    at[0] === 31 && at[1] === 10 ? ([0, 0, 0, 0, 0] as Texel) : field(at),
  true)
  assert.equal(hole.read.sharp, false)
  assert.deepEqual(hole.read.radiance, readAt([33.3, 10.8]).read.radiance)
  // Half a texel off along x, on the centres along y: the taps −1/16, 9/16, 9/16, −1/16 over texels 31 to 34. Red 0.01 within and 10
  // without: 2 · 9/16 · 0.01 − 2 · 10/16 < 0, floored at zero — where the centre tap alone took the bilinear read's 0.01 and kept the
  // long law; green and blue 5 within and 1 without: 2 · 9/16 · 5 − 2 · 1/16 = 5.5, the lobes' own, kept.
  const inner = (at: number[]): Texel => {
    const within = at[0] === 32 || at[0] === 33
    return [0, 1, 0.5, 7, DEPTH, within ? [0.01, 5, 5] : [10, 1, 1]]
  }
  const spike = readAt([33, 10.5], false, inner, true)
  assert.equal(spike.read.sharp, true)
  assert.equal(spike.read.radiance[0], 0, `${spike.read.radiance}`)
  for (const k of [1, 2]) assert.ok(Math.abs(spike.read.radiance[k]! - 5.5) < 1e-12, `${spike.read.radiance}`)
})
