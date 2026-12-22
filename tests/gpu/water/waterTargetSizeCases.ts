// What the proof of the water's targets draws and predicts from: shared by its page, which builds the worlds, and the
// test, which holds the image with the water to the one without it.
type Rgb = readonly [number, number, number]

/** The proof's canvas, the scale it is drawn at, and what that makes of it (`renderExtent`, `renderAllocation`): an image
 *  whose sides are no multiple of eight, in the corner of targets seven columns wider and five rows taller. */
export const DRAWN = { scale: 0.578, image: [185, 139], targets: [192, 144] } as const

/** The unlit floor (linear), and two bars laid on it, one toward the image's right edge, one toward its bottom: their
 *  near edges, in metres from the centre, and how far they reach. A read that takes the targets for the image
 *  moves the first by ten display pixels and the second by seven. */
export const FLOOR: Rgb = [0.6, 0.5, 0.4]
export const BAR: Rgb = [0.1, 0.1, 0.1]
export const BARS = { right: 3.6, bottom: 2.4, thick: 0.6 }

/** The height of the camera, of the water over the floor, and what a centimetre of the water absorbs. */
export const EYE = 8
export const WATER = { height: 2, absorption: [0.002, 0.001, 0.0005] as Rgb }

/** What is left of the floor's light through the water: its depth along the view, then the fall from the floor to its
 *  surface (`waterVolume`). */
export const THROUGH = WATER.absorption.map((a) => Math.exp(-2 * a * WATER.height * 100))

/** Each case's settings, the reflection off in all: the defaults; the scene copied at half the image's size; no depth
 *  pass; and a culling that keeps the whole refraction, which draws its mask and copies the listed tiles alone. */
export const CASES: Readonly<Record<string, Record<string, unknown>>> = {
  defaults: {},
  halved: { thinWaterRefractionDownsample: 2 },
  'no depth pass': { thinWaterDepthPrepass: false },
  masked: { thinWaterRefractionCulling: true, thinWaterRefractionDistanceCulling: 1000 },
}

/** Display levels a flat colour may round to, and display pixels an edge may move: the copy's bilinear read blurs
 *  one by half a texel of it. */
export const TOLERANCE = { levels: 3, pixels: 2.5 }
