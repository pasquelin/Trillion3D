/**
 * The gallery the glass chart stands in (`glass-stack.ts`): a white floor, a white back wall
 * striped with black bars and a band of saturated squares, a sun high on the left before it and a
 * sky light, so that whatever is seen through glass is read against a pattern known by eye. Beside
 * it what every bay shares: where a bay stands, how a node is placed, the striped boards, the
 * plinths, and the three glasses — blended, transmissive, and the cut of a picture.
 */
import { mulberry32 } from '../../../packages/math/src/sequence/random.ts'
import type { Object3D } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import type { ChartEngine, ChartWorld, Vec3 } from './chart.ts'
import { stage } from './room.ts'

/** What a bay builds with: the families handed and the world it builds in. */
export interface GlassStackKit {
  readonly engine: ChartEngine
  readonly world: ChartWorld
}

/** What a bay hands back: how it lays a load, and what of it moves at the world's time. */
export interface GlassStackPart {
  lay?(load: number): void
  animate?(time: number): void
}

/** The front face of the back wall, metres along z; the gallery's width; the floor's depth. */
export const GLASS_STACK_WALL_Z = -3
const WIDTH = 46,
  DEPTH = 20,
  HEIGHT = 4.5
/** A bay's width: ten bays side by side along x, the first on the left. */
export const GLASS_STACK_BAY = 4.5

/** The centre of bay `k` (0 to 9) along x. */
export const glassStackBayX = (k: number) => (k - 4.5) * GLASS_STACK_BAY

/** Where the sun stands, its light falling toward the origin: high on the left, before the wall,
 *  so a shadow falls back and to the right, onto the white floor of its own bay. */
export const GLASS_STACK_SUN: Vec3 = [-8, 14, 12]

const WHITE = '#f3f3f1',
  BLACK = '#101010'
/** The band of squares low on the wall: a tint seen through glass reads against these. */
const BAND = ['#e8261e', '#1fa83a', '#1d4fd8', '#f2c40c', '#14b8c8', '#c42ab8']

/** `node` placed at `at`, turned by `turn` (radians about x, y, z), added to `parent`. */
export function glassStackPut<N extends Object3D>(
  parent: Object3D,
  node: N,
  at: Vec3,
  turn?: Vec3,
) {
  node.position.set(...at)
  if (turn) node.rotation.set(...turn)
  parent.add(node)
  return node
}

/** A number in [0, 1) drawn from `seed` and `salt`, the same at every call: the scatter of a
 *  node that a load adds, never `Math.random`. */
export const glassStackHash = (seed: number, salt: number) => mulberry32(seed * 7919 + salt)()

/** A white board of `size` (width, height) striped with black bars `bar` wide every `period`
 *  metres, upright, standing at `at` turned by `turn`: the pattern seen through each glass. */
export function glassStackBoard(
  { engine, world }: GlassStackKit,
  at: Vec3,
  size: readonly [number, number],
  [period, bar]: readonly [number, number],
  turn?: Vec3,
) {
  const { geometry, material, object } = engine
  const [width, height] = size
  const board = glassStackPut(world.scene, object.group(), at, turn)
  const white = material.meshStandard({ color: WHITE, roughness: 0.8 })
  const black = material.meshStandard({ color: BLACK, roughness: 0.6 })
  glassStackPut(board, object.mesh(geometry.box(width, height, 0.04), white), [0, 0, 0])
  const stripe = geometry.box(bar, height, 0.006)
  const count = Math.floor(width / period)
  for (let k = 0; k < count; k++)
    glassStackPut(board, object.mesh(stripe, black), [(k + 0.5 - count / 2) * period, 0, 0.023])
  return board
}

/** A white plinth, half a metre each way, at `x`, `z`: what a glass in a bay stands on. */
export function glassStackPlinth({ engine, world }: GlassStackKit, x: number, z: number) {
  const { geometry, material, object } = engine
  const stone = material.meshStandard({ color: WHITE, roughness: 0.7 })
  return glassStackPut(world.scene, object.mesh(geometry.box(0.5, 0.5, 0.5), stone), [x, 0.25, z])
}

/** The floor, the wall and its pattern — black bars over the wall's height, three black rails
 *  across them, the band of squares under them —, and the lights: the sun, which casts, and the
 *  sky's. The stage is the room's: no sky drawn, a pale background, a fixed exposure. */
export function glassStackGallery(kit: GlassStackKit) {
  const { engine, world } = kit
  const { geometry, light, material, math, object } = engine
  const { scene } = world
  const floor = material.meshStandard({ color: WHITE, roughness: 0.85 })
  glassStackPut(scene, object.mesh(geometry.box(WIDTH, 0.2, DEPTH), floor), [
    0,
    -0.1,
    GLASS_STACK_WALL_Z + DEPTH / 2,
  ])
  glassStackBoard(kit, [0, HEIGHT / 2, GLASS_STACK_WALL_Z - 0.02], [WIDTH, HEIGHT], [0.3, 0.1])
  const black = material.meshStandard({ color: BLACK, roughness: 0.6 })
  const rail = geometry.box(WIDTH, 0.06, 0.02)
  for (const y of [1.6, 2.4, 3.2])
    glassStackPut(scene, object.mesh(rail, black), [0, y, GLASS_STACK_WALL_Z + 0.02])
  const square = geometry.box(0.3, 0.3, 0.02)
  const paints = BAND.map((color) => material.meshStandard({ color, roughness: 0.6 }))
  for (let k = 0; k < WIDTH / 0.3 - 1; k++) {
    const x = -WIDTH / 2 + 0.3 * (k + 1)
    glassStackPut(scene, object.mesh(square, paints[k % BAND.length]!), [
      x,
      0.45,
      GLASS_STACK_WALL_Z + 0.03,
    ])
  }
  const sun = light.directional({
    color: '#fff8ee',
    intensity: 3.2,
    castShadow: true,
    position: [...GLASS_STACK_SUN],
  })
  const sky = light.hemisphere({ color: '#e8f0ff', groundColor: '#bdb6aa', intensity: 1 })
  stage(world, math, '#cdd6de')
  scene.add(sun, sky)
  return { sun }
}

/** How a glass lets light through: `tint` its colour, `roughness` its frost, `thickness` the
 *  metres a ray crosses inside, `ior` how it bends, `inside` the colour it takes inside over
 *  `reach` metres, `side` the faces drawn. */
export interface GlassStackClear {
  tint?: string
  roughness?: number
  thickness?: number
  ior?: number
  inside?: string
  reach?: number
  side?: 'front' | 'double'
}

/** A transmissive glass (`meshPhysical`, `transmission` 1) of `clear`: it refracts what lies
 *  behind it, frosts it by its roughness and tints it by its colour and its inside. */
export function glassStackTransmissive(
  material: ChartEngine['material'],
  clear: GlassStackClear = {},
) {
  const { tint = '#ffffff', roughness = 0.02, thickness = 0.012, ior = 1.5, side = 'front' } = clear
  return material.meshPhysical({
    color: tint,
    metalness: 0,
    roughness,
    transmission: 1,
    ior,
    thickness,
    side,
    ...(clear.inside
      ? { attenuationColor: clear.inside, attenuationDistance: clear.reach ?? 0.5 }
      : {}),
  })
}

/** A blended glass (`transparent`, normal blending) of `color` letting `1 − opacity` through, both
 *  faces drawn; `shadow` asks for the shadow as dark as it is opaque (`transparentShadow`). */
export function glassStackBlended(
  material: ChartEngine['material'],
  color: string,
  opacity: number,
  shadow = false,
) {
  return material.meshStandard({
    color,
    roughness: 0.05,
    transparent: true,
    opacity,
    side: 'double',
    transparentShadow: shadow,
  })
}
