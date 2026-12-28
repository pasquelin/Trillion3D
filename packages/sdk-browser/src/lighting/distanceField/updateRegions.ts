import {
  clampCameraOffset,
  clipmapExtent,
  clipmapMipResolution,
  pageTableClipmapResolution,
  updatesThisFrame,
  WORLD_FIELD_MAX_CLIPMAPS,
} from '../../../../sdk-core/src/lighting/worldField.ts'
import type { WorldFieldSettings } from '../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import type { RefinedCopies } from './objectTakes.ts'
import { CACHE_FULL, CACHE_STATIC, type ModifiedBoxes } from './objectTracker.ts'
import { cellMarker, MOST_COPIES, takeCells, type MarkedCells } from './refinedCells.ts'
import {
  holdBox,
  keepReaching,
  MAX_PARTIAL_REGIONS,
  mipBoxOf,
  pageSizeOf,
  placeAt,
  placedAt,
  reachingRegions,
  reaches,
  slabBound,
  wholeBound,
  type Placed,
  type UpdateBound,
  type Vec3,
} from './regionBounds.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

/**
 * WHERE EACH CLIPMAP LIES AND WHAT OF IT TO COMPOSITE AGAIN, frame by frame: the part of the world field that lives on the host.
 *
 * A clipmap is a cube centred on the camera, snapped to a whole page; as the camera moves it
 * scrolls — its contents are not moved, only addressed with an offset, and the slab the camera
 * uncovered is composited — and a placement that changed names the region it changed. A mesh that
 * took a mip changes the shape of its copies, composited again a few cells a frame (`refinedCells.ts`). A clipmap is composited whole
 * when it has never been, when the settings or the scene changed under it, on request, and when
 * too many regions changed; the page tables and the free list begin again only on a frame that
 * composites every clipmap whole (`forcedFrame`), never under one composited whole at its turn,
 * whose every page is decided again in place. Which clipmaps follow the camera in a frame follows
 * `updateFrequency`; the regions the placements named are composited at once in every clipmap they
 * reach, where it stands, whatever its turn (`planHeld`): a ray leaving a moving placement never
 * meets the place it left. With the static meshes cached apart, the movable clipmap inherits the
 * regions of the static one. A clipmap holds at most `MAX_PARTIAL_REGIONS` regions between its
 * updates (`holdRegions`): a frame that moves a forest costs it a bounded walk, however many
 * placements moved. An update that leaves the clipmap where it stood propagates its coarse mip only
 * over the voxels its regions can change (`mipBoxOf`).
 */

/** The frames a clipmap's phase counts. */
const MAX_UPDATE_INDEX = 128

/** Why a clipmap is composited whole, for the labels of its passes. */
type FullReason = '' | 'TooManyUpdateBounds' | 'RecacheForStreaming'

/** One clipmap of one cache in one frame. */
export interface ClipmapPlan {
  readonly index: number
  /** The centre, centimetres, and the half-side. */
  center: Vec3
  extent: number
  /** The scroll that addresses its contents, centimetres. */
  scroll: Vec3
  updates: UpdateBound[]
  reason: FullReason
  /** In the cache that propagates the coarse mip (the movable one, or the full one), the box of the
   *  mip its update propagates, in voxels of the mip, the first then the end on each axis
   *  (`mipBoxOf`): none for the whole mip. */
  mipBox: number[] | undefined
}

/** What a clipmap remembers between frames. */
interface ClipmapMemory {
  fullOrigin: Vec3
  lastOrigin: Vec3
  extent: number
  separately: boolean
  token: unknown
  /** The regions changed since this clipmap last updated, per cache. */
  modified: [number[], number[]]
  /** The cells that hold a copy whose mesh took a mip, not composited since (`refinedCells.ts`). */
  refined: MarkedCells
  /** Whether this frame composites it whole whatever its turn. */
  forced: boolean
  /** The mip factor its coarse mip was last propagated at; 0 before. */
  mipFactor: number
}

/** The state kept from frame to frame. */
export function createRegionState() {
  return {
    updateIndex: 0,
    updateFrame: 0,
    firstFrame: true,
    initialized: false,
    pendingReset: false,
    forcedOnce: false,
    updatedThisFrame: false,
    /** Whether a clipmap holds cells to composite again (`ClipmapMemory.refined`). */
    refining: false,
    cameraOffset: [0, 0, 0] as Vec3,
    previousOrigin: undefined as Vec3 | undefined,
    clipmaps: Array.from({ length: WORLD_FIELD_MAX_CLIPMAPS }, (): ClipmapMemory => ({
      fullOrigin: [0, 0, 0],
      lastOrigin: [0, 0, 0],
      extent: 0,
      separately: true,
      token: undefined,
      modified: [[], []],
      refined: new Map(),
      forced: false,
      mipFactor: 0,
    })),
  }
}
export type RegionState = ReturnType<typeof createRegionState>

/** What a frame's planning reads. */
export interface RegionInputs {
  readonly settings: WorldFieldSettings
  readonly clipmaps: number
  /** The camera, centimetres. */
  readonly origin: Vec3
  readonly frame: number
  /** Seconds since the frame before. */
  readonly delta: number
  /** The regions changed since the last frame, per cache. */
  readonly modified: ModifiedBoxes
  /** The camera's world matrix. */
  readonly view: ArrayLike<number>
  /** Whether every marked cell is composited again at once, as a barrier asks (`MeshFieldFrame.barrier`). */
  readonly barrier?: boolean
  /** The copies whose mesh took a mip, its first among them where its field just landed; none where none did. */
  readonly refined?: RefinedCopies
  /** A token that changes when the scene's meshes or their fields were remade. */
  readonly token: unknown
  /** Whether a buffer the field shares was made anew: every clipmap is composited whole. */
  readonly reallocated: boolean
}

/** What a frame's planning decided: the plans of the clipmaps of each cache. */
export interface RegionPlan {
  readonly caches: [ClipmapPlan[], ClipmapPlan[]]
  /** Whether the page tables and the free list begin again before the update. */
  readonly reset: boolean
}

/** The camera's offset by its velocity, taken forward one frame: the fast camera mode alone keeps one. */
function moveCameraOffset(state: RegionState, input: RegionInputs) {
  const { settings, origin, clipmaps } = input
  if (!settings.worldFieldFastCameraMode || !state.previousOrigin || clipmaps === 0)
    return void (state.cameraOffset = [0, 0, 0])
  const decay = Math.pow(settings.worldFieldCameraVelocityDecay, input.delta)
  const moved = state.cameraOffset.map((o, k) => o * decay + origin[k] - state.previousOrigin![k])
  state.cameraOffset = [...clampCameraOffset(moved as Vec3, settings, clipmaps - 1)] as Vec3
}

/** The camera's place for clipmap `index`: its position moved ahead by the velocity offset. */
const originOf = (state: RegionState, input: RegionInputs, index: number) =>
  clampCameraOffset(state.cameraOffset, input.settings, index).map(
    (o, k) => o + input.origin[k],
  ) as Vec3

/** What one cache of one clipmap is planned from. */
interface CacheCase {
  readonly cache: number
  readonly where: Placed
  readonly plan: ClipmapPlan
  /** The plan of the static cache, which the movable one inherits the regions of. */
  readonly inherited?: ClipmapPlan
}

/** Fills the plan of one cache of a clipmap that updates with the regions to composite again. */
function planCache(input: RegionInputs, memory: ClipmapMemory, c: CacheCase) {
  const { settings } = input
  const { where, plan } = c
  const partial = settings.worldFieldPartialUpdates && !memory.forced
  const own = reachingRegions(
    memory.modified[c.cache],
    [...where.min, ...where.max],
    where.influence,
  )
  plan.updates = own
  if (partial && c.inherited) appendAll(plan.updates, c.inherited.updates)
  else if (partial) {
    const move = where.pages.map((p, k) => p - memory.lastOrigin[k]) as Vec3
    for (let axis = 0; axis < 3; axis++) {
      const slab = slabBound(move, where.min, where.max, where.pageSize, axis)
      if (slab) plan.updates.push(slab)
    }
  }
  const everything = [wholeBound(where.snapped, where.extent)]
  const take = (reason: ClipmapPlan['reason']) => (
    (plan.updates = everything),
    (plan.reason = reason)
  )
  if (!partial || own.length >= MAX_PARTIAL_REGIONS) take('TooManyUpdateBounds')
  if (settings.worldFieldForceRecacheOnStreaming) take('RecacheForStreaming')
  memory.modified[c.cache] = []
}

/** The plans one clipmap adds to each cache that is kept. */
function openPlans(
  first: number,
  index: number,
  extent: number,
  plans: [ClipmapPlan[], ClipmapPlan[]],
) {
  const own: ClipmapPlan[] = []
  for (let cache = first; cache <= CACHE_FULL; cache++) {
    own[cache] = {
      index,
      center: [0, 0, 0],
      extent,
      scroll: [0, 0, 0],
      updates: [],
      reason: '',
      mipBox: undefined,
    }
    plans[cache].push(own[cache])
  }
  return own
}

/** The box of the coarse mip `plan`'s update propagates (`ClipmapPlan.mipBox`), the clipmap at
 *  `where`: the voxels its regions can change (`mipBoxOf`) where it stands `still` — where it stood
 *  when its mip was last propagated, at the same factor — and is not composited whole; else the whole
 *  mip, whose every voxel then stands for another place or holds another range. None to propagate
 *  for a plan that composites nothing. */
function planMip(
  settings: WorldFieldSettings,
  memory: ClipmapMemory,
  plan: ClipmapPlan,
  where: Placed,
  still: boolean,
) {
  if (!plan.updates.length) return
  const factor = settings.worldFieldMipFactor
  const part = still && !plan.reason && memory.mipFactor === factor
  plan.mipBox = part ? mipBoxOf(plan.updates, where, clipmapMipResolution(settings)) : undefined
  memory.mipFactor = factor
}

/** Off its turn, the regions the placements named since the clipmap last updated, composited at once
 *  where it stands (`last`), its step after the camera alone left for its turn: a ray that leaves a
 *  moving placement never meets the place it left, nor one that starts moving the place it stood
 *  still at, however long the clipmap's turn. The movable clipmap inherits the static one's regions
 *  as at a turn; it takes none of them without them all, so the static ones wait for the turn where
 *  together they make `MAX_PARTIAL_REGIONS`, and the movable ones too where they alone do: the turn
 *  composites it whole. All wait under the settings that composite whole at each turn, or for a mip
 *  factor its mip was not propagated at. */
function planHeld(
  settings: WorldFieldSettings,
  memory: ClipmapMemory,
  own: ClipmapPlan[],
  last: Placed,
) {
  if (
    !settings.worldFieldPartialUpdates ||
    settings.worldFieldForceRecacheOnStreaming ||
    memory.mipFactor !== settings.worldFieldMipFactor
  )
    return
  const box = [...last.min, ...last.max]
  const full = reachingRegions(memory.modified[CACHE_FULL], box, last.influence)
  if (full.length >= MAX_PARTIAL_REGIONS) return
  memory.modified[CACHE_FULL] = []
  const held = memory.modified[CACHE_STATIC]
  if (own[CACHE_STATIC] && held.length) {
    const statics = reachingRegions(held, box, last.influence)
    if (full.length + statics.length < MAX_PARTIAL_REGIONS) {
      own[CACHE_STATIC].updates = statics
      appendAll(full, statics)
      memory.modified[CACHE_STATIC] = []
    }
  }
  own[CACHE_FULL].updates = full
  planMip(settings, memory, own[CACHE_FULL], last, true)
}

/** The regions named since the last frame join those `memory` holds, in the full cache alone where
 *  the static meshes are not kept apart: at most `MAX_PARTIAL_REGIONS` in each, past which the
 *  clipmap is composited whole anyway. A list that fills keeps only the regions within reach of
 *  `last`, where the clipmap was last composited, whose contents it holds — another is out of reach
 *  wherever it stands next, or in the slab its move uncovers, composited anyway (`slabBound`) — and
 *  takes only such regions until the frame is over; what still does not fit grows its last region
 *  (`holdBox`). */
function holdRegions(
  memory: ClipmapMemory,
  modified: ModifiedBoxes,
  separately: boolean,
  last: Placed,
) {
  const box = [...last.min, ...last.max]
  for (let cache = 0; cache < modified.length; cache++) {
    const boxes = modified[cache]
    const held = memory.modified[separately ? cache : CACHE_FULL]
    let culled = false
    for (let at = 0; at < boxes.length; at += 6) {
      if (!culled && held.length >= MAX_PARTIAL_REGIONS * 6) {
        keepReaching(held, box, last.influence)
        culled = true
      }
      if (!culled || reaches(boxes, at, box, last.influence))
        holdBox(held, MAX_PARTIAL_REGIONS, boxes, at)
    }
  }
}

/** Marks in each clipmap, where it stands, the copies whose mesh took a mip, and holds the regions of the cells the frame
 *  composites again (`refinedCells.ts`), with the static ones where those are kept apart: the movable clipmap inherits them. */
function refineRegions(state: RegionState, input: RegionInputs) {
  const { settings, clipmaps, refined, view } = input
  if (!refined && !state.refining) return
  const cache = settings.worldFieldCacheMostlyStaticSeparately ? CACHE_STATIC : CACHE_FULL
  const held = state.clipmaps.slice(0, clipmaps)
  const places = held.map(({ lastOrigin }, index) => placedAt(settings, index, lastOrigin))
  const marks = held.map(({ refined }, index) =>
    cellMarker(refined, settings, places[index], index),
  )
  refined?.((copy) => marks.forEach((mark) => mark(copy)))
  let left = input.barrier ? Infinity : MOST_COPIES
  for (const ahead of [true, false])
    held.forEach(({ refined, modified }, index) => {
      left = takeCells(refined, places[index], modified[cache], left, view, ahead)
    })
  state.refining = held.some(({ refined }) => refined.size)
}

const samePages = (a: Vec3, b: Vec3) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2]

/** Plans clipmap `index` at its turn, or on a frame that composites it whole whatever its turn: where
 *  the camera puts it, the slab its step uncovered and the regions held since it last updated, in
 *  every cache, its coarse mip over what they change. */
function planTurn(state: RegionState, input: RegionInputs, index: number, own: ClipmapPlan[]) {
  const { settings } = input
  const memory = state.clipmaps[index]
  const separately = settings.worldFieldCacheMostlyStaticSeparately
  const where = placeAt(settings, index, originOf(state, input, index))
  const still = !memory.forced && samePages(where.pages, memory.lastOrigin)
  // Composited whole, every page of it is decided again wherever the table addresses it.
  if (!settings.worldFieldPartialUpdates || memory.forced) memory.fullOrigin = where.pages
  if (memory.forced) {
    state.initialized = true
    state.pendingReset = true
    memory.token = input.token
    memory.refined.clear()
  }
  for (let cache = separately ? CACHE_STATIC : CACHE_FULL; cache <= CACHE_FULL; cache++)
    planCache(input, memory, {
      cache,
      where,
      plan: own[cache],
      inherited: separately && cache === CACHE_FULL ? own[CACHE_STATIC] : undefined,
    })
  planMip(settings, memory, own[CACHE_FULL], where, still)
  memory.lastOrigin = where.pages
}

/** Whether this frame composites every clipmap whole and begins the page tables and the free list
 *  again: a buffer made anew, the first frame, a request, or a clipmap whose size, caches or scene
 *  changed. One clipmap that asks it makes them all: the tables begin again for all, and a clipmap
 *  left out — one whose extent another exponent kept — would read none of its pages until composited
 *  whole. */
function forcedFrame(state: RegionState, input: RegionInputs) {
  const { settings } = input
  if (
    input.reallocated ||
    !state.initialized ||
    settings.worldFieldForceFullUpdate ||
    state.forcedOnce
  )
    return true
  const separately = settings.worldFieldCacheMostlyStaticSeparately
  for (let index = 0; index < input.clipmaps; index++) {
    const memory = state.clipmaps[index]
    if (
      memory.extent !== clipmapExtent(settings, index) ||
      memory.separately !== separately ||
      memory.token !== input.token
    )
      return true
  }
  return false
}

/** Plans clipmap `index` in every cache: its step after the camera at its turn, the regions the
 *  placements named at once, its place always; every clipmap whole on a `forced` frame. */
function planClipmap(
  state: RegionState,
  input: RegionInputs,
  index: number,
  plans: [ClipmapPlan[], ClipmapPlan[]],
  forced: boolean,
) {
  const { settings } = input
  const memory = state.clipmaps[index]
  const separately = settings.worldFieldCacheMostlyStaticSeparately
  const first = separately ? CACHE_STATIC : CACHE_FULL
  const extent = clipmapExtent(settings, index)
  // Most frames name none: no call, and no place made for each clipmap.
  if (input.modified[0].length || input.modified[1].length)
    holdRegions(memory, input.modified, separately, placedAt(settings, index, memory.lastOrigin))
  memory.forced = forced
  const own = openPlans(first, index, extent, plans)
  const turn =
    settings.worldFieldUpdate &&
    updatesThisFrame(settings, index, input.clipmaps, state.updateIndex)
  if (!state.updatedThisFrame) {
    if (turn || memory.forced) planTurn(state, input, index, own)
    // Most frames change nothing: no place made for each clipmap.
    else if (
      settings.worldFieldUpdate &&
      ((separately && memory.modified[CACHE_STATIC].length) || memory.modified[CACHE_FULL].length)
    )
      planHeld(settings, memory, own, placedAt(settings, index, memory.lastOrigin))
  }
  const pageSize = pageSizeOf(settings, index)
  const pages = pageTableClipmapResolution(settings)
  for (let cache = first; cache <= CACHE_FULL; cache++) {
    own[cache].center = memory.lastOrigin.map((p) => p * pageSize) as Vec3
    own[cache].scroll = memory.lastOrigin.map(
      (p, k) => ((p - memory.fullOrigin[k]) % pages) * pageSize,
    ) as Vec3
  }
  memory.extent = extent
  memory.separately = separately
}

/** The clipmaps' plans for a frame, and the state moved on. */
export function planRegions(state: RegionState, input: RegionInputs): RegionPlan {
  state.updatedThisFrame = !state.firstFrame && state.updateFrame === input.frame
  if (!state.updatedThisFrame) {
    state.updateIndex = state.updateIndex + 1 > MAX_UPDATE_INDEX ? 0 : state.updateIndex + 1
    moveCameraOffset(state, input)
  }
  const plans: [ClipmapPlan[], ClipmapPlan[]] = [[], []]
  const forced = forcedFrame(state, input)
  refineRegions(state, input)
  for (let index = 0; index < input.clipmaps; index++)
    planClipmap(state, input, index, plans, forced)
  state.forcedOnce = false
  state.previousOrigin = [...input.origin]
  return { caches: plans, reset: state.pendingReset }
}

/** The frame was planned: the first frame is over, and the page tables begin again no more once
 *  the update that did it was encoded. */
export function endFrame(state: RegionState, frame: number, encoded: boolean) {
  state.firstFrame = false
  state.updateFrame = frame
  if (encoded) state.pendingReset = false
}
