/**
 * The east bays of the many lights' hall (`many-lights.ts`), front to back. RANGES: twelve lamps of
 * a 9 m reach piled over one patch of floor, every cell of the light grid listing them all, beside
 * seventy-two lamps of a 45 cm reach a hand over the floor, each a pool its cell must not lose.
 * TINY AND HUGE: bulbs of a centimetre, each a point light in a glowing bead, their shadows razor
 * sharp, beside one 6 m by 3 m panel on the east wall, whose shadows are wide and soft. FOUR PLATES:
 * four tilted plates of a roughness from near mirror to matte under four balls from a pin to 60 cm,
 * each plate showing each ball's highlight, its shape kept, never clipped nor sparkling. RECTANGLES:
 * panels of five sizes and tilts over plates and spheres of a roughness ramp: a rectangle on the
 * smooth ones, stretched where the panel grazes.
 */
import type { Vec3 } from './chart.ts'
import type { ManyLightsKit } from './manyLightsKit.ts'
import { MANY_LIGHTS_HALF } from './manyLightsCrowd.ts'
import { hypot2 } from '../../../packages/math/src/float/hypot.ts'

/** The camera the four plates are tilted for, and the balls' row: every plate mirrors the row's
 *  middle into it. */
export const MANY_LIGHTS_PLATES_EYE: Vec3 = [10, 1.9, 14]
const BALLS = { y: 3.6, z: 0 }

/** A point light of `colour` and `candelas`, reaching `reach`, at `at`, of `radius`, hung. */
function lamp(
  kit: ManyLightsKit,
  at: Vec3,
  colour: string,
  candelas: number,
  reach: number,
  radius: number,
  casts: boolean,
) {
  return kit.hang(
    kit.engine.light.point({
      color: colour,
      intensity: candelas,
      intensityUnits: 'candelas',
      distance: reach,
      radius,
      position: at,
    }),
    casts,
  )
}

/** Ranges piled up: the wide patch behind, the short one before it, on a pale floor. */
function ranges(kit: ManyLightsKit) {
  const { geometry } = kit.engine
  kit.put(geometry.box(7.5, 0.02, 8), kit.paint('#bdbdbd', 0.6), [5.75, 0.01, 15])
  for (let k = 0; k < 12; k++)
    lamp(kit, [2.6 + 2.1 * (k % 4), 3, 15.6 + 1.4 * Math.floor(k / 4)], '#ffe2b8', 3, 9, 0, false)
  for (let k = 0; k < 72; k++) {
    const hue = ['#ff5a3c', '#3cff8c', '#4a8cff'][k % 3]!
    lamp(
      kit,
      [2.4 + 0.6 * (k % 12), 0.25, 11.4 + 0.6 * Math.floor(k / 12)],
      hue,
      0.25,
      0.45,
      0,
      false,
    )
  }
}

/** Tiny and huge: five bulbs of a centimetre among small things, the huge panel on the east wall. */
function tinyAndHuge(kit: ManyLightsKit) {
  const { geometry, light } = kit.engine
  const things = [
    geometry.box(0.3, 0.6, 0.3),
    geometry.sphere(0.25, 24, 12),
    geometry.cylinder(0.05, 0.05, 1.4, 12),
  ]
  for (let k = 0; k < 6; k++) {
    const shape = things[k % 3]!
    const tall = [0.3, 0.25, 0.7][k % 3]!
    kit.put(shape, kit.paint(k % 2 ? '#d8d4cc' : '#1c1c1f', k % 2 ? 0.8 : 0.1), [
      12 + 1.1 * k,
      tall,
      12.5 + 0.9 * (k % 2),
    ])
  }
  for (let k = 0; k < 5; k++) {
    const bulb = lamp(
      kit,
      [11.5 + 1.4 * k, 0.4 + 0.25 * k, 11.4],
      '#fff1d6',
      1.5,
      4,
      0.005,
      k % 2 === 0,
    )
    kit.bead(bulb, 0.005, '#fff1d6')
  }
  const panel = kit.hang(
    light.rectArea({
      color: '#f4f6ff',
      intensity: 6,
      intensityUnits: 'nits',
      width: 6,
      height: 3,
      position: [MANY_LIGHTS_HALF - 0.05, 2.2, 14.5],
    }),
    true,
  )
  panel.lookAt(0, 2.2, 14.5)
  kit.face(panel, '#f4f6ff', 1.5)
}

/** The four plates, each turned so that it mirrors the balls' row toward the eye: its normal the
 *  half way between them, at the plate's middle. */
function fourPlates(kit: ManyLightsKit) {
  const { geometry } = kit.engine
  const [ex, ey, ez] = MANY_LIGHTS_PLATES_EYE
  const plate = geometry.box(14, 0.04, 1.1)
  const unit = (v: number[]) => v.map((c) => c / hypot2(v[0]!, v[1]!))
  for (const [k, roughness] of [0.02, 0.08, 0.2, 0.45].entries()) {
    const y = 0.5 + 0.35 * k,
      z = 7.6 - 1.4 * k
    const toEye = [ey - y, ez - z],
      toBalls = [BALLS.y - y, BALLS.z - z]
    const [a, b] = unit(toEye),
      [c, d] = unit(toBalls)
    const node = kit.put(plate, kit.paint('#a7a9ae', roughness, 1), [ex, y, z])
    node.rotation.x = Math.atan2(b! + d!, a! + c!)
  }
  for (const [k, radius] of [0.01, 0.06, 0.2, 0.6].entries()) {
    const colour = ['#ff6a4a', '#ffd84a', '#4aff9a', '#4aa8ff'][k]!
    const ball = lamp(kit, [4 + 4 * k, BALLS.y, BALLS.z], colour, 40, 18, radius, true)
    kit.bead(ball, radius, colour)
  }
}

/** The rectangles: five panels over a ramp of roughness, a plate and a sphere under each, the
 *  panels from a 30 cm square to a 3 m strip, tilted from facing down to grazing. */
function rectangles(kit: ManyLightsKit) {
  const { geometry, light } = kit.engine
  const plate = geometry.box(2.6, 0.04, 2.6),
    ball = geometry.sphere(0.5, 48, 24)
  const sizes = [
    [0.3, 0.3],
    [1, 0.5],
    [2, 0.25],
    [1.5, 1.5],
    [3, 0.8],
  ] as const
  for (const [k, roughness] of [0.02, 0.1, 0.25, 0.45, 0.8].entries()) {
    const x = 3 + 3.5 * k
    kit.put(plate, kit.paint('#8a8c90', roughness, 1), [x, 0.02, -5.5])
    kit.put(ball, kit.paint('#e8e4dc', roughness), [x, 0.5, -8.3])
    const [width, height] = sizes[k]!
    // The tilt from straight down to a light skimming the plate: the panel stands off to the side.
    const tilt = (k / 4) * 1.45
    const panel = kit.hang(
      light.rectArea({
        color: '#fff6e8',
        intensity: Math.min(150, 6 / (width * height)),
        intensityUnits: 'nits',
        width,
        height,
      }),
      k % 2 === 0,
    )
    panel.position.set(x, 0.6 + 2.2 * Math.cos(tilt), -5.5 + 2.6 * Math.sin(tilt))
    panel.lookAt(x, 0, -5.5)
    kit.face(panel, '#fff6e8', 2)
  }
}

/** Builds the east bays. */
export function manyLightsBays(kit: ManyLightsKit) {
  ranges(kit)
  tinyAndHuge(kit)
  fourPlates(kit)
  rectangles(kit)
}
