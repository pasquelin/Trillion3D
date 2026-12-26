/**
 * THE WARM-UP OF THE WORLD'S HLOD ACTORS: a switch that draws an actor waits so many frames in a
 * row (`../../geometry/dag/worlds/worldFollow.ts`, `warmWith`), the actor's geometry asked
 * meanwhile, and its textures at the size it covers on screen, so that it does not first show its
 * root page and its atlas's tail — a blur — till the views' requests and the image's feedback,
 * which name only what they see, come back.
 *
 * A switch asks after each actor it is about to draw (`ActorWarmth.warming`): the actors in a cell
 * turning visible, the actor of a cell turning invisible. The first ask — or one after a frame
 * passed unasked — starts the actor's count at `HlodWarmup.frames` and takes the asking
 * cell's content bounds, carried by the pose of the chain's instance; each frame asked after
 * counts one down — a frame asked more than once counts once —, and the switch waits while the
 * count is not zero. A frame is the main view's image (`WebgpuViews.mainImages`): the other views
 * drawn in it count none. The actor stays warming, asked or not, till it is drawn or let go
 * (`ActorWarmth.release`, `../../geometry/dag/worlds/worldFollow.ts`).
 *
 * Each image (`warmWorldActors`), every actor warming whose bounds the drawn view's frustum meets
 * asks its geometry once no ask of its own runs — for as many updates of the streaming as its count
 * has left, `HlodWarmup.frames` as it starts; while it stands at zero, for one: the pages of its
 * first `PREFETCH_BUNDLES` bundles past its root page (`hlodWarmBundles.ts`), the coarsest, ahead
 * of the views' requests, the nearer the switch the higher
 * (`../../geometry/residency/pageRequests.ts`, `prefetch`) —, and the textures of each
 * material its clusters wear at the pixels its bounds cover (`hlodWarmView.ts`) — the diameter of
 * the sphere around them over their distance, at the view's scale, twice — times `textureScale`,
 * `textureClamp` texels at most, a texture several ask at the most of theirs, beside the feedback
 * (`../../materials/virtual/streamer/streamer.ts`, `warm`). Every view drawn is an image of its
 * own, its uniforms and its size the runtime's while it is drawn: each asks at the size it sees.
 * Those asks hold nothing: the count alone holds the switch.
 *
 * The settings are the session's (`HLOD_WARMUP_SETTINGS`), read each frame: off (`hlodWarmup`
 * false), of no frame, or asking neither the geometry nor the textures, no switch waits and the
 * actors warming are let go; the initial load waits on none either (`WorldCells.firstImageShown`).
 */
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { ActorWarmth } from '../../geometry/dag/worlds/worldWarm.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import { forEachMaterialTexture } from '../../materials/classes/materialTextures.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { placementWorld } from '../../placement/rows/rows.ts'
import { BOX_VALUES, boxTransform } from '../../../../math/src/geometry/box.ts'
import {
  resolveHlodWarmup,
  type HlodWarmup,
} from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { firstBundles } from './hlodWarmBundles.ts'
import { createViewPixels } from './hlodWarmView.ts'
import { CELL_CLUSTER } from '../../../../sdk-core/src/manifest/worldRootsCell.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'

/** A map of an actor's material: its atlas and its texture, its slot there read as it stands. */
type ActorMap = { kind: 'color' | 'data'; texture: Texture }

/** An actor warming: the frames its switch still waits, the frame it was last asked at, the
 *  bounds its geometry and textures are asked by, in the world, and the last ask of its geometry —
 *  spent once its `left` is 0. */
type Warming = {
  left: number
  askedAt: number
  bounds: Float64Array
  ask: { readonly left: number } | undefined
}

/** A runtime's warm-up: what its cut's world cells ask (`warmth`), and each image's asks for the
 *  geometry and the textures of the actors warming (`ask`). */
type WarmUp = { warmth: ActorWarmth; ask(): void }

/** Per runtime, the warm-up its cut's world cells wait on. */
const warmUps = new WeakMap<object, WarmUp>()

/** Per runtime, the object its session's warm-up settings are read into. */
const read = new WeakMap<object, HlodWarmup>()
/** The warm-up settings of `rt`'s session as they stand (`EngineContext`), read by their resolvers
 *  (`resolveHlodWarmup`) into the runtime's one object: no reading allocates. */
export function settingsOf(rt: WebgpuPagesRuntime) {
  let settings = read.get(rt)
  if (!settings) read.set(rt, (settings = {} as HlodWarmup))
  return resolveHlodWarmup(rt.context, settings)
}

type Hold = NonNullable<WebgpuPagesRuntime['context']['worldRoots']>
type Dag = NonNullable<Hold['dag']>

/** The word `at` (`CELL_CLUSTER`) of each cluster of cell `cell`'s actor, by its rank. */
function clusterWords(dag: Dag, cell: number, at: number) {
  const { count, words } = dag.recordsOf(cell).clusters
  return Array.from({ length: count }, (_, rank) => words[CELL_CLUSTER.words * rank + at])
}

/** What `make` reads of a cell's records, kept from the cell's first ask on — with the records of
 *  its head alone, where these come and go (`WorldDag.headIn`) —; `none` while they are out: there is
 *  nothing to warm. */
function byCell<T>(dag: Dag, none: T, make: (cell: number) => T) {
  const held = new Map<number, T>(),
    ofHead = new WeakMap<ReturnType<Dag['recordsOf']>, T>()
  return (cell: number) => {
    if (!dag.headIn) return entryOf(held, cell, () => make(cell))
    return dag.headIn(cell) ? entryOf(ofHead, dag.recordsOf(cell), () => make(cell)) : none
  }
}

const NO_MATERIAL: ReadonlySet<number> = new Set()
/** @internal Each cell's actor materials, by rank: the materials its clusters wear (`byCell`). */
export const createMaterialsOf = (dag: Dag) =>
  byCell(dag, NO_MATERIAL, (cell) => new Set(clusterWords(dag, cell, CELL_CLUSTER.material)))

/** @internal The textures a surface wears and the atlas each is read through: the one census of the engine (`forEachMaterialTexture`), the sheen colour among the colours. */
export function actorMaps(surface: PageSurface): readonly ActorMap[] {
  const found: ActorMap[] = []
  forEachMaterialTexture(surface, (texture, kind) => void found.push({ kind, texture }))
  return found
}

/** Each material's maps, read once its surface is worn. */
function createMaps(hold: Hold) {
  const mapsOf = new Map<number, readonly ActorMap[]>()
  return (material: number): readonly ActorMap[] => {
    const known = mapsOf.get(material)
    if (known) return known
    const surface = hold.surfaces[material] as unknown as PageSurface | undefined
    if (!surface) return NO_MAPS
    const found = actorMaps(surface)
    mapsOf.set(material, found)
    return found
  }
}

/** Cell `cell`'s content bounds as instance `instance`'s pose carries them, into `out`. */
function contentOf(hold: Hold, instance: number, cell: number, out: Float64Array) {
  const { content } = hold.table.chain,
    rows = hold.pose,
    at = BOX_VALUES * cell
  if (rows && instance < rows.capacity)
    boxTransform(out, 0, content, at, placementWorld(rows, instance).elements)
  else out.set(content.subarray(at, at + BOX_VALUES))
}

/** What its cut's world cells ask: the actors warming, by cell slot (instance by instance, `cells`
 *  slots each), and the switch's answer for each. */
function createWarmth(
  rt: WebgpuPagesRuntime,
  hold: Hold,
  cells: number,
  actors: Map<number, Warming>,
): ActorWarmth {
  return {
    warming(instance, actor, cell) {
      const slot = instance * cells + actor,
        frame = rt.views.mainImages
      let state = actors.get(slot)
      if (!state || state.askedAt + 1 < frame) {
        state ??= { left: 0, askedAt: frame, bounds: new Float64Array(BOX_VALUES), ask: undefined }
        state.left = settingsOf(rt).frames
        contentOf(hold, instance, cell, state.bounds)
        actors.set(slot, state)
      } else if (state.askedAt < frame && state.left > 0) state.left--
      state.askedAt = frame
      return state.left > 0
    },
    release(instance, actor) {
      actors.delete(instance * cells + actor)
    },
  }
}

const NO_RANKS: readonly number[] = []
/** @internal The ranks of a cell's actor its warm-up asks: those of its first bundles past its root page
 *  (`firstBundles`) — the coarsest: the bundles lie coarsest first — (`byCell`). */
export const createPrefetchOf = (dag: Dag) =>
  byCell(dag, NO_RANKS, (cell) => {
    const bundles = clusterWords(dag, cell, CELL_CLUSTER.bundle),
      roots = new Set(dag.recordsOf(cell).roots)
    const streamed = bundles
      .flatMap((bundle, rank) => (roots.has(bundle) ? [] : [rank]))
      .sort((a, b) => bundles[a] - bundles[b])
    return firstBundles(streamed, (rank) => bundles[rank]).ranks
  })

/** The actor of cell slot `slot`, in view, warming as `state` stands, asks its geometry once no
 *  ask of its own runs: for as many updates as its count has left, one while it stands at zero — a
 *  count past the updates an ask lasts at most asked again as each is spent. */
function createPrefetch(
  rt: WebgpuPagesRuntime,
  cells: number,
  prefetchOf: (cell: number) => readonly number[],
) {
  return (slot: number, state: Warming) => {
    const world = rt.run.gpuSelection?.world
    if (!world || (state.ask?.left ?? 0) > 0) return
    const ranks = prefetchOf(slot % cells),
      base = world.actorBase(slot)
    if (!ranks.length || base < 0) return
    state.ask = rt.services.residency.prefetch(
      ranks.map((rank) => base + rank),
      Math.max(state.left, 1),
    )
  }
}

/**
 * The warm-up of `rt`'s world's actors under its session's settings (`settingsOf`): whether the
 * actor of HLOD cell `actor` of instance `instance`, asked by cell `cell`'s switch, still waits a
 * frame (`warmth`); and each image, the geometry and the textures of the actors warming in view
 * asked (`ask`).
 */
function createWarmUp(rt: WebgpuPagesRuntime): WarmUp {
  const hold = rt.context.worldRoots!,
    dag = hold.dag!,
    cells = dag.chain.parent.length
  const materialsOf = createMaterialsOf(dag),
    maps = createMaps(hold),
    actors = new Map<number, Warming>(),
    warmth = createWarmth(rt, hold, cells, actors),
    prefetch = createPrefetch(rt, cells, createPrefetchOf(dag)),
    { seeView, pixelsOf } = createViewPixels(rt),
    sizes = new Map<number, number>()
  /** Each image: every actor warming in view asks its geometry, and every map of each material
   *  those in view wear is asked at the most pixels any of them asks of it. */
  const ask = () => {
    const frame = rt.run.frame,
      streamer = rt.vis.textures,
      settings = settingsOf(rt)
    if (sizes.size) sizes.clear()
    if (actors.size) seeView()
    for (const [slot, state] of actors) {
      const seen = pixelsOf(state.bounds)
      if (!(seen > 0)) continue
      // Its geometry, when the warm-up asks it (`HlodWarmup.geometry`).
      if (settings.geometry) prefetch(slot, state)
      if (!settings.textures) continue
      const pixels = Math.min(seen * settings.textureScale, settings.textureClamp)
      for (const material of materialsOf(slot % cells))
        sizes.set(material, Math.max(sizes.get(material) ?? 0, pixels))
    }
    if (!streamer) return
    for (const [material, pixels] of sizes)
      for (const { kind, texture } of maps(material)) {
        const slot = (kind === 'color' ? rt.vis.mapLayer : rt.vis.dataLayer).get(texture)
        if (slot !== undefined) streamer.warm(kind, slot, pixels, frame)
      }
  }
  return { warmth, ask }
}

/** A material with no surface yet: no map to ask. */
const NO_MAPS: readonly ActorMap[] = []

/** `rt`'s cut's switches that draw a world HLOD actor wait on its warm-up as the session's
 *  settings stand this frame (`HlodWarmup`), the geometry and the textures of the actors warming
 *  asked; none while it is off, of no frame or asking nothing — the actors warming let go —, or
 *  for a cut that follows no world HLOD. */
export function warmWorldActors(rt: WebgpuPagesRuntime) {
  const world = rt.run.gpuSelection?.world
  if (!world || !rt.context.worldRoots?.dag) return
  const { enabled, frames, geometry, textures } = settingsOf(rt)
  if (!enabled || frames === 0 || !(geometry || textures)) {
    warmUps.delete(rt)
    return world.warmWith(undefined)
  }
  let warmUp = warmUps.get(rt)
  if (!warmUp) warmUps.set(rt, (warmUp = createWarmUp(rt)))
  world.warmWith(warmUp.warmth)
  warmUp.ask()
}
