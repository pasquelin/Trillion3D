// Near what moves (`preBlurWgsl.ts`, `spPreBlur`): the fresh light and occlusion pre-blurred over the pixel's surface on its side of an
// occluder's edge (a quarter of a probe tile), the history accumulating them and held to their box, in place of the fast update's cut to
// an image, of the hold and of the occlusion's 3 × 3 clamp, and a wide pre-blur shown where that cuts the history — no earlier wheel kept
// at a half under the body, no raw short history in blotches behind it, no speckle at the wheel's contact nor grain at the edges of the
// dark band under the body. Far from any mover nothing changes. (The pre-blur alone: `screenProbePreBlur.test.ts`.)
import test from 'node:test'
import assert from 'node:assert/strict'
import { preBlur } from './preBlur.fixture.ts'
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
  // As above, the wide pre-blur 0.86: the history held to the narrow box's edge, 0.7, cut to an image, then the wide value at the four
  // samples it stands for (its twelve, held to half the young history's settled count) — 0.828 —, counted: four images. At the weight of
  // one image, half of it, 0.78, and two images counted: the cut pixel restarted from one image's probes, young for eight.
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
    Math.abs(pixel.light[0]! - 0.828) < 0.01,
    `four fifths of the wide value over the narrow box's edge: ${pixel.light}`,
  )
  assert.ok(Math.abs(pixel.frames - 4) < 0.34, `its four samples counted: ${pixel.frames}`)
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
  // 0.35 with its images, crept up by an eleventh of the way an image: the dark speckle round the contact.
  const left = contact(0.35, 0.6)
  assert.ok(Math.abs(left.occlusion - 0.6) < 0.04, `the road's occlusion now: ${left.occlusion}`)
  // Its images cut by how far it lay outside, under two, it restarts from the wide pre-blur (here the box's own) at the four samples that
  // holds, and counts them.
  assert.ok(
    Math.abs(left.occlusionFrames - 4) < 0.34,
    `cut, then restarted at the wide pre-blur's four samples: ${left.occlusionFrames}`,
  )
  const agreed = contact(0.6, 0.61)
  assert.equal(agreed.occlusionFrames, LONGEST, 'a history the box holds keeps its images')
  assert.ok(
    Math.abs(agreed.occlusion - (0.6 + 0.01 / 11)) < 3e-3,
    `an eleventh of the pre-blur: ${agreed.occlusion}`,
  )
  // Where no pre-blur holds, the 3 × 3 clamp's law: the floor, its fresh sample the box's mean, not this image's few rays.
  const floor = contact(0.35)
  assert.ok(
    Math.abs(floor.occlusion - (0.35 + (0.45 - 0.35) / 11)) < 3e-3,
    `the 3 × 3 box's law: ${floor.occlusion}`,
  )
  assert.deepEqual(
    agreed.asked.map(({ own }) => own),
    [[0, 1, 0, 0.45]],
    'the pre-blur takes the box’s mean as the pixel’s own occlusion, not its one texel',
  )
})

test('where the box cuts the occlusion’s history to an image its value shown is the wide pre-blur; the light’s, uncut, keeps the box’s', () => {
  // The history held to the box's edge, 0.5375, cut to an image, then the wide occlusion 0.66 at the four samples it stands for: 0.6355,
  // four images counted — where the box's half, 0.56875, showed the grain of a quarter tile, and the wide one's half, 0.59875, restarted
  // the occlusion from one image's rays, young for eight.
  const pixel = contact(0.35, 0.6, 0.66)
  assert.ok(
    Math.abs(pixel.occlusion - 0.6355) < 3e-3,
    `four fifths of the wide occlusion over the box's edge: ${pixel.occlusion}`,
  )
  assert.ok(
    Math.abs(pixel.occlusionFrames - 4) < 0.34,
    `its four samples counted: ${pixel.occlusionFrames}`,
  )
  assert.equal(
    pixel.frames,
    2,
    'the light kept its images: the wide value is shown for the occlusion alone',
  )
  const kept = contact(0.6, 0.61, 0.66)
  assert.equal(kept.asked.length, 1, 'a history the box holds asks no wide pre-blur')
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
