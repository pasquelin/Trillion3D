/**
 * The crowd of lamps of the fog's hard chart (`fog-shafts.ts`): point and spot lights of scattered
 * hues hanging in the fog at the front of the hall's east side, each in a small glowing bulb, one in
 * three swaying. The load lays twelve of them a step: what the fog's volume lights each cell by
 * grows with them, each a halo of its own that must stay clean however many overlap. None casts a
 * shadow: what they cost is the fog's, not the shadow maps'.
 */
import { lerp } from '../../../packages/math/src/scalar/reals.ts'
import type { ChartEngine, ChartWorld, Vec3 } from './chart.ts'
import { shownNodes } from './room.ts'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'

/** A number in [0, 1) of `k` and `salt`, the same at every call: the scatter of a chart that may
 *  use no random. */
export function fogShaftsHash(k: number, salt: number) {
  let h = Math.imul(k + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x85ebca77)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 13), 0x297a2d39)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** The sRGB colour of hue `hue` in [0, 1), full value, `saturation` in [0, 1]. */
export function fogShaftsHue(hue: number, saturation = 0.75) {
  const channel = (offset: number) => {
    const k = (offset + hue * 6) % 6
    const lit = 1 - saturation * Math.max(0, Math.min(k, 4 - k, 1))
    return Math.round(lit * 255)
      .toString(16)
      .padStart(2, '0')
  }
  return `#${channel(5)}${channel(3)}${channel(1)}`
}

/** The lamps a step of the load lays. */
export const FOG_SHAFTS_LAMPS_A_STEP = 12
/** The hues the lamps share their bulbs' paint by. */
const HUES = 12
/** Where the crowd hangs: from `from` to `to`. */
const FROM: Vec3 = [10, 1.6, -15]
const TO: Vec3 = [21, 7, -3]

/** Where lamp `k` hangs at rest. */
const restOf = (k: number): Vec3 => [
  lerp(FROM[0], TO[0], fogShaftsHash(k, 20)),
  lerp(FROM[1], TO[1], fogShaftsHash(k, 21)),
  lerp(FROM[2], TO[2], fogShaftsHash(k, 22)),
]

/** The crowd, made as the load first asks each lamp: a bulb holding its light, a point light for
 *  two in three and a spot shining down for the rest, of one of `HUES` hues. `lay` shows the first
 *  `count`; `animate` sways one in three on the world's clock. */
export function fogShaftsLamps(
  world: ChartWorld,
  { geometry, light, material, object }: ChartEngine,
) {
  const bulb = geometry.sphere(0.07, 12, 8)
  const paints = Array.from({ length: HUES }, (_, k) =>
    material.meshStandard({
      color: '#000000',
      emissive: fogShaftsHue(k / HUES),
      emissiveIntensity: 8,
    }),
  )
  // Each lamp's sway, five numbers made with it: its rest (x, y, z), its pace and its phase.
  const sways: number[] = []
  const crowd = shownNodes(world.scene, (k) => {
    const hue = Math.floor(fogShaftsHash(k, 23) * HUES)
    const node = object.mesh(bulb, paints[hue]!)
    const at = restOf(k)
    appendAll(sways, at)
    sways.push(0.6 + 0.9 * fogShaftsHash(k, 24), 6.283 * fogShaftsHash(k, 25))
    node.position.set(...at)
    node.castShadow = false
    const color = fogShaftsHue(hue / HUES)
    const lamp =
      k % 3 === 2
        ? light.spot({
            color,
            intensity: 160,
            intensityUnits: 'candelas',
            distance: 9,
            outerConeAngle: 0.55,
            innerConeAngle: 0.35,
            castShadow: false,
            target: [at[0], 0, at[2]],
          })
        : light.point({
            color,
            intensity: 25,
            intensityUnits: 'candelas',
            distance: 5,
            castShadow: false,
          })
    node.add(lamp)
    return node
  })
  return {
    lay: (load: number) => crowd.show(load * FOG_SHAFTS_LAMPS_A_STEP),
    /** Sways lamp `k` of one in three about its rest, at its own pace, a pure function of `time`. */
    animate(time: number) {
      for (let k = 0; k < crowd.count; k += 3) {
        const at = 5 * k
        const pace = sways[at + 3]!,
          phase = sways[at + 4]!
        crowd.nodes[k]!.position.set(
          sways[at]! + 0.5 * Math.sin(pace * time + phase),
          sways[at + 1]! + 0.4 * Math.sin(1.7 * pace * time + phase),
          sways[at + 2]! + 0.5 * Math.cos(pace * time + phase),
        )
      }
    },
  }
}
