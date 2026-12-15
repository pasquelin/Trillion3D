import { clamp, saturate } from '../../../../../math/src/scalar/reals.ts'
import { appendAll } from '../../../../../math/src/sequence/lists.ts'
import { MaterialGraph } from '../../../../../sdk-core/src/world/material/graph/api.ts'
import { copyMaterial, ownCopy } from '../../../../../sdk-core/src/world/material/material.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { World } from '../../../session/world/world.ts'
import type { worldPartsOf } from '../../../session/world/session.ts'
import { writeGraphValues } from '../../../session/world/repaint.ts'
import { wearCover } from '../component.ts'
import { weightsRead, type Pin } from '../layerBlend.ts'
import { weightsParameter } from '../layerTextures.ts'
import type { TerrainCover, TerrainState } from '../state.ts'
import type { GrassBladesEntry } from './bladesStore.ts'
import type { CheckedBlades } from './grassOptions.ts'
import { bladeLeafArea } from './blades/blade.ts'
import { BLADE_OCCLUSION_FLOOR, BLADE_OCCLUSION_K } from './blades/bladeWgsl.ts'
import { bladeSeedValues, createBladeSeedValues, type BladeSeedView } from './blades/seed.ts'

/**
 * THE GROUND UNDER A MEADOW OF BLADES: the bottom of the canopy, laid on the terrain's surface where
 * a layer that grows blades weighs. The blades an image draws hide a share of the ground alone — a
 * few per cent at 5 m at the default density, less past the rings' thinning and the fade to
 * `endCullDistance` —; the ground between them would read as the terrain's bare material, soil or
 * sand. Here the material its components wear (`TerrainState.worn`) is a copy of the page's whose
 * graph mixes, after the page's own outputs, its base colour and roughness toward the blades':
 *
 * `albedo = mix(ground, cover, 1 − exp(−Σ λ))`, the cover the blades' mean colour weighted by each
 * variety's `λ`, the optical depth of the canopy the image does not draw:
 * `λ = groundCover · G · L · cot α · max(w − min(w·s, 1) · ring(d) · (1 − fade(d)), 0)`,
 * `L` the variety's leaf area (`bladeLeafArea`), `G` the share of it a blade shows across
 * (`COVER_PROJECTION`), `α` the view's angle over the ground, `w` the layer's weight (none outside
 * the variety's `allowedDensityRange`), `s` the world's density factor where the variety follows it,
 * `ring` the share of blades the rings keep at `d` and `fade` the share the fade takes (`ringShare`,
 * `fadeShare`, twins of the seeding's). The blades drawn and the cover make the whole canopy:
 * `exp(−λ_drawn) · exp(−λ) = exp(−groundCover · G · L · cot α · w)` at every distance, so neither the
 * rings at `d0 / 2`, `d0`, … nor the fade from `startCullDistance` to `endCullDistance` leave an edge.
 *
 * Its cost: one copy of the page's graph and program, compiled once a grass starts or stops; per
 * pixel some forty operations a variety and no texture read where the page's graph reads the layer's
 * weights already (`blendLayers`); per image, three vectors a variety compared, written where they
 * moved. Without blades the terrain wears the page's material itself.
 */

/** The share of a blade's leaf area seen across, its blades standing with some lean (`G`). */
export const COVER_PROJECTION = 0.75
/** Where along its height the cover takes a blade's colour: the root's mix with the tip's the
 *  ground under a canopy shows on average. */
export const COVER_HEIGHT = 0.3
/** The least facing of the view to the ground the cover reads: past it, the view along the
 *  ground is a canopy closed at every weight. */
const FACING_LEAST = 1e-3
/** The least optical depth the cover divides its colour by. */
const DEPTH_LEAST = 1e-6

type Vec3 = [number, number, number]
type Vec4 = [number, number, number, number]

/** What one variety lays, as its three vector parameters hold it (`coverParameter`): its cover's
 *  colour `a + b · ground` (`colour`, `b` its alpha), its reach — its canopy's depth at weight 1
 *  seen across (`depth`, `groundCover · G · L`), its rings' first radius `d0`, `start` and `end` —
 *  and its growth — its density factor `scale`, the weights it grows at, its roughness. */
export interface CoverValues {
  colour: Vec4
  reach: Vec4
  grow: Vec4
}

/** The cover values to fill (`coverValues`). */
export const createCoverValues = (): CoverValues => ({
  colour: [0, 0, 0, 0],
  reach: [0, 1, -1, 0],
  grow: [1, 0, 1, 0.5],
})

/** The name of the vector parameter `part` of the variety a covered graph holds at `slot`. */
export const coverParameter = (slot: number, part: keyof CoverValues) =>
  `terrainGrassCover${slot}${part[0]!.toUpperCase()}${part.slice(1)}`

/**
 * The mean colour of `variety`'s blades over `ground`, as `[a, b]`: `a + b · ground`, linear. A
 * blade's colour (`bladeColour`) at `COVER_HEIGHT` along it — its root tinted by the ground by
 * `groundTint` — dried by `dryness`, its tone's variation even on average, shaded by its canopy's
 * occlusion there (`bladeOcclusion`).
 */
export function coverColour(variety: CheckedBlades): [Vec3, number] {
  const { rootColor, tipColor, dryColor, groundTint, dryness } = variety.blades
  const t = COVER_HEIGHT
  const shade = clamp(
    Math.exp(-BLADE_OCCLUSION_K * bladeLeafArea(variety) * (1 - t)),
    BLADE_OCCLUSION_FLOOR,
    1,
  )
  const a = [0, 1, 2].map(
    (k) =>
      shade *
      ((1 - dryness) * ((1 - t) * (1 - groundTint) * rootColor[k]! + t * tipColor[k]!) +
        dryness * dryColor[k]!),
  ) as Vec3
  return [a, shade * (1 - dryness) * (1 - t) * groundTint]
}

/** The share of a variety's blades the rings keep at `d` from the eye, `d0` their first radius:
 *  all nearer than `d0 / 2`; past it, in the ring of level `k`, the level's `4^−k` less the share
 *  its thinning took (`bladeThinKeeps`: a quarter of its cells carried by their parent, kept
 *  whatever, the others kept while their hash passes `log2(d / d0) + 1 − k`). */
export function ringShare(d: number, d0: number) {
  const x = Math.max(Math.log2(d / d0) + 1, 0)
  return 2 ** (-2 * Math.floor(x)) * (1 - 0.75 * (x - Math.floor(x)))
}

/** The share of a variety's blades the fade to `end` took at `d` (`bladeFade`): smooth from
 *  `start` to `end`, all at `end` and past. A start at the end or past it is written just before it
 *  (`coverValues`): the step there. */
export function fadeShare(d: number, start: number, end: number) {
  const t = saturate((d - start) / (end - start))
  return t * t * (3 - 2 * t)
}

/** The share of a variety's canopy the image draws at weight `w`, `d` from the eye (`drawnShare ·
 *  depth · cot α` its blades' optical depth): its blades kept by the weight — `w · s`, at most all
 *  —, the rings and the fade. */
export function drawnShare(values: CoverValues, w: number, d: number) {
  const [, d0, start, end] = values.reach
  return Math.min(w * values.grow[0], 1) * ringShare(d, d0) * (1 - fadeShare(d, start, end))
}

/** Whether a variety grows at weight `w`: within its `allowedDensityRange`, ends counted in. */
const grows = (values: CoverValues, w: number) => w >= values.grow[1] && values.grow[2] >= w

/** The cotangent of the view's angle over the ground, `facing` the cosine of its angle to the
 *  ground's normal, held above `FACING_LEAST`. */
export function viewCotangent(facing: number) {
  const mu = Math.max(facing, FACING_LEAST)
  return Math.sqrt(Math.max(1 - mu * mu, 0)) / mu
}

/** The optical depth of the canopy of a variety the image does not draw, at weight `w`, `d` from
 *  the eye, `cot` the view's cotangent over the ground (`viewCotangent`): what the cover lays. */
export function missingDepth(values: CoverValues, w: number, d: number, cot: number) {
  if (!grows(values, w)) return 0
  return values.reach[0] * cot * Math.max(w - drawnShare(values, w, d), 0)
}

/** The colour and roughness a covered graph gives over `ground` (its colour and roughness), the
 *  varieties `laid` at their weights, `d` from the eye, `facing` the view to the ground's normal:
 *  the graph's arithmetic (`coverGraph`). */
export function coveredSurface(
  ground: { colour: readonly number[]; roughness: number },
  laid: readonly { values: CoverValues; w: number }[],
  d: number,
  facing: number,
) {
  const cot = viewCotangent(facing)
  let depth = 0,
    tint = 0,
    rough = 0
  const colour = [0, 0, 0]
  for (const { values, w } of laid) {
    const l = missingDepth(values, w, d, cot)
    depth += l
    tint += l * values.colour[3]
    rough += l * values.grow[3]
    for (let k = 0; k < 3; k++) colour[k] += l * values.colour[k]!
  }
  const inverse = 1 / Math.max(depth, DEPTH_LEAST),
    cover = 1 - Math.exp(-depth)
  const mix = (a: number, b: number) => a + (b - a) * cover
  return {
    colour: [0, 1, 2].map((k) =>
      mix(ground.colour[k]!, (colour[k]! + tint * ground.colour[k]!) * inverse),
    ) as Vec3,
    roughness: mix(ground.roughness, rough * inverse),
    cover,
  }
}

/** A view of `focal` pixels at a unit depth, as the seeding takes it for its rings alone. */
const RING_VIEW: { -readonly [K in keyof BladeSeedView]: BladeSeedView[K] } = {
  eye: [0, 0, 0],
  lift: 0,
  localToClip: new Float64Array(16),
  forward: [0, 0, 1],
  focal: 1,
  near: 0.1,
  width: 1,
  height: 1,
  pyramid: false,
  albedo: false,
}
const RING_GROUND: readonly [number, number] = [0, 0]
const ringValues = createBladeSeedValues()

/** `into` written for `variety` — its `groundCover` share of the canopy —, seen at `focal` pixels at a unit depth, the
 *  world's density factor `scale` (`coverValues`): its rings' `d0` and its cull distances the
 *  seeding's own (`bladeSeedValues`); none drawn where it grows none. */
export function coverValues(
  variety: CheckedBlades,
  focal: number,
  scale: number,
  into: CoverValues = createCoverValues(),
): CoverValues {
  const [a, b] = coverColour(variety)
  into.colour[0] = a[0]
  into.colour[1] = a[1]
  into.colour[2] = a[2]
  into.colour[3] = b
  const s = variety.enableDensityScaling ? scale : 1
  RING_VIEW.focal = focal
  const rings = bladeSeedValues(variety, Math.max(s, 1e-6), 0, RING_VIEW, RING_GROUND, ringValues)
  into.reach[0] = variety.groundCover * COVER_PROJECTION * bladeLeafArea(variety)
  // Where it grows none, its rings draw nothing: past `end` from the first metre.
  into.reach[1] = rings ? rings.d0 : 1
  into.reach[3] = rings ? rings.end : 0
  into.reach[2] = Math.min(rings ? rings.start : -1, into.reach[3] - 1e-3)
  into.grow[0] = s
  into.grow[1] = variety.allowedDensityRange[0]
  into.grow[2] = variety.allowedDensityRange[1]
  into.grow[3] = variety.blades.roughness
  return into
}

/** The pin of the weights of four `group` the page's graph `g` reads already (`blendLayers`), or a
 *  read of them made in `g`. */
function weightsOf(g: MaterialGraph, group: number, reads: Map<number, Pin>) {
  let read = reads.get(group)
  if (read) return read
  const name = weightsParameter(group)
  for (const node of g.nodes) {
    const from = node.kind === 'textureSample' ? node.inputs.texture : undefined
    const texture = from && g.nodes[from.node]
    if (texture?.kind === 'textureParameter' && texture.props.name === name)
      read = { node: node.id, output: 0 }
  }
  read ??= weightsRead(g, group)
  reads.set(group, read)
  return read
}

/**
 * A copy of the surface graph `page` whose base colour — and roughness, where it wires one — the
 * varieties laying on the layers `layers` (one a slot, by the layer's rank) cover (`coveredSurface`,
 * the same arithmetic), each slot's values its vector parameters (`coverParameter`), at none until
 * written: nothing covered. None for a graph of no base colour, of another domain or of a closure
 * tree, which no cover lays on.
 */
export function coverGraph(page: MaterialGraph, layers: readonly number[]) {
  if (page.domain !== 'surface' || page.closureRoot !== undefined || !page.outputs.baseColor)
    return undefined
  const g = page.clone()
  const ground = g.outputs.baseColor!,
    roughness = g.outputs.roughness
  const one = g.constant(1),
    zero = g.constant(0)
  const d = g.length(g.subtract(g.cameraPosition(), g.worldPosition()))
  const mu = g.max(g.dot(g.cameraVector(), g.vertexNormal()), FACING_LEAST)
  const cot = g.divide(g.sqrt(g.max(g.oneMinus(g.multiply(mu, mu)), 0)), mu)
  const reads = new Map<number, Pin>()
  let depth: Pin = zero,
    tint: Pin = zero,
    rough: Pin = zero,
    colour: Pin = g.constant(0, 0, 0)
  layers.forEach((layer, slot) => {
    const w = g.channel(weightsOf(g, layer >> 2, reads), 'rgba'[layer & 3]!)
    const c = g.vectorParameter(coverParameter(slot, 'colour'), [0, 0, 0, 0])
    const reach = g.vectorParameter(coverParameter(slot, 'reach'), [0, 1, -1, 0])
    const grow = g.vectorParameter(coverParameter(slot, 'grow'), [1, 0, 1, 0.5])
    const [lambda, d0, start, end] = ['r', 'g', 'b', 'a'].map((m) => g.channel(reach, m))
    const [scale, low, high, r] = ['r', 'g', 'b', 'a'].map((m) => g.channel(grow, m))
    const within = g.multiply(
      g.if(w, low!, one, undefined, zero),
      g.if(high!, w, one, undefined, zero),
    )
    const x = g.max(g.add(g.log2(g.divide(d, d0!)), 1), 0)
    const ring = g.multiply(
      g.exp2(g.multiply(g.floor(x), -2)),
      g.subtract(1, g.multiply(g.frac(x), 0.75)),
    )
    const t = g.saturate(g.divide(g.subtract(d, start!), g.subtract(end!, start!)))
    const fade = g.multiply(g.multiply(t, t), g.subtract(3, g.multiply(t, 2)))
    const drawn = g.multiply(g.multiply(g.min(g.multiply(w, scale!), 1), ring), g.oneMinus(fade))
    const l = g.multiply(
      g.multiply(g.multiply(lambda!, cot), within),
      g.max(g.subtract(w, drawn), 0),
    )
    depth = g.add(depth, l)
    tint = g.add(tint, g.multiply(l, g.channel(c, 'a')))
    rough = g.add(rough, g.multiply(l, r!))
    colour = g.add(colour, g.multiply(l, g.channel(c, 'rgb')))
  })
  const inverse = g.divide(1, g.max(depth, DEPTH_LEAST))
  const cover = g.oneMinus(g.exp(g.multiply(depth, -1)))
  const laid = g.multiply(g.add(colour, g.multiply(tint, ground)), inverse)
  g.output('baseColor', g.lerp(ground, laid, cover))
  if (roughness) g.output('roughness', g.lerp(roughness, g.multiply(rough, inverse), cover))
  return g
}

/** The settings a world's foliage is read from (`grassDensityScale`), none in a stand-in. */
type Settings = NonNullable<ReturnType<typeof worldPartsOf>>['switches']['settings']

/**
 * THE GROUND COVER OF ONE TERRAIN (`TerrainState.cover`): the varieties of blades growing on it
 * (`entries`), the copy of the page's material it dresses its components in (`wear`), its graph
 * covered for them (`coverGraph`) and its parameters written at each image from the varieties as
 * they are now (`setVariety`), the main view's focal length (`TerrainState.focal`) and the world's
 * density. It hears the page's material: values written to its graph are written to the copy's in
 * place (`writeGraphValues`), any other change makes the copy again at the next image.
 */
class GroundCover implements TerrainCover {
  readonly entries: GrassBladesEntry[] = []
  /** The entries the worn copy's graph holds a slot for, in their order. */
  private slots: GrassBladesEntry[] = []
  private written: CoverValues[] = []
  private worn: Material | null = null
  private page: Material | null = null
  private stale = false
  private readonly stop: () => void
  private readonly scratch = createCoverValues()
  private readonly state: TerrainState
  private readonly settings: Settings | undefined

  constructor(state: TerrainState, settings: Settings | undefined, world: World) {
    this.state = state
    this.settings = settings
    this.stop = world.beforeFrame(() => this.frame())
  }

  private readonly heard = (values?: boolean) => {
    if (values && this.worn && this.page) writeGraphValues(this.worn, this.page)
    else this.stale = true
  }

  wear(material: Material) {
    this.let()
    const graph =
      this.entries.length && material.graph instanceof MaterialGraph
        ? coverGraph(
            material.graph,
            this.entries.map((entry) => entry.layer),
          )
        : undefined
    if (!graph) return material
    this.slots = [...this.entries]
    this.written = this.slots.map(() => createCoverValues())
    this.page = material
    material._listeners.subscribe(this.heard)
    this.worn = copyMaterial(material, (value) =>
      value === material.graph ? graph : ownCopy(value),
    )
    this.write(true)
    return this.worn
  }

  /** Lets go of the copy and of the page's material. */
  private let() {
    this.page?._listeners.unsubscribe(this.heard)
    this.worn?.dispose()
    this.page = this.worn = null
    this.slots = []
    this.stale = false
  }

  private frame() {
    if (this.stale) wearCover(this.state)
    this.write(false)
  }

  /** Each slot's values written to the copy's graph where they moved, or all of them (`all`). */
  private write(all: boolean) {
    const graph = this.worn?.graph,
      focal = this.state.focal
    if (!graph || !(focal > 0)) return
    const scale = this.settings?.get('grassDensityScale') ?? 1
    this.slots.forEach((entry, slot) => {
      const now = coverValues(entry.variety, focal, scale, this.scratch)
      const was = this.written[slot]!
      for (const part of ['colour', 'reach', 'grow'] as const)
        if (all || now[part].some((v, k) => v !== was[part][k])) {
          was[part] = [...now[part]] as Vec4
          graph.set(coverParameter(slot, part), was[part])
        }
    })
  }

  /** Stops following the images and lets go of the copy. */
  end() {
    this.stop()
    this.let()
  }
}

/** The varieties of blades `entries` laying their ground cover on the terrain `state` holds while
 *  they grow (`GroundCover`), its components dressed again; returns what lets them go, once — the
 *  last gone, the terrain wears the page's material again. */
export function holdGroundCover(
  world: World,
  state: TerrainState,
  settings: Settings | undefined,
  entries: readonly GrassBladesEntry[],
) {
  if (!entries.length) return () => {}
  const cover =
    state.cover instanceof GroundCover
      ? state.cover
      : (state.cover = new GroundCover(state, settings, world))
  appendAll(cover.entries, entries)
  wearCover(state)
  world.invalidate()
  let held = true
  return () => {
    if (!held) return
    held = false
    const all = cover.entries
    let kept = 0
    for (let k = 0; k < all.length; k++) if (!entries.includes(all[k]!)) all[kept++] = all[k]!
    all.length = kept
    if (!kept) {
      cover.end()
      if (state.cover === cover) state.cover = null
    }
    wearCover(state)
    world.invalidate()
  }
}
