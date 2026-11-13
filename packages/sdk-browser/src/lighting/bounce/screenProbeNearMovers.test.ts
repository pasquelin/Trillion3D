// Near what moves (`temporalWgsl.ts`, `spPreBlur`): the fresh light and occlusion pre-blurred over the pixel's surface (a quarter of a
// probe tile), the history accumulating them and held to their box, in place of the fast update's cut to an image, of the hold and of the
// occlusion's 3 × 3 clamp — no earlier wheel kept at a half under the body, no raw short history in blotches behind it, no speckle at the
// wheel's contact. Far from any mover nothing changes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { temporalShader } from './screen/temporalWgsl.ts'
import { LONGEST, temporalPixel } from './temporalPixel.fixture.ts'

const grey = (c: number) => [c, c, c]

/** A road pixel of settled occlusion whose history kept the light `light` over `frames` images (the fast update `fast` held, `hold` images
 *  still held after it), under the fresh light `fresh` (a share `moving` of it moving), with the pre-blur `pre` (its light and deviation,
 *  six of weight) or none. */
const road = (o: { light: number; frames: number; fast: number; hold?: number; fresh: number; moving: number; pre?: number }) =>
  temporalPixel({
    fresh: [...grey(o.fresh), o.moving],
    around: () => [...grey(o.fresh), o.moving],
    occlusion: [0, 1, 0, 0.6],
    hood: [
      [0, 1, 0, 0.6],
      [0.05, 0.05, 0.05, 0.05],
    ],
    kept: { light: grey(o.light), occlusion: [0, 1, 0, 0.6], counts: [o.frames, o.fast, LONGEST], hold: o.hold ?? 0 },
    ...(o.pre !== undefined && { pre: { light: grey(o.pre), deviation: grey(0.02), support: 6 } }),
  })

test('under a moving body the wheel’s place of the last image is not kept at a half: the box of this image’s road rejects it', () => {
  // The history holds the wheel's darkness, 0.3, cut to an image the image before; this image's draw is a dark probe, 0.25; the road
  // pre-blurred over its surface is 0.8 ± 0.02. At a half, the fast update's law showed 0.275, a ghost wheel, then one at a quarter.
  const pixel = road({ light: 0.3, frames: 1, fast: 0.9, fresh: 0.25, moving: 0.5, pre: 0.8 })
  assert.ok(pixel.preBlurred, 'near a mover the fresh light is pre-blurred')
  assert.ok(Math.abs(pixel.light[0]! - 0.8) < 0.06, `the road now, within the box: ${pixel.light}`)
})

test('under a moving body a history the box holds keeps its images: no draw of a probe shown at a half', () => {
  // The road's light 0.8 kept over ten images; this image's draw 0.3; the pre-blur 0.81 ± 0.02. The fast update's law cut it to one
  // image and showed 0.55: the speckle round every car.
  const pixel = road({ light: 0.8, frames: LONGEST, fast: 0.9, fresh: 0.3, moving: 0.5, pre: 0.81 })
  assert.equal(pixel.frames, LONGEST, 'its ten images')
  assert.ok(Math.abs(pixel.light[0]! - (0.8 + 0.01 / 11)) < 0.01, `an eleventh of the pre-blurred light: ${pixel.light}`)
})

test('behind the car, in the images held after it, the raw draw is never shown: the history goes to the pre-blurred road', () => {
  // The darkness the car left, 0.3, three images still held; this image's draws round the pixel all dark, 0.4; the road pre-blurred
  // 0.8. Held to the draws' range and cut whole, the history showed the raw 0.4: blotches a probe tile wide.
  const pixel = road({ light: 0.3, frames: 2, fast: 0, hold: 3, fresh: 0.4, moving: 0.004, pre: 0.8 })
  assert.ok(Math.abs(pixel.light[0]! - 0.8) < 0.06, `the pre-blurred road: ${pixel.light}`)
})

test('far from any mover nothing is pre-blurred, and where the pre-blur holds no neighbour the fast update’s law is the floor', () => {
  const still = road({ light: 0.8, frames: LONGEST, fast: 0, fresh: 0.75, moving: 0.004, pre: 0.8 })
  assert.equal(still.preBlurred, false, 'no mover, no hold, no change: the pass reads no neighbour')
  assert.equal(still.frames, LONGEST)
  const alone = temporalPixel({
    fresh: [...grey(0.3), 0.5],
    occlusion: [0, 1, 0, 0.6],
    hood: [
      [0, 1, 0, 0.6],
      [0.05, 0.05, 0.05, 0.05],
    ],
    kept: { light: grey(0.8), occlusion: [0, 1, 0, 0.6], counts: [LONGEST, 0, LONGEST] },
    pre: { light: grey(0.3), support: 1 },
  })
  assert.ok(alone.frames < 1, `the fast update's one image: ${alone.frames}`)
  assert.ok(Math.abs(alone.light[0]! - 0.55) < 0.01, `a half of the raw light: ${alone.light}`)
})

/** A road pixel under a moving body whose occlusion history held `held` and this image's search at it reads 0.2 (its few rays), the 3 × 3
 *  box 0.45 ± 0.15 (straddling the contact's edge), with the pre-blurred occlusion `pre` ± 0.02 (six of weight) or none. */
const contact = (held: number, pre?: number) =>
  temporalPixel({
    fresh: [1, 1, 1, 0.5],
    occlusion: [0, 1, 0, 0.2],
    hood: [
      [0, 1, 0, 0.45],
      [0.15, 0.15, 0.15, 0.15],
    ],
    kept: { light: [1, 1, 1], occlusion: [0, 1, 0, held], counts: [1, 0.9, LONGEST] },
    ...(pre !== undefined && {
      pre: { light: grey(1), occlusion: [0, 1, 0, pre], occlusionDeviation: [0.02, 0.02, 0.02, 0.02], support: 6 },
    }),
  })

test('at a wheel’s contact the occlusion goes to its pre-blur’s box: smooth, following the wheel, not the 3 × 3 box’s nor the raw rays', () => {
  // The contact's darkness 0.35 kept where the wheel was; the pre-blurred road 0.6. In the 3 × 3 box (0.3 to 0.6) the history stayed at
  // 0.35 with its images, this image's 0.2 an eleventh: the dark speckle round the contact.
  const left = contact(0.35, 0.6)
  assert.ok(Math.abs(left.occlusion - 0.6) < 0.04, `the road's occlusion now: ${left.occlusion}`)
  assert.ok(left.occlusionFrames < 1, `its images cut by how far it lay outside: ${left.occlusionFrames}`)
  const agreed = contact(0.6, 0.61)
  assert.equal(agreed.occlusionFrames, LONGEST, 'a history the box holds keeps its images')
  assert.ok(Math.abs(agreed.occlusion - (0.6 + 0.01 / 11)) < 3e-3, `an eleventh of the pre-blur: ${agreed.occlusion}`)
  // Where no pre-blur holds, the 3 × 3 clamp's law: the floor.
  const floor = contact(0.35)
  assert.ok(Math.abs(floor.occlusion - (0.35 + (0.2 - 0.35) / 11)) < 3e-3, `the 3 × 3 box's law: ${floor.occlusion}`)
})

/** The pre-blur alone, at the pixel (32, 32) of a 64 × 64 image of probe tile 16, turned by a quarter: the pixel reads 0.5 of light and
 *  of occlusion, every neighbour `light` where it is read and 0.8 of occlusion, its surface on the pixel's plane or `lift` above it — and
 *  `lift` too past `reach` pixels from the pixel. */
const preBlur = (lift: number, light: number, read = 1, reach = Infinity, far = lift) => {
  const { spPreBlur } = shaderRun<{
    spPreBlur: (at: number[], s: object, own: object, ownOcclusion: number[], occluded: boolean, turn: number) => {
      light: number[]
      deviation: number[]
      occlusion: number[]
      occlusionDeviation: number[]
      support: number
    }
  }>(temporalShader(1, [4, 2], true, 1), ['spPreBlur'], {
    sp: { size: [64, 64, 16, 0] },
    spDepthOf: () => 10,
    spSurfaceAt: (q: number[]) => ({
      lit: true,
      P: [0, Math.hypot(q[0]! - 32, q[1]! - 32) > reach ? far : lift, 0],
      N: [0, 1, 0],
      z: 0.5,
      foliage: false,
    }),
    spFreshOf: () => ({ light: [light, light, light, read], rough: [0, 0, 0], back: [0, 0, 0], noise: 0 }),
    spOcclusionTexel: () => [0, 1, 0, 0.8],
  })
  const own = { light: [0.5, 0.5, 0.5, 1], rough: [0, 0, 0], back: [0, 0, 0], noise: 0 }
  return spPreBlur([32, 32], { lit: true, P: [0, 0, 0], N: [0, 1, 0], z: 0.5, foliage: false }, own, [0, 1, 0, 0.5], true, 0.25)
}

test('the pre-blur: the pixel and its eight neighbours on its surface, their mean and its deviation over their count', () => {
  const plane = preBlur(0, 1)
  assert.equal(plane.support, 9, 'eight neighbours of weight one and the pixel')
  const mean = (0.5 + 8) / 9
  assert.ok(Math.abs(plane.light[0]! - mean) < 1e-9, `${plane.light}`)
  const deviation = Math.sqrt(((0.25 + 8) / 9 - mean * mean) / 9)
  assert.ok(Math.abs(plane.deviation[0]! - deviation) < 1e-9, `${plane.deviation}, not ${deviation}`)
  const off = preBlur(5, 1)
  assert.deepEqual([off.support, off.light[0], off.deviation[0]], [1, 0.5, 0], 'half a depth off the plane: none, the pixel alone')
  assert.equal(preBlur(0, 1, 0).support, 1, 'a neighbour that read no probe gives nothing')
})

test('the pre-blur reaches a quarter of a probe tile, never further: past it the live wheel’s darkness widened the box of its earlier place', () => {
  // Every pixel past 4.5 pixels of the pixel stands off its plane: at a quarter of a tile of 16 (four pixels) all eight neighbours weigh;
  // over half a tile five of them lay past it.
  assert.equal(preBlur(0, 1, 1, 4.5, 5).support, 9)
})

test('the pre-blur of the occlusion: the pixel’s and its neighbours’ by the same weights, the deviation of their mean', () => {
  const plane = preBlur(0, 1)
  const mean = (0.5 + 8 * 0.8) / 9
  assert.ok(Math.abs(plane.occlusion[3]! - mean) < 1e-9, `${plane.occlusion}`)
  const deviation = Math.sqrt(((0.25 + 8 * 0.64) / 9 - mean * mean) / 9)
  assert.ok(Math.abs(plane.occlusionDeviation[3]! - deviation) < 1e-9, `${plane.occlusionDeviation}, not ${deviation}`)
  assert.equal(preBlur(5, 1).occlusion[3], 0.5, 'off the plane: the pixel’s own')
})
