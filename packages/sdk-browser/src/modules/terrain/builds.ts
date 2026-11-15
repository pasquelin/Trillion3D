import { boxGroundDistance, boxPointDistance } from '../../../../math/src/geometry/boxDistance.ts'
import type { FrameBudget } from '../../geometry/integration/frameBudget.ts'
import { dressHeld, growBox, keepLists, type Build, type HeldComponent } from './component.ts'
import { measureRow, takeErrors } from './levelErrors.ts'
import { levelIndices, levelPlace, unwrittenLists, writeRow } from './levelMesh.ts'
import { colliderRow, unwrittenCollider } from './collision.ts'
import { weightsMoved } from './layerTextures.ts'
import { levelAt } from './lod.ts'
import type { TerrainState } from './state.ts'

/**
 * A TERRAIN'S BUILDS, spread over frames by the engine's main-thread budget (`FrameBudget`, its first
 * piece always admitted, then pieces while the budget lasts): what a held component makes before it
 * is drawn — its collision, its box, its levels' errors and its weights' textures, its LOAD — and
 * the lists of each level it keeps, one row of samples a piece, so a frame spends past the budget
 * by one row at most, as the reference registers a streamed level's components over frames
 * (`s.LevelStreamingComponentsRegistrationGranularity`, `s.LevelStreamingActorsUpdateTimeLimit`).
 * The components drawing nothing come first, then those whose level is not built yet, then the
 * levels kept ahead, each the nearest a streaming source first. A component draws the level it
 * wears until the one the views ask is built whole (`frame.ts`, `wearTargets`); a loaded one draws
 * its coarsest first, four samples. A write over a build under way writes the rows it built again
 * (`edits.ts`).
 */

/** The parts of a load, in their order — a terrain without collision starts at `BOX` —, and the
 *  count of them a loaded component has through. */
export const COLLISION = 0,
  BOX = 1,
  LOADED = 4
const ERRORS = 2,
  WEIGHTS = 3

/** What a component waits on to be built: its load, or nothing; else a level. */
const LOAD = -2,
  NOTHING = -1

/** The level `held` is drawn at for every view in `state.views`: the finest any of them asks
 *  (`levelAt`), as the reference picks a landscape's level in each view and one mesh draws them
 *  all; an orthographic view's error is the same at every distance. */
export function levelFor(state: TerrainState, held: HeldComponent) {
  const { views, viewCount } = state
  let level = state.data.grid.levels - 1
  for (let o = 0; o < 5 * viewCount; o += 5) {
    const distance = views[o]
      ? boxPointDistance(held.box, 0, views[o + 2], views[o + 3], views[o + 4])
      : 1
    level = Math.min(level, levelAt(held.measured.errors, distance, views[o + 1], held.level))
  }
  return level
}

/** The level `held`, loaded, is to keep and has not built: the coarsest while it draws none — so
 *  it is drawn at once —, then the one the views ask, the one finer, the coarser ones; `NOTHING`
 *  once every one is kept. */
function levelToBuild(held: HeldComponent, levels: number) {
  const { kept, target } = held
  if (held.level < 0 && !kept[levels - 1]) return levels - 1
  if (!kept[target]) return target
  if (target > 0 && !kept[target - 1]) return target - 1
  for (let level = target + 1; level < levels; level++) if (!kept[level]) return level
  return NOTHING
}

/** What `held` is to build: its load, its build under way while still wanted, else the level it is
 *  to keep next (`levelToBuild`). */
function wanted(state: TerrainState, held: HeldComponent) {
  const { build } = held
  if (held.loaded < LOADED) return LOAD
  if (build?.kind === 'level' && build.level >= held.target - 1) return build.level
  return levelToBuild(held, state.data.grid.levels)
}

const square = new Float64Array(6)

/** The ground distance from `held`'s place on the grid to the nearest streaming source. */
function nearest(state: TerrainState, held: HeldComponent) {
  const { grain, quad } = state.data.grid
  square[0] = held.x * grain * quad
  square[2] = held.z * grain * quad
  square[3] = square[0] + grain * quad
  square[5] = square[2] + grain * quad
  let distance = Infinity
  for (let s = 0; s < state.sourceCount; s++)
    distance = Math.min(
      distance,
      boxGroundDistance(square, 0, state.sources[3 * s], state.sources[3 * s + 1]),
    )
  return distance
}

/** The held component whose build comes first: one drawing nothing, then one whose level is not
 *  built, then the rest, the nearest a source first; none when none waits. O(components). */
function firstWaiting(state: TerrainState) {
  let first: HeldComponent | undefined,
    firstUrgency = 3,
    firstDistance = Infinity
  for (const held of state.held) {
    if (!held || wanted(state, held) === NOTHING) continue
    const urgency = held.level < 0 ? 0 : held.kept[held.target] ? 2 : 1
    if (urgency > firstUrgency) continue
    const distance = nearest(state, held)
    if (urgency < firstUrgency || distance < firstDistance) {
      first = held
      firstUrgency = urgency
      firstDistance = distance
    }
  }
  return first
}

/** `held`'s build: the one under way while still wanted, else a new one of what it waits on. */
function buildOf(state: TerrainState, held: HeldComponent): Build {
  const level = wanted(state, held),
    { build } = held
  if (build && (build.kind === 'load' ? level === LOAD : build.level === level)) return build
  if (level === LOAD) return (held.build = { kind: 'load', row: 0, level: 1 })
  const place = levelPlace(state.data, held.x, held.z, level)
  return (held.build = { kind: 'level', level, place, lists: unwrittenLists(place), row: 0 })
}

/** The next part of `held`'s load, from its first row; whether the load is through. */
function nextPart(held: HeldComponent, build: Build) {
  build.row = 0
  return ++held.loaded === LOADED
}

const span = new Float64Array(4)

/** One row of the part of `held`'s load under way; whether the load is through. */
function loadPiece(state: TerrainState, held: HeldComponent, build: Build & { kind: 'load' }) {
  const { data } = state,
    { grain, levels } = data.grid,
    row = build.row++
  span[0] = held.x * grain
  span[2] = span[0] + grain
  span[1] = span[3] = held.z * grain + row
  if (held.loaded === COLLISION) {
    held.collider ??= unwrittenCollider(data, held.x, held.z, state.material)
    colliderRow(data, held.collider, held.x, held.z, row)
    if (row === grain) state.root.add(held.collider)
  } else if (held.loaded === BOX) growBox(data, held, span)
  else if (held.loaded === ERRORS) {
    measureRow(data, held.x, held.z, held.measured, build.level, row)
    if (row + 1 < grain >> build.level) return false
    build.row = 0
    if (++build.level < levels) return false
    takeErrors(held.measured)
    return nextPart(held, build)
  } else if (held.loaded === WEIGHTS) {
    if (row === 0) dressHeld(data, held, state.material, false)
    // A material that reads no weights holds no texture: nothing to write.
    if (!held.dress.textures.length) return nextPart(held, build)
    weightsMoved(data, held, span)
  }
  return row === grain && nextPart(held, build)
}

/** One piece of `held`'s build: a row of its load or of its level's vertices, the level's
 *  triangles last; whether the build is through, what it made kept. */
function piece(state: TerrainState, held: HeldComponent, build: Build) {
  if (build.kind === 'load') {
    if (!loadPiece(state, held, build)) return false
    held.target = levelFor(state, held)
  } else if (build.row <= build.place.n) {
    writeRow(state.data, build.lists, build.place, build.row++)
    return false
  } else {
    build.lists.indices = levelIndices(state.data, build.place)
    keepLists(held, build.level, build.place, build.lists, (keeper) => void state.root.add(keeper))
  }
  held.build = null
  return true
}

/**
 * The builds the held components wait on, run in their order (`firstWaiting`) while `budget`
 * admits a piece, a build left where the budget stopped it for the next frame. Whether any is left.
 */
export function runBuilds(state: TerrainState, budget: FrameBudget) {
  for (let held = firstWaiting(state); held; held = firstWaiting(state)) {
    const build = buildOf(state, held)
    for (let done = false; !done; budget.spend()) {
      if (!budget.admits()) return true
      done = piece(state, held, build)
    }
  }
  return false
}
