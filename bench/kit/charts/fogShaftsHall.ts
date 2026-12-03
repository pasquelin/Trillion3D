/**
 * The fogged hall of the fog's hard chart (`fog-shafts.ts`): its shell, the three openings of its
 * west wall the low sun shines through — slatted blinds, a fence, a lattice of bare branches —, the
 * two rooms parted by a thin wall in its east corner, and the towers that run kilometres away past
 * its open side. Nothing here moves. Metres, y up, the open side at −z.
 */
import { span, type ChartEngine, type ChartNode, type ChartWorld, type Vec3 } from './chart.ts'
import { fogShaftsHash } from './fogShaftsLamps.ts'
import { boxOfHalf } from './room.ts'

/** The hall: its half width along x, its half depth along z, its height; the west wall's
 *  thickness. */
export const FOG_SHAFTS_HALL = { halfX: 30, halfZ: 16, height: 10, wall: 0.4 } as const

/** An opening of the west wall, along z from `z0` to `z1`, from its sill `y0` to its head `y1`. */
interface Opening {
  readonly z0: number
  readonly z1: number
  readonly y0: number
  readonly y1: number
}

/** The three openings: the blinds, the fence, the lattice. */
export const FOG_SHAFTS_OPENINGS = {
  blinds: { z0: -13, z1: -7, y0: 2.5, y1: 7 },
  fence: { z0: -4, z1: 2, y0: 1, y1: 7 },
  lattice: { z0: 5, z1: 11, y0: 2.5, y1: 7.5 },
} as const satisfies Record<string, Opening>

/** The rooms of the thin wall: the bright one from `z0` to the wall, the dark one from it to the
 *  back wall, both from `x0` to the east wall, `height` tall; the thin wall's thickness. */
const FOG_SHAFTS_ROOMS = { x0: 22, z0: 2, wallZ: 8.5, height: 4, thin: 0.03 } as const

/** What a part of the hall is painted: a node's material, made once. */
type Paint = ReturnType<ChartEngine['material']['meshStandard']>

/** Makes the box spanning `from` to `to` painted `paint` and adds it to `world`'s scene. */
export function fogShaftsSlab(
  world: Pick<ChartWorld, 'scene'>,
  { geometry, object }: ChartEngine,
  paint: Paint,
  from: Vec3,
  to: Vec3,
): ChartNode {
  const { centre, half } = span(from[0], to[0], from[1], to[1], from[2], to[2])
  const node = object.mesh(boxOfHalf(geometry, half), paint)
  node.position.set(...centre)
  world.scene.add(node)
  return node
}

/** The west wall, at `x` from `x - wall` to `x`, built round its openings: a pier between each two
 *  of them and at its ends, a strip under each sill and over each head. */
function westWall(world: ChartWorld, engine: ChartEngine, paint: Paint) {
  const { halfZ, height, wall } = FOG_SHAFTS_HALL
  const x1 = -FOG_SHAFTS_HALL.halfX,
    x0 = x1 - wall
  let z = -halfZ
  for (const { z0, z1, y0, y1 } of Object.values(FOG_SHAFTS_OPENINGS)) {
    fogShaftsSlab(world, engine, paint, [x0, 0, z], [x1, height, z0])
    fogShaftsSlab(world, engine, paint, [x0, 0, z0], [x1, y0, z1])
    fogShaftsSlab(world, engine, paint, [x0, y1, z0], [x1, height, z1])
    z = z1
  }
  fogShaftsSlab(world, engine, paint, [x0, 0, z], [x1, height, halfZ])
}

/** The ground, inside the hall and out to the horizon; the hall's shell: the west wall, the back
 *  wall — the large flat wall seen at a grazing angle —, the east wall and the roof; the open side
 *  has none. */
export function fogShaftsShell(world: ChartWorld, engine: ChartEngine) {
  const { material } = engine
  const { halfX, halfZ, height, wall } = FOG_SHAFTS_HALL
  const ground = material.meshStandard({ color: '#77736c', roughness: 0.9 })
  const plaster = material.meshStandard({ color: '#b9b4ab', roughness: 0.92 })
  fogShaftsSlab(world, engine, ground, [-4000, -0.2, -6000], [4000, 0, 400])
  westWall(world, engine, plaster)
  fogShaftsSlab(
    world,
    engine,
    plaster,
    [-halfX - wall, 0, halfZ],
    [halfX + wall, height, halfZ + wall],
  )
  fogShaftsSlab(world, engine, plaster, [halfX, 0, -halfZ], [halfX + wall, height, halfZ])
  const roof = material.meshStandard({ color: '#4d4a46', roughness: 0.85 })
  fogShaftsSlab(
    world,
    engine,
    roof,
    [-halfX - wall, height, -halfZ],
    [halfX + wall, height + 0.4, halfZ + wall],
  )
}

/** The screens in the west wall's openings: horizontal slats in the blinds, upright boards in the
 *  fence, crossed bars of every width and slant in the lattice, as bare branches. Each is thin, so
 *  its shaft's edges are sharp near it and the sun's shadow map has little to hold it by. */
export function fogShaftsScreens(world: ChartWorld, engine: ChartEngine) {
  const x1 = -FOG_SHAFTS_HALL.halfX,
    x0 = x1 - FOG_SHAFTS_HALL.wall
  const wood = engine.material.meshStandard({ color: '#3a3029', roughness: 0.8 })
  const { blinds, fence, lattice } = FOG_SHAFTS_OPENINGS
  for (let y = blinds.y0 + 0.3; y < blinds.y1; y += 0.34)
    fogShaftsSlab(world, engine, wood, [x0, y, blinds.z0], [x1, y + 0.06, blinds.z1])
  for (let z = fence.z0 + 0.2; z < fence.z1; z += 0.45)
    fogShaftsSlab(world, engine, wood, [x0 + 0.1, fence.y0, z], [x1 - 0.1, fence.y1, z + 0.25])
  const middle: Vec3 = [(x0 + x1) / 2, (lattice.y0 + lattice.y1) / 2, (lattice.z0 + lattice.z1) / 2]
  for (let k = 0; k < 14; k++) {
    const width = 0.04 + 0.16 * fogShaftsHash(k, 1) ** 2
    const branch = engine.object.mesh(
      engine.geometry.box(0.12, 6.4 - 3 * fogShaftsHash(k, 2), width),
      wood,
    )
    branch.position.set(
      middle[0],
      middle[1] + 3.6 * (fogShaftsHash(k, 3) - 0.5),
      middle[2] + 4.4 * (fogShaftsHash(k, 4) - 0.5),
    )
    branch.rotation.x = Math.PI * fogShaftsHash(k, 5)
    world.scene.add(branch)
  }
}

/** The two rooms in the east corner, closed by a ceiling: the bright one opens on the hall by a
 *  door, its lamp a hand's breadth from the thin wall; the dark one is shut, only the thin wall
 *  between its fog and that lamp. Hands back the lamp, whose shadow cuts the fog
 *  (`shadowsFog`). */
export function fogShaftsRooms(world: ChartWorld, engine: ChartEngine) {
  const { x0, z0, wallZ, height, thin } = FOG_SHAFTS_ROOMS
  const { halfX, halfZ } = FOG_SHAFTS_HALL
  const paint = engine.material.meshStandard({ color: '#d8d4cc', roughness: 0.9 })
  fogShaftsSlab(world, engine, paint, [x0, height, z0], [halfX, height + 0.2, halfZ])
  fogShaftsSlab(world, engine, paint, [x0, 0, z0 - 0.2], [halfX, height, z0])
  // The bright room's side on the hall, with its door from z0 + 2 to z0 + 4.5, 3 m tall.
  fogShaftsSlab(world, engine, paint, [x0 - 0.2, 0, z0], [x0, height, z0 + 2])
  fogShaftsSlab(world, engine, paint, [x0 - 0.2, 0, z0 + 4.5], [x0, height, wallZ])
  fogShaftsSlab(world, engine, paint, [x0 - 0.2, 3, z0 + 2], [x0, height, z0 + 4.5])
  // The dark room's side, shut.
  fogShaftsSlab(world, engine, paint, [x0 - 0.2, 0, wallZ], [x0, height, halfZ])
  fogShaftsSlab(world, engine, paint, [x0, 0, wallZ - thin], [halfX, height, wallZ])
  const lamp = engine.light.point({
    color: '#fff1dc',
    intensity: 400,
    intensityUnits: 'candelas',
    distance: 12,
    castShadow: true,
    // A hand's breadth, 10 cm, before the thin wall's face on the bright side.
    position: [(x0 + halfX) / 2, 2.4, wallZ - thin - 0.1],
  })
  lamp.shadowsFog = true
  world.scene.add(lamp)
  return lamp
}

/** The towers past the open side: a row each side of the view's axis, each farther than the last
 *  by a third, from 40 m to some 4 km, taller as they go, standing in the fog that thickens toward
 *  the ground. */
export function fogShaftsTowers(world: ChartWorld, engine: ChartEngine) {
  const paint = engine.material.meshStandard({ color: '#8d939b', roughness: 0.7 })
  const behind = -FOG_SHAFTS_HALL.halfZ
  for (let k = 0, z = behind - 40; k < 18; k++, z = behind - 40 * 1.32 ** k) {
    const side = k % 2 === 0 ? -1 : 1
    const height = 50 + 140 * fogShaftsHash(k, 9) + 4 * k
    const x = side * (36 + 30 * fogShaftsHash(k, 10))
    fogShaftsSlab(world, engine, paint, [x - 10, 0, z - 10], [x + 10, height, z + 10])
  }
}
