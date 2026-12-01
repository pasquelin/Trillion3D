/**
 * The white back wall of the many lights' hall, east half (`many-lights.ts`). SHAPED LIGHTS: a spot
 * through a window blind — a light pattern made of a graph, its slats and its middle bar cut from
 * the projection's coordinate, no picture needed —, and a spot wearing a profile, a batwing of
 * four lobes written by code as a measured file's texture would be: each must print its shape on
 * the wall, sharp slats, four lobes round a dimmer middle. COLOURS THAT MIX: a red, a green and a
 * blue spot overlapping, white where the three meet, yellow, cyan and magenta where two do, a post
 * before them casting three coloured shadows.
 */
import { toHalf } from '../../../packages/math/src/float/half.ts'
import {
  holdReadProfile,
  type LightProfile,
} from '../../../packages/sdk-core/src/world/light/lightProfile.ts'
import type { Vec3 } from './chart.ts'
import type { ManyLightsKit } from './manyLightsKit.ts'
import { MANY_LIGHTS_HALF } from './manyLightsCrowd.ts'
import { HALF_PI, TAU } from '../../../packages/math/src/constants.ts'

/** The wall's face, its depth. */
const WALL_Z = -MANY_LIGHTS_HALF
/** A profile's texture side: a row a horizontal angle, a column a vertical one. */
const PROFILE_SIDE = 256

/** The batwing: a ring 28° off the axis, brighter on four lobes round it, a dimmer middle, nothing
 *  past 70°; the share of the greatest candela, `vertical` and `horizontal` in degrees. */
function batwing(vertical: number, horizontal: number) {
  if (vertical > 70) return 0
  const lobes = 0.55 + 0.45 * Math.cos((4 * horizontal * TAU) / 360)
  return Math.exp(-(((vertical - 28) / 9) ** 2)) * lobes + 0.3 * Math.exp(-((vertical / 8) ** 2))
}

/** The batwing as a profile the engine reads, held while a lamp wears it: a page reads a file
 *  into the same texture (`loader.lightProfile`), which a chart has none of. */
function manyLightsProfile(): LightProfile {
  const texels = new Uint16Array(PROFILE_SIDE * PROFILE_SIDE)
  for (let row = 0; row < PROFILE_SIDE; row++)
    for (let column = 0; column < PROFILE_SIDE; column++)
      texels[row * PROFILE_SIDE + column] = toHalf(
        batwing((column / PROFILE_SIDE) * 180, (row / PROFILE_SIDE) * 360),
      )
  const profile = Object.freeze({
    isLightProfile: true as const,
    id: 'many-lights-batwing',
    brightness: 400,
    texels,
  })
  holdReadProfile(profile)
  return profile
}

/** The window blind's light pattern: slats a tenth of the tile apart, a third of each dark, and a
 *  bar down the middle. */
function blind({ material }: ManyLightsKit['engine']) {
  const g = material.graph('lightPattern')
  const uv = g.texCoord()
  const slats = g.saturate(
    g.multiply(g.subtract(g.frac(g.multiply(g.componentMask(uv, 'g'), 10)), 0.33), 40),
  )
  const bar = g.saturate(
    g.multiply(g.subtract(g.abs(g.subtract(g.componentMask(uv, 'r'), 0.5)), 0.015), 200),
  )
  g.output(
    'emissive',
    g.lerp(g.constant(0.01, 0.01, 0.01), g.constant(1, 0.95, 0.85), g.multiply(slats, bar)),
  )
  return material.lightPattern({ graph: g })
}

/** A spot at `at` aimed at the wall at `on`, of `colour`, half `cone` radians, hung as a caster. */
function spotAt(
  kit: ManyLightsKit,
  at: Vec3,
  on: Vec3,
  colour: string,
  candelas: number,
  cone: number,
) {
  return kit.hang(
    kit.engine.light.spot({
      color: colour,
      intensity: candelas,
      intensityUnits: 'candelas',
      distance: 14,
      outerConeAngle: cone,
      innerConeAngle: cone * 0.92,
      position: at,
      target: on,
    }),
    true,
  )
}

/** Builds the wall's shaped lights and its mixing colours. */
export function manyLightsWall(kit: ManyLightsKit) {
  const { geometry } = kit.engine
  const blinded = spotAt(kit, [4, 3.2, -14], [4, 2.6, WALL_Z], '#fff3e0', 260, 0.32)
  blinded.lightPattern = blind(kit.engine)
  const profiled = spotAt(kit, [9.5, 3.6, -16.5], [9.5, 2.4, WALL_Z], '#ffffff', 200, 0.95)
  profiled.iesProfile = manyLightsProfile()
  for (const [k, colour] of ['#ff0000', '#00ff00', '#0000ff'].entries()) {
    const turn = (k / 3) * TAU + HALF_PI
    const on: Vec3 = [15.5 + 0.55 * Math.cos(turn), 2.6 + 0.55 * Math.sin(turn), WALL_Z]
    spotAt(
      kit,
      [15.5 + 1.6 * Math.cos(turn), 3 + 0.6 * Math.sin(turn), -13.5],
      on,
      colour,
      220,
      0.2,
    )
  }
  kit.put(geometry.cylinder(0.05, 0.05, 2.4, 12), kit.paint('#d8d4cc', 0.8), [15.5, 1.2, -18.6])
}
