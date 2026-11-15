/**
 * The room a ghost chart stands in (#1598): nothing in it carries a hue and nothing in it moves, so
 * the mover's signature (`GhostDressed.signature`) found where the mover no longer is can only be a
 * trail. A grey floor whose top is at 0, a grey wall at its back, a white sun casting shadows from
 * the upper left, a white sky light, a neutral background, no sky drawn, a fixed exposure: an
 * automatic one would keep a history of its own.
 */
import type { ChartEngine, ChartWorld } from './chart.ts'

/** Where the room's back wall stands, `wallZ` its front face's depth (metres, the room's back
 *  −z); its floor's `width` (x) and `depth` (z), and the wall's height. */
interface RoomSize {
  wallZ: number
  width?: number
  depth?: number
  height?: number
}

/** The room's greys, sRGB: the floor's, the wall's, the background's. */
const FLOOR = '#8c8c8c',
  WALL = '#9e9e9e',
  BACKGROUND = '#5e5e5e'

/** Builds the room in `world`; returns its floor and wall. */
export function room(
  world: Pick<ChartWorld, 'scene' | 'exposure'>,
  { geometry, light, material, math, object }: ChartEngine,
  { wallZ, width = 16, depth = 14, height = 6 }: RoomSize,
) {
  const floor = object.mesh(
    geometry.box(width, 0.2, depth),
    material.meshStandard({ color: FLOOR, roughness: 0.9 }),
  )
  floor.position.y = -0.1
  const wall = object.mesh(
    geometry.box(width, height, 0.2),
    material.meshStandard({ color: WALL, roughness: 0.9 }),
  )
  wall.position.set(0, height / 2, wallZ - 0.1)
  world.scene.background = math.color(BACKGROUND)
  world.scene.sky = { atmosphere: false, sun: false, skyLight: false, clouds: false }
  world.exposure = 1
  world.scene.add(
    floor,
    wall,
    light.directional({ color: '#ffffff', intensity: 3, castShadow: true, position: [-4, 9, 7] }),
    light.hemisphere({ color: '#ffffff', groundColor: '#7a7a7a', intensity: 1 }),
  )
  return { floor, wall }
}
