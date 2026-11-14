// Near what moves (`temporalWgsl.ts`, `spPreBlur`): the fresh light and occlusion pre-blurred over the pixel's surface on its side of an
// occluder's edge (a quarter of a probe tile), the history accumulating them and held to their box, in place of the fast update's cut to
// an image, of the hold and of the occlusion's 3 × 3 clamp, and a wide pre-blur shown where that cuts the history — no earlier wheel kept
// at a half under the body, no raw short history in blotches behind it, no speckle at the wheel's contact nor grain at the edges of the
// dark band under the body. Far from any mover nothing changes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { temporalShader } from './screen/temporalWgsl.ts'
import { LONGEST, temporalPixel } from './temporalPixel.fixture.ts'

const grey = (c: number) => [c, c, c]

/** A road pixel of settled occlusion whose history kept the light `light` over `frames` images (the fast update `fast` held, `hold` images
 *  still held after it), under the fresh light `fresh` (a share `moving` of it moving), with the box's pre-blur `pre` (its light and
 *  deviation, six of weight) or none, and the value's `wide` where the history is cut (twelve of weight; the box's unless named). */
type Road = {
  light: number
  frames: number
  fast: number
  hold?: number
  fresh: number
  moving: number
  pre?: number
  wide?: number
}
const road = (o: Road) =>
  temporalPixel({
    fresh: [...grey(o.fresh), o.moving],
    around: () => [...grey(o.fresh), o.moving],
    occlusion: [0, 1, 0, 0.6],
    hood: [
      [0, 1, 0, 0.6],
      [0.05, 0.05, 0.05, 0.05],
    ],
    kept: {
      light: grey(o.light),
      occlusion: [0, 1, 0, 0.6],
      counts: [o.frames, o.fast, LONGEST],
      hold: o.hold ?? 0,
    },
    ...(o.pre !== undefined && { pre: { light: grey(o.pre), deviation: grey(0.02), support: 6 } }),
    ...(o.wide !== undefined && {
      wide: { light: grey(o.wide), deviation: grey(0.01), support: 12 },
    }),
  })

test('under a moving body the wheel’s place of the last image is not kept at a half: the box of this image’s road rejects it', () => {
  // The history holds the wheel's darkness, 0.3, cut to an image the image before; this image's draw is a dark probe, 0.25; the road
  // pre-blurred over its surface is 0.8 ± 0.02. At a half, the fast update's law showed 0.275, a ghost wheel, then one at a quarter.
  const pixel = road({ light: 0.3, frames: 1, fast: 0.9, fresh: 0.25, moving: 0.5, pre: 0.8 })
  assert.ok(pixel.preBlurred, 'near a mover the fresh light is pre-blurred')
  assert.ok(Math.abs(pixel.light[0]! - 0.8) < 0.06, `the road now, within the box: ${pixel.light}`)
})

test('where the box cuts the history to an image the value shown is the wide pre-blur, the box still the narrow one', () => {
  // As above, the wide pre-blur 0.86: the history held to the narrow box's edge, 0.7, cut to an image, then half of the wide value —
  // 0.78 —, where the narrow one's half, 0.75, showed the grain of a quarter tile at the edges of the dark band under the body.
  const pixel = road({
    light: 0.3,
    frames: 1,
    fast: 0.9,
    fresh: 0.25,
    moving: 0.5,
    pre: 0.8,
    wide: 0.86,
  })
  assert.ok(
    Math.abs(pixel.light[0]! - 0.78) < 0.01,
    `half the wide value over the narrow box's edge: ${pixel.light}`,
  )
  const [box, wide] = pixel.asked
  assert.deepEqual(
    [box!.radius, box!.taps, pixel.asked.length],
    [4, 8, 2],
    'the box’s: a quarter of the tile of 16, eight taps',
  )
  assert.ok(
    Math.abs(wide!.radius - 16 / Math.SQRT2) < 1e-6,
    `the tile over the root of its one image plus one: ${wide!.radius}`,
  )
  assert.equal(wide!.taps, 16)
  assert.deepEqual(
    [box!.stop, wide!.stop],
    [
      [0.6, 0.05],
      [0.6, 0.05],
    ],
    'both stopped at the 3 × 3 mean and its deviation',
  )
})

test('under a moving body a history the box holds keeps its images: no draw of a probe shown at a half', () => {
  // The road's light 0.8 kept over ten images; this image's draw 0.3; the pre-blur 0.81 ± 0.02. The fast update's law cut it to one
  // image and showed 0.55: the speckle round every car.
  const pixel = road({ light: 0.8, frames: LONGEST, fast: 0.9, fresh: 0.3, moving: 0.5, pre: 0.81 })
  assert.equal(pixel.frames, LONGEST, 'its ten images')
  assert.ok(
    Math.abs(pixel.light[0]! - (0.8 + 0.01 / 11)) < 0.01,
    `an eleventh of the pre-blurred light: ${pixel.light}`,
  )
})

test('behind the car, in the images held after it, the raw draw is never shown: the history goes to the pre-blurred road', () => {
  // The darkness the car left, 0.3, three images still held; this image's draws round the pixel all dark, 0.4; the road pre-blurred
  // 0.8. Held to the draws' range and cut whole, the history showed the raw 0.4: blotches a probe tile wide.
  const pixel = road({
    light: 0.3,
    frames: 2,
    fast: 0,
    hold: 3,
    fresh: 0.4,
    moving: 0.004,
    pre: 0.8,
  })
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
 *  box 0.45 ± 0.15 (straddling the contact's edge), with the pre-blurred occlusion `pre` ± 0.02 (six of weight) or none, and the value's
 *  `wide` where the history is cut (the box's unless named). */
const contact = (held: number, pre?: number, wide?: number) =>
  temporalPixel({
    fresh: [1, 1, 1, 0.5],
    occlusion: [0, 1, 0, 0.2],
    hood: [
      [0, 1, 0, 0.45],
      [0.15, 0.15, 0.15, 0.15],
    ],
    kept: { light: [1, 1, 1], occlusion: [0, 1, 0, held], counts: [1, 0.9, LONGEST] },
    ...(pre !== undefined && {
      pre: {
        light: grey(1),
        occlusion: [0, 1, 0, pre],
        occlusionDeviation: [0.02, 0.02, 0.02, 0.02],
        support: 6,
      },
    }),
    ...(wide !== undefined && {
      wide: { light: grey(1), occlusion: [0, 1, 0, wide], support: 12 },
    }),
  })

test('at a wheel’s contact the occlusion goes to its pre-blur’s box: smooth, following the wheel, not the 3 × 3 box’s nor the raw rays', () => {
  // The contact's darkness 0.35 kept where the wheel was; the pre-blurred road 0.6. In the 3 × 3 box (0.3 to 0.6) the history stayed at
  // 0.35 with its images, this image's 0.2 an eleventh: the dark speckle round the contact.
  const left = contact(0.35, 0.6)
  assert.ok(Math.abs(left.occlusion - 0.6) < 0.04, `the road's occlusion now: ${left.occlusion}`)
  assert.ok(
    left.occlusionFrames < 1,
    `its images cut by how far it lay outside: ${left.occlusionFrames}`,
  )
  const agreed = contact(0.6, 0.61)
  assert.equal(agreed.occlusionFrames, LONGEST, 'a history the box holds keeps its images')
  assert.ok(
    Math.abs(agreed.occlusion - (0.6 + 0.01 / 11)) < 3e-3,
    `an eleventh of the pre-blur: ${agreed.occlusion}`,
  )
  // Where no pre-blur holds, the 3 × 3 clamp's law: the floor.
  const floor = contact(0.35)
  assert.ok(
    Math.abs(floor.occlusion - (0.35 + (0.2 - 0.35) / 11)) < 3e-3,
    `the 3 × 3 box's law: ${floor.occlusion}`,
  )
})

test('where the box cuts the occlusion’s history to an image its value shown is the wide pre-blur; the light’s, uncut, keeps the box’s', () => {
  // The history held to the box's edge, 0.5375, cut to an image, then half of the wide occlusion 0.66: 0.59875, where the box's half,
  // 0.56875, showed the grain of a quarter tile.
  const pixel = contact(0.35, 0.6, 0.66)
  assert.ok(
    Math.abs(pixel.occlusion - 0.59875) < 3e-3,
    `half the wide occlusion over the box's edge: ${pixel.occlusion}`,
  )
  assert.equal(
    pixel.frames,
    2,
    'the light kept its images: the wide value is shown for the occlusion alone',
  )
  const kept = contact(0.6, 0.61, 0.66)
  assert.equal(kept.asked.length, 1, 'a history the box holds asks no wide pre-blur')
})

/** The pre-blur alone, at the pixel (32, 32) of a 64 × 64 image of probe tile 16, eight taps over four pixels turned by a quarter: the
 *  pixel reads 0.5 of light and of occlusion, every neighbour `light` where it is read and 0.8 of occlusion, its surface on the pixel's
 *  plane or `lift` above it — and `far` past `reach` pixels from the pixel —; with an `edge`, each neighbour left of the pixel (x under
 *  32) a darkness (no light, the occlusion `edge.left`) and the stop `edge.stop`, else none. */
const preBlur = (
  lift: number,
  light: number,
  read = 1,
  reach = Infinity,
  far = lift,
  edge?: { stop: number[]; left: number },
) => {
  const dark = (q: number[]) => edge !== undefined && q[0]! < 32
  const { spPreBlur } = shaderRun<{
    spPreBlur: (
      at: number[],
      s: object,
      own: object,
      ownOcclusion: number[],
      occluded: boolean,
      stop: number[],
      radius: number,
      taps: number,
      turn: number,
    ) => {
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
    spFreshOf: (q: number[]) => {
      const seen = dark(q) ? 0 : light
      return { light: [seen, seen, seen, read], rough: [0, 0, 0], back: [0, 0, 0], noise: 0 }
    },
    spOcclusionTexel: (q: number[]) => [0, 1, 0, dark(q) ? edge!.left : 0.8],
  })
  const own = { light: [0.5, 0.5, 0.5, 1], rough: [0, 0, 0], back: [0, 0, 0], noise: 0 }
  const s = { lit: true, P: [0, 0, 0], N: [0, 1, 0], z: 0.5, foliage: false }
  return spPreBlur([32, 32], s, own, [0, 1, 0, 0.5], true, edge?.stop ?? [0, 0], 4, 8, 0.25)
}

test('the pre-blur: the pixel and its eight neighbours on its surface, their mean and its deviation over their count', () => {
  const plane = preBlur(0, 1)
  assert.equal(plane.support, 9, 'eight neighbours of weight one and the pixel')
  const mean = (0.5 + 8) / 9
  assert.ok(Math.abs(plane.light[0]! - mean) < 1e-9, `${plane.light}`)
  const deviation = Math.sqrt(((0.25 + 8) / 9 - mean * mean) / 9)
  assert.ok(
    Math.abs(plane.deviation[0]! - deviation) < 1e-9,
    `${plane.deviation}, not ${deviation}`,
  )
  const off = preBlur(5, 1)
  assert.deepEqual(
    [off.support, off.light[0], off.deviation[0]],
    [1, 0.5, 0],
    'half a depth off the plane: none, the pixel alone',
  )
  assert.equal(preBlur(0, 1, 0).support, 1, 'a neighbour that read no probe gives nothing')
})

test('the box’s pre-blur reaches a quarter of a probe tile, never further: past it the live wheel’s darkness widened the box of its earlier place', () => {
  // Every pixel past 4.5 pixels of the pixel stands off its plane: over the four pixels it is given all eight neighbours weigh (over
  // half a tile of 16 five of them lay past it), and the pass gives the box's pre-blur four.
  assert.equal(preBlur(0, 1, 1, 4.5, 5).support, 9)
  const pixel = road({ light: 0.8, frames: LONGEST, fast: 0.9, fresh: 0.3, moving: 0.5, pre: 0.81 })
  assert.deepEqual(
    pixel.asked.map(({ radius, taps }) => [radius, taps]),
    [[4, 8]],
    'the pass asks a quarter of its tile of 16, eight taps, and no wide one where the history keeps its images',
  )
})

test('the pre-blur of the occlusion: the pixel’s and its neighbours’ by the same weights, the deviation of their mean', () => {
  const plane = preBlur(0, 1)
  const mean = (0.5 + 8 * 0.8) / 9
  assert.ok(Math.abs(plane.occlusion[3]! - mean) < 1e-9, `${plane.occlusion}`)
  const deviation = Math.sqrt(((0.25 + 8 * 0.64) / 9 - mean * mean) / 9)
  assert.ok(
    Math.abs(plane.occlusionDeviation[3]! - deviation) < 1e-9,
    `${plane.occlusionDeviation}, not ${deviation}`,
  )
  assert.equal(preBlur(5, 1).occlusion[3], 0.5, 'off the plane: the pixel’s own')
})

test('the pre-blur weighs its neighbours on the pixel’s side of an occluder’s edge alone, either way: their occlusion within the stop', () => {
  // Left of the pixel a wheel's live darkness (occlusion 0.2, no light), right of it the road (0.8, light one). A road pixel the darkness
  // just left, stopped at its 3 × 3 mean 0.8, took the darkness eight pixels away into its box's centre: the smear behind the wheel.
  const road = preBlur(0, 1, 1, Infinity, 0, { stop: [0.8, 0.05], left: 0.2 })
  const wheel = preBlur(0, 1, 1, Infinity, 0, { stop: [0.2, 0.05], left: 0.2 })
  assert.equal(
    preBlur(0, 1, 1, Infinity, 0, { stop: [0, 0], left: 0.2 }).support,
    9,
    'no deviation, no stop: every neighbour weighs',
  )
  assert.ok(
    road.support > 1 && wheel.support > 1,
    `taps on either side: ${road.support}, ${wheel.support}`,
  )
  assert.equal(
    road.support + wheel.support,
    10,
    'each neighbour weighs on its own side alone, the brighter and the darker',
  )
  const share = (road.support - 1) / road.support
  assert.ok(
    Math.abs(road.light[0]! - (0.5 + 0.5 * share)) < 1e-9,
    `the road's light alone: ${road.light}`,
  )
  assert.ok(
    Math.abs(road.occlusion[3]! - (0.5 + 0.3 * share)) < 1e-9,
    `the road's occlusion alone: ${road.occlusion}`,
  )
})
