import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { FrameBudget } from '../../geometry/integration/frameBudget.ts'
import { markInternal } from '../../../../sdk-core/src/world/object/internalNode.ts'
import { componentRank } from './grid.ts'
import {
  dropLevel,
  followCover,
  holdComponent,
  measureWritten,
  type HeldComponent,
} from './component.ts'
import { holdsAt } from './streaming.ts'
import { BOX, COLLISION, LOADED, levelFor, runBuilds } from './builds.ts'
import { drawEdges, edgesMoved, settle, wearLevel } from './switching.ts'
import { tellStreaming, type TerrainState, type TerrainView } from './state.ts'

/** What streams a terrain (`terrainCode.ts`): the views' eyes while the camera is a streaming
 *  source (`views`, `worldStreamingCameraSource`), and the shapes of the page's sources that ask
 *  the cells activated (`world.partition()`, `addSource`), `count` of them, `SOURCE_VALUES` numbers
 *  each: the shape's world centre `x y z`, then the scale of the terrain's loading range its
 *  radius takes, `NaN` when it takes none, and its radius in metres then. */
export type TerrainSources = { views: boolean; points: ArrayLike<number>; count: number }

/** The numbers of a page's source shape in `TerrainSources.points`. */
export const SOURCE_VALUES = 5

const inverse = new Matrix4(),
  point = new Float64Array(3)

/** The world point `(x, y, z)` into `out` at `o`, in the terrain's local frame (`inverse` its
 *  world's inverse). */
function toLocal(x: number, y: number, z: number, out: Float64Array, o: number) {
  const e = inverse.elements
  out[o] = e[0] * x + e[4] * y + e[8] * z + e[12]
  out[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]
  out[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]
}

/** Whether the views moved since the levels were last chosen — one came or went, its local eye,
 *  its scale or its kind changed —, each written into `state.views`: O(views), nothing allocated
 *  but a longer list when more come. */
function viewsMoved(state: TerrainState, views: readonly TerrainView[]) {
  const count = views.length
  let moved = count !== state.viewCount
  if (state.views.length < 5 * count) state.views = new Float64Array(5 * count)
  state.viewCount = count
  const seen = state.views
  for (let v = 0, o = 0; v < count; v++, o += 5) {
    const view = views[v],
      perspective = view.perspective ? 1 : 0
    toLocal(view.eye[0], view.eye[1], view.eye[2], point, 0)
    if (
      seen[o] !== perspective ||
      seen[o + 1] !== view.scale ||
      seen[o + 2] !== point[0] ||
      seen[o + 3] !== point[1] ||
      seen[o + 4] !== point[2]
    )
      moved = true
    seen[o] = perspective
    seen[o + 1] = view.scale
    seen.set(point, o + 2)
  }
  return moved
}

/** Component `rank` held now, nothing of it built yet: its load is built over the next frames
 *  (`builds.ts`), its collision first. */
function load(state: TerrainState, x: number, z: number, rank: number) {
  const mesh = markInternal(new Mesh(undefined, state.worn))
  mesh.name = `terrain component ${x},${z}`
  const from = state.collision ? COLLISION : BOX
  state.held[rank] = holdComponent(state.data, x, z, mesh, state.worn, from)
  state.held.revision++
}

/** Component `held` let go: its meshes leave, its resources with them, its neighbours' sides drawn
 *  at their own; told when it was drawn. */
export function unload(state: TerrainState, held: HeldComponent) {
  const told = held.level >= 0
  held.mesh.removeFromParent()
  held.collider?.removeFromParent()
  for (let level = 0; level < held.kept.length; level++) dropLevel(held, level)
  state.held[componentRank(state.data.grid, held.x, held.z)] = undefined
  held.level = -1
  state.held.revision++
  edgesMoved(state, held)
  if (told) tellStreaming(state, { x: held.x, z: held.z, loaded: false })
}

/** `sources[o]` and the next two set to `(x, z)` and its reach; whether they moved. */
function keep(sources: Float64Array, o: number, x: number, z: number, reach: number) {
  const moved = sources[o] !== x || sources[o + 1] !== z || sources[o + 2] !== reach
  sources[o] = x
  sources[o + 1] = z
  sources[o + 2] = reach
  return moved
}

/** Whether the streaming sources moved since the last frame — one came, went, stepped or reaches
 *  farther or nearer —, written into `state.sources`: the views' eyes first while they stream,
 *  each reaching the loading range, then the page's sources' shapes (`TerrainSources`), each its
 *  range's scale of it or its own radius: O(sources), nothing allocated but a longer list when
 *  more come. */
function sourcesMoved(state: TerrainState, extra: TerrainSources) {
  const { views, loadingRange } = state,
    viewCount = extra.views ? state.viewCount : 0,
    count = viewCount + extra.count
  let moved = count !== state.sourceCount
  if (state.sources.length < 3 * count) state.sources = new Float64Array(3 * count)
  state.sourceCount = count
  const sources = state.sources,
    points = extra.points
  for (let v = 0; v < viewCount; v++)
    moved = keep(sources, 3 * v, views[5 * v + 2], views[5 * v + 4], loadingRange) || moved
  for (let s = 0, o = 3 * viewCount; s < extra.count; s++, o += 3) {
    const at = SOURCE_VALUES * s,
      scale = points[at + 3]
    toLocal(points[at], points[at + 1], points[at + 2], point, 0)
    const reach = Number.isNaN(scale) ? points[at + 4] : loadingRange * scale
    moved = keep(sources, o, point[0], point[2], reach) || moved
  }
  return moved
}

const box = new Float64Array(6)

/** Loads and lets go of components by the sources (`streaming.ts`), each by its box once its load
 *  measured it, by its place on the grid before: every present one with an infinite range. */
function stream(state: TerrainState) {
  const { grid, present } = state.data
  const { quad, grain } = grid
  for (let z = 0, rank = 0; z < grid.componentsZ; z++)
    for (let x = 0; x < grid.componentsX; x++, rank++) {
      const held = state.held[rank]
      box[0] = x * grain * quad
      box[2] = z * grain * quad
      box[3] = box[0] + grain * quad
      box[5] = box[2] + grain * quad
      const boxed = held && held.loaded > BOX ? held.box : box
      const wanted =
        present[rank] === 1 &&
        holdsAt(boxed, 0, state.sources, state.sourceCount, state.loadingRange, !!held)
      if (wanted && !held) load(state, x, z, rank)
      else if (!wanted && held) unload(state, held)
    }
}

/** Each loaded component's level for the views (`levelFor`): hand-overs waited for, a moved one
 *  measured again; `pending` set while one waits on its hand-over. */
function chooseLevels(state: TerrainState) {
  for (const held of state.held) {
    if (!held || held.loaded < LOADED) continue
    if (!settle(state, held)) {
      state.pending = true
      continue
    }
    measureWritten(state.data, held)
    held.target = levelFor(state, held)
  }
}

/** Each loaded component not waiting on a hand-over wears the level the views ask once it is
 *  built; one drawing nothing yet wears its coarsest meanwhile. */
function wearTargets(state: TerrainState) {
  const coarsest = state.data.grid.levels - 1
  for (const held of state.held) {
    if (!held || held.loaded < LOADED || held.previous >= 0) continue
    const level = held.kept[held.target]
      ? held.target
      : held.level < 0 && held.kept[coarsest]
        ? coarsest
        : held.level
    if (level !== held.level) wearLevel(state, held, level)
  }
}

/**
 * A terrain's frame: the eyes of the views it is drawn in (`views`, the main one first) and the
 * world's streaming sources (`extra`: the views' eyes while the camera streams, the page's own
 * sources' points) brought into its frame; while none of them nor anything written moved since the
 * last frame and no build waits, nothing is done (O(views + sources), nothing allocated). Else the
 * components are streamed by every source, their levels chosen for the views, what they wait on
 * built while `budget` lasts (`builds.ts`), the levels built worn, their sides drawn again where a
 * level moved: O(components · views) and the builds' pieces.
 */
export function terrainFrame(
  state: TerrainState,
  views: readonly TerrainView[],
  extra: TerrainSources,
  budget: FrameBudget,
) {
  followCover(state)
  state.root.updateWorldMatrix(true, false)
  inverse.copy(state.root.matrixWorld).invert()
  const looked = viewsMoved(state, views),
    sourced = sourcesMoved(state, extra)
  if (!looked && !sourced && !state.pending) return
  state.worked++
  stream(state)
  state.pending = false
  chooseLevels(state)
  if (runBuilds(state, budget)) state.pending = true
  wearTargets(state)
  drawEdges(state)
}
