/**
 * The room a ghost chart stands in (#1598): nothing in it carries a hue and nothing in it moves, so
 * the mover's signature (`GhostDressed.signature`) found where the mover no longer is can only be a
 * trail. A grey floor whose top is at 0, a grey wall at its back, a white sun casting shadows from
 * the upper left, a white sky light, a neutral background, no sky drawn, a fixed exposure: an
 * automatic one would keep a history of its own. Its floor and wall cast nothing on what the charts
 * read. A chart keeps out of its world the passes that are not under test (`keepOut`, `keepFrom`).
 * The car's street is this room made wide, its sun behind the car and a sky's blue behind all; the
 * colour bounce's street is too, its wall white.
 */
import type { ChartBox, ChartEngine, ChartNode, ChartWorld, Vec3 } from './chart.ts'

/** Where the room's back wall stands, `wallZ` its front face's depth (metres, the room's back
 *  −z); its floor's `width` (x) and `depth` (z), and the wall's height; the length of the sun's
 *  contact shadow, a share of the screen's height (`contactShadowLength`, none by default); where
 *  the sun stands (`SUN_AT` by default), the background's colour (a neutral grey by default) and
 *  the wall's (the room's grey by default). */
interface RoomSize {
  wallZ: number
  width?: number
  depth?: number
  height?: number
  sunContact?: number
  sunAt?: Vec3
  background?: string
  wallColour?: string
}

/** Where the room's sun stands, its light falling toward the origin: upper left, before the wall. */
export const SUN_AT: Vec3 = [-4, 9, 7]

/** The room's greys, sRGB: the floor's, the wall's, the background's. */
const FLOOR = '#8c8c8c',
  WALL = '#9e9e9e',
  BACKGROUND = '#5e5e5e'
/** The sky's blue a street stands under, the background of the room made a street. */
export const SKY = '#9fb4c8'

/** The passes a chart keeps out of its world, so that only the pass under test can leave the trail
 *  it looks for — each chart's header says which and why that hides no interaction it judges: the
 *  indirect light (its screen probes off), the reflections (their level off), the short-range
 *  occlusion (off), the temporal antialiasing (off); and the bloom (off), which keeps no history but
 *  spreads a bright mover's hue round where it is now, past any box its proof reads that place by. */
interface KeptOut {
  indirect?: boolean
  reflections?: boolean
  occlusion?: boolean
  temporal?: boolean
  bloom?: boolean
}

/** Keeps the passes `kept` names `true` out of `world`, and gives those it names `false` back to the
 *  world's quality preset (a setting written `null`), through its own settings: the whole world,
 *  whose family setters take a partial its getters' types, which a `Pick` keeps alone, do not. A
 *  pass `kept` leaves out is not touched. */
export function keepOut(
  world: ChartWorld,
  { indirect, reflections, occlusion, temporal, bloom }: KeptOut,
) {
  if (indirect !== undefined) world.indirectLight = { screenProbes: indirect ? 'off' : null }
  if (reflections !== undefined)
    world.reflections = { reflectionQuality: reflections ? 'off' : null }
  if (occlusion !== undefined)
    world.ambientOcclusion = { ambientOcclusion: occlusion ? false : null }
  if (temporal !== undefined) world.temporalAntialiasing = temporal ? 'off' : null
  if (bloom !== undefined) world.bloom = { bloomQuality: bloom ? 'off' : null }
}

/** The switches by which a node takes part in the passes that light the room, by what a chart
 *  keeps it from (`keepFrom`): casting its shadow, its contact shadow, giving the surface cache its
 *  cards, standing in the distance fields, being seen by the reflections' captures and rays. */
const SWITCHES = {
  shadow: ['castShadow'],
  contact: ['castContactShadow'],
  cards: ['affectIndirectLighting'],
  fields: ['affectDistanceFieldLighting'],
  reflections: ['visibleInReflections', 'visibleInRayTracing'],
} as const

/** Every switch of `SWITCHES`: a node with each on takes part in every pass that lights the room. */
export const LIGHTING_SWITCHES = Object.values(SWITCHES).flat()

/** What a node is kept from (`SWITCHES`). */
type KeptFrom = { [What in keyof typeof SWITCHES]?: boolean }

/** Keeps `node` from what `kept` names. */
export function keepFrom(node: ChartNode, kept: KeptFrom) {
  for (const what of Object.keys(kept) as (keyof KeptFrom)[])
    if (kept[what]) for (const name of SWITCHES[what]) node[name] = false
}

/** The nodes `make` makes, the first `count` of which stand in `world`'s scene (`show`): each made
 *  as a count first asks it, kept out of the scene when a lower count takes it away. */
export function shownNodes(world: Pick<ChartWorld, 'scene'>, make: (k: number) => ChartNode) {
  const nodes: ChartNode[] = []
  const shown = {
    nodes: nodes as readonly ChartNode[],
    count: 0,
    show(count: number) {
      while (nodes.length < count) nodes.push(make(nodes.length))
      for (; shown.count < count; shown.count++) world.scene.add(nodes[shown.count]!)
      for (; shown.count > count; shown.count--) world.scene.remove(nodes[shown.count - 1]!)
    },
  }
  return shown
}

/** A box of `geometry` by its half sizes, as a `ChartBox` names them. */
export const boxOfHalf = (geometry: ChartEngine['geometry'], half: Vec3) =>
  geometry.box(2 * half[0], 2 * half[1], 2 * half[2])

/** The half sizes of a chart's pillar where it names none. */
const PILLAR: Vec3 = [0.2, 1.5, 0.2]

/** The grey pillar of a chart's foreground, which the strafing camera slides across what the chart
 *  reads, standing at `at`, of half sizes `half`, casting no shadow: its node, which the chart adds
 *  to its scene, and its box (`GhostDressed.boxes`). */
export function pillar({ geometry, material, object }: ChartEngine, at: Vec3, half = PILLAR) {
  const node = object.mesh(
    boxOfHalf(geometry, half),
    material.meshStandard({ color: '#b4b4b4', roughness: 0.8 }),
  )
  keepFrom(node, { shadow: true })
  node.position.set(...at)
  const box: ChartBox = { centre: at, half }
  return { node, box }
}

/** Builds the room in `world`; returns its floor, its wall, its sun and its sky light. */
export function room(
  world: Pick<ChartWorld, 'scene' | 'exposure'>,
  { geometry, light, material, math, object }: ChartEngine,
  {
    wallZ,
    width = 16,
    depth = 14,
    height = 6,
    sunContact = 0,
    sunAt = SUN_AT,
    background = BACKGROUND,
    wallColour = WALL,
  }: RoomSize,
) {
  const floor = object.mesh(
    geometry.box(width, 0.2, depth),
    material.meshStandard({ color: FLOOR, roughness: 0.9 }),
  )
  floor.position.y = -0.1
  const wall = object.mesh(
    geometry.box(width, height, 0.2),
    material.meshStandard({ color: wallColour, roughness: 0.9 }),
  )
  wall.position.set(0, height / 2, wallZ - 0.1)
  const sun = light.directional({
    color: '#ffffff',
    intensity: 3,
    castShadow: true,
    position: [...sunAt],
    contactShadowLength: sunContact,
  })
  const sky = light.hemisphere({ color: '#ffffff', groundColor: '#7a7a7a', intensity: 1 })
  world.scene.background = math.color(background)
  world.scene.sky = { atmosphere: false, sun: false, skyLight: false, clouds: false }
  world.exposure = 1
  world.scene.add(floor, wall, sun, sky)
  return { floor, wall, sun, sky }
}
