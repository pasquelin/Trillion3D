/**
 * The room a ghost chart stands in (#1598): nothing in it carries a hue and nothing in it moves, so
 * the mover's signature (`GhostDressed.signature`) found where the mover no longer is can only be a
 * trail. A grey floor whose top is at 0, a grey wall at its back, a white sun casting shadows from
 * the upper left, a white sky light, a neutral background, no sky drawn, a fixed exposure: an
 * automatic one would keep a history of its own. Its floor and wall cast nothing on what the charts
 * read. A chart keeps out of its world the passes that are not under test (`keepOut`, `keepFrom`).
 */
import type { Bloom } from '../../../packages/sdk-core/src/world/effect/bloom.ts'
import type { ChartEngine, ChartNode, ChartWorld, Vec3 } from './chart.ts'

/** Where the room's back wall stands, `wallZ` its front face's depth (metres, the room's back
 *  −z); its floor's `width` (x) and `depth` (z), and the wall's height; the length of the sun's
 *  contact shadow, a share of the screen's height (`contactShadowLength`, none by default). */
interface RoomSize {
  wallZ: number
  width?: number
  depth?: number
  height?: number
  sunContact?: number
}

/** Where the room's sun stands, its light falling toward the origin: upper left, before the wall. */
export const SUN_AT: Vec3 = [-4, 9, 7]

/** The room's greys, sRGB: the floor's, the wall's, the background's. */
const FLOOR = '#8c8c8c',
  WALL = '#9e9e9e',
  BACKGROUND = '#5e5e5e'

/** The passes a chart keeps out of its world, so that only the pass under test can leave the trail
 *  it looks for — each chart's header says which and why that hides no interaction it judges: the
 *  indirect light (its screen probes off), the reflections (their level off), the short-range
 *  occlusion (off), the temporal antialiasing (off); and the bloom (its intensity 0), which keeps
 *  no history but spreads a bright mover's hue round where it is now, past any box its proof reads
 *  that place by. */
interface KeptOut {
  indirect?: boolean
  reflections?: boolean
  occlusion?: boolean
  temporal?: boolean
  bloom?: boolean
}

/** The world's bloom pass, the default chain's (`world.effects`); none once removed. */
export const bloomOf = (world: Pick<ChartWorld, 'effects'>) =>
  world.effects.passes.find((pass): pass is Bloom => pass.kind === 'bloom')

/** Keeps the passes `kept` names out of `world`, through its own settings: the whole world, whose
 *  family setters take a partial its getters' types, which a `Pick` keeps alone, do not. */
export function keepOut(
  world: ChartWorld,
  { indirect, reflections, occlusion, temporal, bloom }: KeptOut,
) {
  if (indirect) world.indirectLight = { screenProbes: 'off' }
  if (reflections) world.reflections = { reflectionQuality: 'off' }
  if (occlusion) world.ambientOcclusion = { ambientOcclusion: false }
  if (temporal) world.temporalAntialiasing = 'off'
  const glow = bloom && bloomOf(world)
  if (glow) glow.intensity = 0
}

/** What a node is kept from, each a switch of its own: casting its shadow, its contact shadow,
 *  giving the surface cache its cards, standing in the distance fields, being seen by the
 *  reflections' captures and rays. */
interface KeptFrom {
  shadow?: boolean
  contact?: boolean
  cards?: boolean
  fields?: boolean
  reflections?: boolean
}

/** Keeps `node` from what `kept` names. */
export function keepFrom(
  node: ChartNode,
  { shadow, contact, cards, fields, reflections }: KeptFrom,
) {
  if (shadow) node.castShadow = false
  if (contact) node.castContactShadow = false
  if (cards) node.affectIndirectLighting = false
  if (fields) node.affectDistanceFieldLighting = false
  if (reflections) node.visibleInReflections = node.visibleInRayTracing = false
}

/** Builds the room in `world`; returns its floor and wall. */
export function room(
  world: Pick<ChartWorld, 'scene' | 'exposure'>,
  { geometry, light, material, math, object }: ChartEngine,
  { wallZ, width = 16, depth = 14, height = 6, sunContact = 0 }: RoomSize,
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
    light.directional({
      color: '#ffffff',
      intensity: 3,
      castShadow: true,
      position: [...SUN_AT],
      contactShadowLength: sunContact,
    }),
    light.hemisphere({ color: '#ffffff', groundColor: '#7a7a7a', intensity: 1 }),
  )
  return { floor, wall }
}
