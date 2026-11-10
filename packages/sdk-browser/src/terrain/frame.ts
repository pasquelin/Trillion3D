import { boxPointDistance } from '../../../math/src/geometry/boxDistance.ts'
import { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import type { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import { componentRank } from './grid.ts'
import { dropLevel, holdComponent, measureWritten, type HeldComponent } from './component.ts'
import { levelAt } from './lod.ts'
import { holdsAt } from './streaming.ts'
import { makeCollider } from './collision.ts'
import { drawEdges, edgesMoved, settle, wearLevel } from './switching.ts'
import type { TerrainState, TerrainView } from './state.ts'

const inverse = new Matrix4()

/** The world point `(x, y, z)` into `out` at `o`, in the terrain's local frame (`inverse` its
 *  world's inverse). */
function toLocal(x: number, y: number, z: number, out: Float64Array, o: number) {
  const e = inverse.elements
  out[o] = e[0] * x + e[4] * y + e[8] * z + e[12]
  out[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]
  out[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]
}

/** Whether the view moved since the levels were last chosen: its local eye, its scale, its kind. */
function viewMoved(state: TerrainState, view: TerrainView) {
  const { last, eye } = state
  const perspective = view.perspective ? 1 : 0
  const moved =
    last[0] !== perspective ||
    last[1] !== view.scale ||
    last[2] !== eye[0] ||
    last[3] !== eye[1] ||
    last[4] !== eye[2]
  last[0] = perspective
  last[1] = view.scale
  last[2] = eye[0]
  last[3] = eye[1]
  last[4] = eye[2]
  return moved
}

/** Component `rank` held now: its drawn mesh and its collision made, its level chosen at the next
 *  pass. */
function load(state: TerrainState, x: number, z: number, rank: number) {
  const mesh = new Mesh(undefined, state.material)
  mesh.name = `terrain component ${x},${z}`
  const held = (state.held[rank] = holdComponent(state.data, x, z, mesh, state.material))
  if (state.collision)
    state.root.add((held.collider = makeCollider(state.data, x, z, state.material)))
  state.streaming.emit({ x, z, loaded: true })
}

/** Component `held` let go: its meshes leave, its resources with them, its neighbours' sides drawn
 *  at their own. */
export function unload(state: TerrainState, held: HeldComponent) {
  held.mesh.removeFromParent()
  held.collider?.removeFromParent()
  for (let level = 0; level < held.kept.length; level++) dropLevel(held, level)
  state.held[componentRank(state.data.grid, held.x, held.z)] = undefined
  held.level = -1
  edgesMoved(state, held)
  state.streaming.emit({ x: held.x, z: held.z, loaded: false })
}

const box = new Float64Array(6),
  point = new Float64Array(3)

/** Whether the streaming sources moved since the last frame — one came, went or stepped —, each
 *  written into `state.sources` after the eye's: O(sources), nothing allocated but a longer list
 *  when more come. */
function sourcesMoved(state: TerrainState, extra: readonly Vector3[]) {
  const count = 1 + extra.length
  let moved = count !== state.sourceCount
  if (state.sources.length < 2 * count) state.sources = new Float64Array(2 * count)
  state.sourceCount = count
  const { sources, eye } = state
  sources[0] = eye[0]
  sources[1] = eye[2]
  for (let s = 0, o = 2; s < extra.length; s++, o += 2) {
    toLocal(extra[s].x, extra[s].y, extra[s].z, point, 0)
    if (sources[o] !== point[0] || sources[o + 1] !== point[2]) moved = true
    sources[o] = point[0]
    sources[o + 1] = point[2]
  }
  return moved
}

/** Loads and lets go of components by the sources (`streaming.ts`): every present one with an
 *  infinite range. */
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
      const wanted =
        present[rank] === 1 &&
        holdsAt(held?.box ?? box, 0, state.sources, state.sourceCount, state.loadingRange, !!held)
      if (wanted && !held) load(state, x, z, rank)
      else if (!wanted && held) unload(state, held)
    }
}

/** Each held component's level for the eye at `state.eye`: hand-overs waited for, a moved one
 *  measured again, a new level worn; `pending` set while one waits on its hand-over. */
function chooseLevels(state: TerrainState, view: TerrainView) {
  const { eye } = state
  for (let rank = 0; rank < state.held.length; rank++) {
    const held = state.held[rank]
    if (!held) continue
    if (!settle(state, held)) {
      state.pending = true
      continue
    }
    measureWritten(state.data, held)
    const distance = view.perspective ? boxPointDistance(held.box, 0, eye[0], eye[1], eye[2]) : 1
    const level = levelAt(held.measured.errors, distance, view.scale, held.level)
    if (level !== held.level) wearLevel(state, held, level)
  }
}

/**
 * A terrain's frame: the main view's eye and the `extra` streaming sources brought into its frame;
 * while none of them nor anything written moved since the last frame, nothing is done
 * (O(sources), nothing allocated). Else the components are streamed by the sources, their levels
 * chosen, their sides drawn again where a level moved: O(components), nothing allocated but what a
 * load makes.
 */
export function terrainFrame(state: TerrainState, view: TerrainView, extra: readonly Vector3[]) {
  state.root.updateWorldMatrix(true, false)
  inverse.copy(state.root.matrixWorld).invert()
  toLocal(view.eye[0], view.eye[1], view.eye[2], state.eye, 0)
  const looked = viewMoved(state, view),
    sourced = sourcesMoved(state, extra)
  if (!looked && !sourced && !state.pending) return
  stream(state)
  state.pending = false
  chooseLevels(state, view)
  drawEdges(state)
}
