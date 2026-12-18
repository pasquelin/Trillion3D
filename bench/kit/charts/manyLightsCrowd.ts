/**
 * The hall's shell and its crowd of lamps (`many-lights.ts`). The shell: a closed hall 40 m by 40 m
 * and 8 m high, its back wall white for the shaped lights, no sun and no sky. The crowd: a grid of
 * point lights of scattered hues, each in a glowing bead, hanging over a cluttered floor of boxes,
 * spheres and rods of matte and glossy matter, in the hall's west half from the middle forward. The
 * load doubles the lamps at each step and raises the share that casts a shadow; each lamp's
 * strength follows the floor it has, so the floor's light stays the same while the work grows.
 */
import { shownNodes } from './room.ts'
import { MANY_LIGHTS_ROOM } from './manyLightsWest.ts'
import type { Vec3 } from './chart.ts'
import { manyLightsScatter, type ManyLightsKit, type ManyLightsPaint } from './manyLightsKit.ts'
import { HALF_PI, RAD2DEG } from '../../../packages/math/src/constants.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'

/** The hall's half width and depth, its height, metres. */
export const MANY_LIGHTS_HALF = 20
const MANY_LIGHTS_HEIGHT = 8
/** The crowd's floor: from `x0` to `x1`, from `z0` to `z1`. */
const CROWD = { x0: -19, x1: -1, z0: 0.5, z1: 19 }
/** The lamps at the least load; each step doubles them. */
const FEWEST = 8
/** The hues the crowd's lamps take, one bead matter each. */
const HUES = 16
/** Candelas a lamp gives for each square metre of floor it has. */
const CANDELAS_PER_SQUARE_METRE = 2.5
/** The least reach of a crowd lamp, metres: from the highest it hangs, it still reaches the floor. */
const LEAST_REACH = 3.5
/** How high a lamp of the crowd hangs: from `LOWEST`, up to `HIGHEST`, metres. */
const LOWEST = 0.8,
  HIGHEST = 3

/** The eye of the view straight down on the crowd: over its middle, 20 cm under the ceiling. */
export const MANY_LIGHTS_DOWN_EYE: Vec3 = [
  (CROWD.x0 + CROWD.x1) / 2,
  MANY_LIGHTS_HEIGHT - 0.2,
  (CROWD.z0 + CROWD.z1) / 2,
]
/** That view's vertical field, degrees, whole: wide enough that the crowd's floor, at the height
 *  of its highest lamps — the nearest the eye, so the widest they spread on the screen —, fits in
 *  its height, and in its width on any screen at least as wide as it is high: every lamp at once.
 *  The ceiling keeps the eye from rising instead. */
export const MANY_LIGHTS_DOWN_FOV = Math.ceil(
  2 *
    Math.atan(
      Math.max(CROWD.x1 - CROWD.x0, CROWD.z1 - CROWD.z0) / 2 / (MANY_LIGHTS_DOWN_EYE[1] - HIGHEST),
    ) *
    RAD2DEG,
)

/** The crowd's lamps at `load`: eight at 1, doubled at each step. */
export const manyLightsCrowdCount = (load: number) => FEWEST * 2 ** (Math.round(load) - 1)

/** How many of the crowd's `count` lamps cast a shadow at `load`: a thirty-second of them at the
 *  least load, a quarter at the tenth step, one at least. */
export const manyLightsCrowdCasters = (load: number) =>
  Math.max(1, Math.round(manyLightsCrowdCount(load) * 2 ** (-5 + (Math.round(load) - 1) / 3)))

/** Builds the closed hall: floor, ceiling, four walls, the back one white. The glowing room's
 *  share of the floor and of the west wall is the room's own, laid with it on a channel no lamp
 *  lights (`manyLightsGlowRoom`): the hall lays the rest round it, its seams under the room's walls
 *  or on its wall's line. */
export function manyLightsHall({ engine, put, paint, slab }: ManyLightsKit) {
  const { geometry } = engine
  const side = 2 * MANY_LIGHTS_HALF,
    half = MANY_LIGHTS_HALF,
    high = MANY_LIGHTS_HEIGHT
  const { x1, z0, z1, high: roomHigh } = MANY_LIGHTS_ROOM
  const grey = paint('#7c7c7c', 0.85)
  const floor = paint('#6e6e6e', 0.7)
  slab([-half, half, -0.2, 0, z1, half], floor)
  slab([-half, half, -0.2, 0, -half, z0], floor)
  slab([x1, half, -0.2, 0, z0, z1], floor)
  put(geometry.box(side, 0.2, side), grey, [0, high + 0.1, 0])
  put(geometry.box(side, high, 0.2), paint('#e6e6e6', 0.9), [0, high / 2, -MANY_LIGHTS_HALF - 0.1])
  put(geometry.box(side, high, 0.2), grey, [0, high / 2, MANY_LIGHTS_HALF + 0.1])
  put(geometry.box(0.2, high, side), grey, [MANY_LIGHTS_HALF + 0.1, high / 2, 0])
  const west = [-half - 0.2, -half] as const
  slab([...west, 0, high, z1, half], grey)
  slab([...west, 0, high, -half, z0], grey)
  slab([...west, roomHigh, high, z0, z1], grey)
}

/** The clutter's matters: matte and glossy, dielectric and metal. */
const CLUTTER = [
  ['#d8d4cc', 0.9, 0],
  ['#b2533a', 0.75, 0],
  ['#151618', 0.08, 0],
  ['#c9ccd2', 0.15, 1],
  ['#2f6fb5', 0.25, 0],
  ['#c8a24a', 0.35, 1],
] as const

/** The crowd's floor cluttered: a box, a sphere or a rod, upright or lying, in each cell of a 9 by
 *  9 grid, its matter, size and turn scattered. */
function clutter({ engine, put, paint }: ManyLightsKit) {
  const { geometry } = engine
  const shapes = [geometry.box(1, 1, 1), geometry.sphere(1, 24, 12), geometry.cylinder(1, 1, 1, 16)]
  const cells = 9,
    width = (CROWD.x1 - CROWD.x0) / cells,
    depth = (CROWD.z1 - CROWD.z0) / cells
  for (let k = 0; k < cells * cells; k++) {
    const kind = Math.floor(manyLightsScatter(k, 1) * 3)
    const [colour, roughness, metalness] =
      CLUTTER[Math.floor(manyLightsScatter(k, 2) * CLUTTER.length)]!
    const size = 0.25 + 0.6 * manyLightsScatter(k, 3)
    const tall = kind === 2 ? 1.5 + 1.5 * manyLightsScatter(k, 4) : size
    const x = CROWD.x0 + width * ((k % cells) + 0.2 + 0.6 * manyLightsScatter(k, 5))
    const z = CROWD.z0 + depth * (Math.floor(k / cells) + 0.2 + 0.6 * manyLightsScatter(k, 6))
    const lying = kind === 2 && manyLightsScatter(k, 7) < 0.4
    const node = put(shapes[kind]!, paint(colour, roughness, metalness), [
      x,
      lying ? size / 4 : tall / 2,
      z,
    ])
    if (kind === 2) node.scale.set(size / 4, tall, size / 4)
    else node.scale.setScalar(kind === 1 ? size / 2 : size)
    node.rotation.y = manyLightsScatter(k, 8) * Math.PI
    if (lying) node.rotation.z = HALF_PI
  }
}

/** A lamp's place among `count`: its cell of the crowd's grid, a column count the power of two at
 *  or over the root, jittered by a quarter cell, hanging from 0.8 m to 3 m; its floor, square
 *  metres. */
export function manyLightsCrowdPlace(
  k: number,
  count: number,
): { at: Vec3; floor: number; spacing: number } {
  const columns = 2 ** ceilDiv(Math.log2(count), 2),
    rows = count / columns
  const width = (CROWD.x1 - CROWD.x0) / columns,
    depth = (CROWD.z1 - CROWD.z0) / rows
  const x = CROWD.x0 + width * ((k % columns) + 0.25 + 0.5 * manyLightsScatter(k, 11))
  const z = CROWD.z0 + depth * (Math.floor(k / columns) + 0.25 + 0.5 * manyLightsScatter(k, 12))
  return {
    at: [x, LOWEST + (HIGHEST - LOWEST) * manyLightsScatter(k, 13), z],
    floor: width * depth,
    spacing: Math.max(width, depth),
  }
}

/** Builds the crowd and hands back how it lays a load, and the shadows' switch of its share. */
export function manyLightsCrowd(kit: ManyLightsKit) {
  const { engine, world } = kit
  clutter(kit)
  const beads: ManyLightsPaint[] = []
  const hues: string[] = []
  for (let h = 0; h < HUES; h++) {
    const colour = engine.math.color('#ffffff').setHSL(h / HUES, 0.85, 0.6)
    hues.push(colour.getStyle())
    beads.push(kit.glow(hues[h]!, 8))
  }
  const bead = engine.geometry.sphere(0.03, 12, 6)
  const lamps = shownNodes(world.scene, (k) => {
    const hue = Math.floor(manyLightsScatter(k, 10) * HUES)
    const node = engine.object.mesh(bead, beads[hue]!)
    node.castShadow = false
    node.add(
      engine.light.point({
        color: hues[hue]!,
        intensityUnits: 'candelas',
        radius: 0.03,
        castShadow: false,
      }),
    )
    return node
  })
  let load = 1,
    shadows = true
  const cast = () => {
    const count = lamps.count,
      casting = manyLightsCrowdCasters(load)
    // An odd stride walks every index of a power of two once: the casters scattered over the grid.
    for (let k = 0; k < count; k++) lampOf(k).castShadow = shadows && (k * 37) % count < casting
  }
  const lampOf = (k: number) => lamps.nodes[k]!.children[0] as ReturnType<typeof engine.light.point>
  return {
    lay(at: number) {
      load = at
      const count = manyLightsCrowdCount(load)
      lamps.show(count)
      for (let k = 0; k < count; k++) {
        const { at: place, floor, spacing } = manyLightsCrowdPlace(k, count)
        lamps.nodes[k]!.position.set(...place)
        const lamp = lampOf(k)
        lamp.intensity = CANDELAS_PER_SQUARE_METRE * floor
        lamp.distance = Math.max(LEAST_REACH, 2.2 * spacing)
      }
      cast()
    },
    shadows(on: boolean) {
      shadows = on
      cast()
    },
  }
}
