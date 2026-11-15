import { GOLDEN_U32 } from '../../../../../math/src/constants.ts'
import { largestAxisScale } from '../../../../../math/src/vector/vector.ts'
import { EngineError } from '../../../../../sdk-core/src/contracts/cache.ts'
import type { Group } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { FrameClock } from '../../../geometry/integration/frameBudget.ts'
import { ModelInstances } from '../../../session/world/models/modelInstances.ts'
import type { TerrainState } from '../state.ts'
import type { CheckedGrass } from './grassOptions.ts'
import { growPiece } from './grassBuild.ts'
import {
  byRankOf,
  destroyCopies,
  letGoPiece,
  piecesOf,
  reachOf,
  setGrown,
  type FieldPiece,
  type FieldWorld,
  type GrassField,
  type Growing,
} from './grassPieces.ts'
import { letGo, nearestWanted } from './grassReach.ts'

/** The room a piece's copies are made with past those it grew, as the reference's instance buffer
 *  grows with slack (`AllowSlackOnGrow`): a piece grown again with a few more copies writes them in
 *  place. */
const SLACK = 1.25
/** The most frames copies a piece outgrew stand, waiting for its new ones to draw (a refused join
 *  never draws), as a hand-over is bounded. */
const LEAVE_FRAMES = 120

/** The field of `grass` on `terrain` at `density`, its copies hung under `node`, `world` saying
 *  when the world draws a piece's copies and hearing a variety left out; nothing grown. */
export function createField(
  terrain: TerrainState,
  grass: CheckedGrass,
  density: number,
  node: Group,
  world: FieldWorld,
): GrassField {
  const pieces = piecesOf(terrain.data, grass, density),
    byRank = byRankOf(terrain.data, pieces)
  return {
    terrain,
    grass,
    node,
    world,
    pieces,
    byRank,
    standing: [],
    cursor: 0,
    laps: 0,
    walked: new Uint32Array(byRank.length),
    search: 0,
    placed: -1,
    scale: 1,
    growing: null,
    worked: -1,
    revision: -1,
    pending: true,
    leaving: [],
    leftOut: grass.varieties.map(() => false),
    reach: reachOf(grass),
  }
}

/** The outgrown copies whose piece's new ones the world draws now let go — in the frame that draws
 *  those, never one with neither —, those whose piece was let go or whose new ones the page
 *  destroyed itself — no world draws those, so none is waited for —, and any that waited
 *  `LEAVE_FRAMES`. */
function handOver(field: GrassField) {
  const { leaving } = field
  let kept = 0
  for (let k = 0; k < leaving.length; k++) {
    const left = leaving[k]!,
      next = left.piece.grown
    if (next?._alive && !field.world.drawn(next) && ++left.waited < LEAVE_FRAMES)
      leaving[kept++] = left
    else destroyCopies(left.copies)
  }
  leaving.length = kept
}

/** Variety `variety` left out of `field` for good, told once by name with `reason`
 *  (`FieldWorld.leftOut`): none of its pieces wanted again, those standing let go — their outgrown
 *  copies at the next hand-over —; the rest grows on. A lap under way begins again: the standing
 *  pieces moved. */
function leaveOut(field: GrassField, variety: number, reason: string) {
  field.leftOut[variety] = true
  const { standing } = field
  for (let k = standing.length - 1; k >= 0; k--) {
    const piece = standing[k]!
    if (piece.variety === variety) letGoPiece(field, piece)
  }
  field.cursor = 0
  field.world.leftOut(variety, reason)
}

/** `piece`'s copies of `matrices`, made anew under the field's node with room to spare (`SLACK`):
 *  its variety's model, cull distances and shadow, the random numbers of a seed of its own; none
 *  where the model is copied no more — refused (`INVALID_INSTANCES`): found to stream by cells
 *  since —, its variety then left out (`leaveOut`). Any other throw is no refusal of copies but a
 *  defect: thrown on as it is, never told as a variety left out. */
function copiesOf(field: GrassField, piece: FieldPiece, matrices: Float32Array) {
  const v = field.grass.varieties[piece.variety],
    count = matrices.length / 16
  let copies: ModelInstances
  try {
    copies = new ModelInstances(v.model, Math.min(piece.cells ** 2, Math.ceil(count * SLACK)))
  } catch (error) {
    if (!(error instanceof EngineError) || error.code !== 'INVALID_INSTANCES') throw error
    leaveOut(field, piece.variety, error.message)
    return undefined
  }
  copies.setMatrices(matrices)
  copies.count = count
  copies.setCullDistances(v.startCullDistance, v.endCullDistance)
  copies.castShadow = v.castShadow
  copies.instancingRandomSeed = (piece.seed ^ GOLDEN_U32) | 0 || 1
  field.node.add(copies)
  return copies
}

/**
 * `piece`'s copies of `matrices` placed under the field's node, as the reference's grass component.
 * Copies it grew before that hold them are written in place, as the reference's instanced mesh
 * updates its instances — the copies drawn at every image —; those that do not are made anew
 * (`copiesOf`), the ones before drawn until the new ones are (`handOver`), the ones before that no
 * image drew let go at once. Copies the page destroyed itself under the field's node count as
 * none: no world draws them, so the piece's copies are made anew, never written into them. A
 * variety whose model was destroyed, or is copied no more, is left out (`leaveOut`): its copies,
 * this piece's among them, let go.
 */
function place(field: GrassField, { piece, revision }: Growing, matrices: Float32Array) {
  const before = piece.grown?._alive ? piece.grown : undefined,
    count = matrices.length / 16
  piece.revision = revision
  if (!field.grass.varieties[piece.variety].model._alive) {
    leaveOut(field, piece.variety, 'its model was destroyed')
    return
  }
  if (before && before.instanceMatrix.count >= count) {
    if (count) before.setMatrices(matrices)
    before.count = count
    return
  }
  if (!count) {
    setGrown(field, piece, null)
    return
  }
  const copies = copiesOf(field, piece, matrices)
  if (!copies) return
  setGrown(field, piece, copies)
  // Copies the world never drew stand for nothing: let go at once, the ones drawn before them
  // waiting for the new ones, never two of a piece's drawn together.
  if (before && !field.world.drawn(before)) destroyCopies(before)
  else if (before) field.leaving.push({ piece, copies: before, waited: 0 })
}

/** Grows the nearest pieces wanted while `clock` admits a piece of work — a search for the nearest
 *  (`nearestWanted`), or a column of its grid (`growPiece`) —, each placed once whole, taken from
 *  the field before it is placed: a placing that throws never leaves it growing. Whether one is
 *  left. */
function grow(field: GrassField, clock: FrameClock) {
  const { data } = field.terrain
  clock.resume()
  try {
    for (;;) {
      if (!clock.admits()) return true
      const growing = field.growing
      if (!growing) {
        const piece = nearestWanted(field)
        clock.spend()
        if (!piece) return false
        const v = field.grass.varieties[piece.variety],
          steps = growPiece(data, field.grass.layer, piece, v)
        field.growing = { piece, revision: data.revisions[piece.rank], steps }
        continue
      }
      const step = growing.steps.next()
      clock.spend()
      if (!step.done) continue
      field.growing = null
      place(field, growing, step.value)
    }
  } finally {
    clock.pause()
  }
}

/**
 * A terrain's grass at a frame, after its terrain's (`../frame.ts`): when its terrain worked or
 * was written since, a lap of the standing pieces begun (`letGo`); when work is left, a bounded
 * part of the lap walked, the outgrown copies handed over, and the nearest pieces wanted grown in
 * `clock`, the world's terrain budget; else nothing, O(1). Whether work is left, which asks the
 * next frame.
 */
export function fieldFrame(field: GrassField, clock: FrameClock) {
  const { terrain } = field
  const moved = field.worked !== terrain.worked || field.revision !== terrain.data.revision
  if (!moved && !field.pending) return false
  if (moved) field.laps = field.laps > 0 ? 2 : 1
  field.worked = terrain.worked
  field.revision = terrain.data.revision
  // The terrain's scale in the world, read again once its world moved.
  const placed = terrain.root._worldVersion
  if (placed !== field.placed) {
    field.placed = placed
    field.scale = largestAxisScale(terrain.root.matrixWorld.elements)
  }
  letGo(field)
  handOver(field)
  const left = grow(field, clock)
  return (field.pending = left || field.leaving.length > 0 || field.laps > 0)
}

/** Every copy of `field` let go — those standing and the outgrown ones waiting, each destroyed
 *  once: none its node took with it —, the one growing dropped. */
export function dropField(field: GrassField) {
  const { standing, leaving } = field
  for (let k = 0; k < standing.length; k++) {
    const piece = standing[k]!
    destroyCopies(piece.grown)
    piece.grown = undefined
    piece.at = -1
  }
  standing.length = 0
  for (let k = 0; k < leaving.length; k++) destroyCopies(leaving[k]!.copies)
  leaving.length = 0
  field.cursor = field.laps = 0
  field.growing = null
  field.pending = true
}

/** `field` at a new density (`world.foliage.grassDensityScale`): let go whole and laid out again,
 *  grown anew over the next frames, as the reference flushes its grass at a new density. */
export function fieldDensity(field: GrassField, density: number) {
  dropField(field)
  field.pieces = piecesOf(field.terrain.data, field.grass, density)
  field.byRank = byRankOf(field.terrain.data, field.pieces)
}
