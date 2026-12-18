/**
 * The room a ghost chart stands in (#1598): nothing in it carries a hue and nothing in it moves, so
 * the mover's signature (`GhostDressed.signature`) found where the mover no longer is can only be a
 * trail. A grey floor whose top is at 0, a grey wall at its back, a white sun casting shadows from
 * the upper left, a white sky light, a neutral background, no sky drawn, a fixed exposure: an
 * automatic one would keep a history of its own. Its floor and wall cast nothing on what the charts
 * read. A ghost chart's world holds every pass at its quality preset's value, every node in each, as
 * a page's does; its isolation, a control off on its page and on in its proof, keeps out the passes
 * not under test and its nodes from them (`isolation`, `keepOut`, `keepFrom`). The car's street is
 * this room made wide, its sun behind the car and a sky's blue behind all; the colour bounce's
 * street is too, its wall white.
 */
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import type { Value } from '../controls.ts'
import {
  turned,
  type ChartBox,
  type ChartEngine,
  type ChartNode,
  type ChartWorld,
  type Vec3,
} from './chart.ts'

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

/** The passes a chart keeps out of its world — by a ghost chart's isolation, so that only the pass
 *  under test can leave the trail it looks for, each chart's header saying which and why that hides
 *  no interaction it judges; by a pass's own switch on a chart of every pass (`car.ts`) —: the
 *  indirect light (its view probes off), the reflections (their level off), the near occlusion (off), the temporal antialiasing (off); and the bloom (off), which keeps no history but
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
function keepOut(
  world: ChartWorld,
  { indirect, reflections, occlusion, temporal, bloom }: KeptOut,
) {
  if (indirect !== undefined) world.indirectLight = { viewProbes: indirect ? 'off' : null }
  if (reflections !== undefined)
    world.reflections = { reflectionQuality: reflections ? 'off' : null }
  if (occlusion !== undefined)
    world.ambientOcclusion = { ambientOcclusion: occlusion ? false : null }
  if (temporal !== undefined) world.temporalAntialiasing = temporal ? 'off' : null
  if (bloom !== undefined) world.bloom = { bloomQuality: bloom ? 'off' : null }
}

/** The switches of a page's panel that keep a pass out of a chart of every pass (`car.ts`,
 *  `bounceChart.ts`), by their control: the pass each turns. */
const PASS_SWITCHES: Readonly<Record<string, keyof KeptOut>> = {
  indirectLight: 'indirect',
  occlusion: 'occlusion',
  reflections: 'reflections',
  smoothing: 'temporal',
}

/** Tells `world` the switches of a page's panel that turned (`Dressed.onChange`'s `values` and
 *  `key`), each its panel holds: `shadows` makes each of `lights` cast or not; each of
 *  `PASS_SWITCHES` off keeps its pass out, on gives it back to the world's preset (`keepOut`). */
export function switchPasses(
  world: ChartWorld,
  lights: readonly { castShadow: boolean }[],
  values: Readonly<Record<string, Value>>,
  key?: string,
) {
  if ('shadows' in values && turned(key, 'shadows'))
    for (const light of lights) light.castShadow = values.shadows !== false
  const kept: KeptOut = {}
  for (const [control, pass] of Object.entries(PASS_SWITCHES))
    if (control in values && turned(key, control)) kept[pass] = values[control] === false
  keepOut(world, kept)
}

/** The switches by which a node takes part in the passes that light the room, by what a chart
 *  keeps it from (`keepFrom`): casting its shadow, its contact shadow, giving the surface atlas its
 *  imprints, standing in the distance fields, being seen by the reflections' captures and rays. */
const SWITCHES = {
  shadow: ['castShadow'],
  contact: ['castContactShadow'],
  imprints: ['affectIndirectLighting'],
  fields: ['affectDistanceFieldLighting'],
  reflections: ['visibleInReflections', 'visibleInRayTracing'],
} as const

/** Every switch of `SWITCHES`: a node with each on takes part in every pass that lights the room. */
export const LIGHTING_SWITCHES = Object.values(SWITCHES).flat()

/** What a node is kept from (`SWITCHES`). */
export type KeptFrom = { [What in keyof typeof SWITCHES]?: boolean }

/** Keeps `node` from what `kept` names; hands back its inverse, which gives each switch it turned
 *  off what it held before. */
function keepFrom(node: ChartNode, kept: KeptFrom) {
  const names: (typeof LIGHTING_SWITCHES)[number][] = []
  for (const what of Object.keys(kept) as (keyof KeptFrom)[])
    if (kept[what]) appendAll(names, SWITCHES[what])
  const held = names.map((name) => node[name])
  for (const name of names) node[name] = false
  return () => {
    for (const [k, name] of names.entries()) node[name] = held[k]!
  }
}

/** What a ghost chart's isolation keeps out (`isolation`): the passes of its world (`keepOut`), and
 *  each of its nodes from what it names (`keepFrom`). */
export interface Kept {
  readonly passes: readonly (keyof KeptOut)[]
  readonly nodes: readonly (readonly [ChartNode, KeptFrom])[]
}

/** The switch of a ghost chart's isolation (`Isolation.isolate`), told whether it is on: on, the
 *  passes `kept` names kept out of `world` and each of its nodes kept from what it names; off, those
 *  passes given back to the world's quality preset and each node's switches as they were made.
 *  Either way from any state, any number of times: what it kept is given back first. */
export function isolation(world: ChartWorld, { passes, nodes }: Kept) {
  let giveBack: (() => void)[] = []
  return (on: boolean) => {
    const set: KeptOut = {}
    for (const pass of passes) set[pass] = on
    keepOut(world, set)
    for (const back of giveBack) back()
    giveBack = on ? nodes.map(([node, from]) => keepFrom(node, from)) : []
  }
}

/** A node a chart places: its place and its turn, written where it stands. */
interface Placeable {
  position: { set(x: number, y: number, z: number): unknown }
  rotation: { set(x: number, y: number, z: number): unknown }
}

/** `node` placed at `at`, turned by `turn` (radians about x, y, z) where one is given, added to
 *  `parent` where there is one; handed back. */
export function placed<N extends Placeable>(
  parent: { add(node: NoInfer<N>): unknown } | undefined,
  node: N,
  at: Vec3,
  turn?: Vec3,
) {
  node.position.set(...at)
  if (turn) node.rotation.set(...turn)
  parent?.add(node)
  return node
}

/** What holds a chart's shown nodes: a world's scene, or a group. */
export interface NodeParent<T> {
  add(node: T): unknown
  remove(node: T): unknown
}

/** The nodes `make` makes, the first `count` of which stand in `parent` (`show`): each made as a
 *  count first asks it, taken out of `parent` when a lower count takes it away. */
export function shownNodes<T>(parent: NodeParent<T>, make: (k: number) => T) {
  const nodes: T[] = []
  const shown = {
    nodes: nodes as readonly T[],
    count: 0,
    show(count: number) {
      while (nodes.length < count) nodes.push(make(nodes.length))
      for (; shown.count < count; shown.count++) parent.add(nodes[shown.count]!)
      for (; shown.count > count; shown.count--) parent.remove(nodes[shown.count - 1]!)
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
 *  reads, standing at `at`, of half sizes `half` and of `roughness` (a matte one where left out): its
 *  node, which the chart adds to its scene and its isolation keeps from casting its shadow
 *  (`isolation`), and its box (`GhostDressed.boxes`). */
export function pillar(
  { geometry, material, object }: ChartEngine,
  at: Vec3,
  half = PILLAR,
  roughness = 0.8,
) {
  const node = object.mesh(
    boxOfHalf(geometry, half),
    material.meshStandard({ color: '#b4b4b4', roughness }),
  )
  node.position.set(...at)
  const box: ChartBox = { centre: at, half }
  return { node, box }
}

/** Stands `world` before `background`, sRGB, no sky drawn, at a fixed exposure: an automatic one
 *  would keep a history of its own. The room's stage, and any chart's that stands as it does. */
export function stage(
  world: Pick<ChartWorld, 'scene' | 'exposure'>,
  math: ChartEngine['math'],
  background: string,
) {
  world.scene.background = math.color(background)
  world.scene.sky = { atmosphere: false, sun: false, skyLight: false, clouds: false }
  world.exposure = 1
}

/** Builds the room in `world`; returns its sun, which a street's chart aims. */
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
  stage(world, math, background)
  world.scene.add(floor, wall, sun, sky)
  return { sun }
}
