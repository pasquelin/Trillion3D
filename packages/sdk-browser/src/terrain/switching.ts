import { componentRank, holdsComponent } from './grid.ts'
import { dropLevel, edgeKept, keepLevel, touchKept, type HeldComponent } from './component.ts'
import type { TerrainState } from './state.ts'

/** The neighbour across each side of a component (`levelMesh.ts`'s order), and the side it faces
 *  back with. */
const SIDES: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
]

/** The neighbour of `held` across `side`, when the terrain holds one. */
function neighbour(state: TerrainState, held: HeldComponent, side: number) {
  const x = held.x + SIDES[side][0],
    z = held.z + SIDES[side][1]
  const { grid } = state.data
  return holdsComponent(grid, x, z) ? state.held[componentRank(grid, x, z)] : undefined
}

/** The coarsest level `held` may draw now: the one it wears, or the one it may still draw. */
const coarsest = (held: HeldComponent) => Math.max(held.level, held.previous)

/** `held` and the components beside it have their sides drawn again at the next `drawEdges`. */
export function edgesMoved(state: TerrainState, held: HeldComponent) {
  const { grid } = state.data
  state.edges[componentRank(grid, held.x, held.z)] = 1
  for (let side = 0; side < 4; side++) {
    const x = held.x + SIDES[side][0],
      z = held.z + SIDES[side][1]
    if (holdsComponent(grid, x, z)) state.edges[componentRank(grid, x, z)] = 1
  }
}

/**
 * Each side of each component named in `state.edges` drawn at its EDGE LEVEL: the coarsest level
 * either side may draw now — its own, or the one it may still draw until the world hands it over
 * (`previous`) —, so the levels drawn on both sides meet whatever the hand-overs' order; a side with
 * no neighbour held at its own. Every level either side may draw collapses its side to it
 * (`collapseSide`), written in place. Nothing is allocated.
 */
export function drawEdges(state: TerrainState) {
  const { data, edges } = state
  for (let rank = 0; rank < edges.length; rank++) {
    if (!edges[rank]) continue
    edges[rank] = 0
    const held = state.held[rank]
    if (!held || held.level < 0) continue
    for (let side = 0; side < 4; side++) {
      const other = neighbour(state, held, side)
      const edge = other && other.level >= 0 ? Math.max(coarsest(held), coarsest(other)) : -1
      for (let k = 0; k < 2; k++) {
        const level = k ? held.previous : held.level,
          kept = level >= 0 ? held.kept[level] : undefined
        if (kept && edgeKept(data, kept, side, edge)) touchKept(kept)
      }
    }
  }
}

/** The levels `held` keeps while it wears `level`: from the one finer — cut before a nearer eye
 *  asks it — to the coarsest, and the one it may still draw. Others are let go. */
function keepAround(state: TerrainState, held: HeldComponent, level: number) {
  const add = (keeper: Parameters<typeof state.root.add>[0]) => void state.root.add(keeper)
  for (let l = 0; l < held.kept.length; l++) {
    const wanted = l >= level - 1 || l === held.previous
    if (wanted) keepLevel(state.data, held, l, held.dress.material, add)
    else dropLevel(held, l)
  }
}

/**
 * `held` wears `level`: its drawn mesh takes that level's geometry, which the world hands it over
 * to once its pages are resident, drawing the level it wore until then (`seats.ts`, `handOver`) —
 * that one is `previous` until the world draws it as worn (`settle`). A first level has none.
 */
export function wearLevel(state: TerrainState, held: HeldComponent, level: number) {
  const first = held.level < 0
  held.previous = first ? -1 : held.level
  held.level = level
  keepAround(state, held, level)
  held.mesh.geometry = held.kept[level]!.geometry
  if (first) state.root.add(held.mesh)
  else state.pending = true
  edgesMoved(state, held)
}

/** `held`, drawn as it wears its level now, may draw no other: the level it left is let go once
 *  more than one finer, its sides drawn again. Whether it was handed over. */
export function settle(state: TerrainState, held: HeldComponent) {
  if (held.previous < 0) return true
  // Handed over: drawn from the resource its level's keeper is drawn from (`drawnFrom.ts`).
  const now = state.drawnFrom(held.mesh)
  if (now === undefined || now !== state.drawnFrom(held.kept[held.level]!.keeper)) return false
  const left = held.previous
  held.previous = -1
  if (left < held.level - 1) dropLevel(held, left)
  edgesMoved(state, held)
  return true
}
