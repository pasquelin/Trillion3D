import { fnv1a } from '../../../../math/src/scalar/textHash.ts'
import { GOLDEN_U32 } from '../../../../math/src/constants.ts'
import { largestAxisScale, length3 } from '../../../../math/src/vector/vector.ts'
import type { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { FrameClock } from '../../geometry/integration/frameBudget.ts'
import { ModelInstances } from '../../session/world/models/modelInstances.ts'
import type { TerrainSamples } from '../samples.ts'
import type { TerrainState } from '../state.ts'
import type { CheckedGrass } from './grassOptions.ts'
import { growPiece, pieceCells, type GrassPiece } from './grassBuild.ts'

/** The reference's guard bands: a variety's copies grown within 1.3 times its end cull distance of
 *  an eye, let go past 1.4 times (`grass.GuardBandMultiplier`, `grass.GuardBandDiscardMultiplier`):
 *  between the two, as they are. */
const GROW_BAND = 1.3,
  DISCARD_BAND = 1.4
/** The room a piece's copies are made with past those it grew, as the reference's instance buffer
 *  grows with slack (`AllowSlackOnGrow`): a piece grown again with a few more copies writes them in
 *  place. */
const SLACK = 1.25
/** The most frames copies a piece outgrew stand, waiting for its new ones to draw (a refused join
 *  never draws), as a hand-over is bounded. */
const LEAVE_FRAMES = 120

/** A piece of a terrain's grass (`GrassPiece`): its component's rank, its variety, its copies —
 *  `undefined` none grown, `null` grown and none kept — and its component's writes they were grown
 *  at (`TerrainSamples.revisions`). */
type FieldPiece = GrassPiece & {
  readonly rank: number
  readonly variety: number
  grown: ModelInstances | null | undefined
  revision: number
}

/** The piece growing over frames, the writes of its component it began at, and its steps. */
type Growing = { piece: FieldPiece; revision: number; steps: Generator<void, Float32Array> }

/** Copies a piece outgrew, drawn until the piece's new ones are, and the frames they waited. */
type Leaving = { piece: FieldPiece; copies: ModelInstances; waited: number }

/** The nearest piece a search wanted so far, and its distance in the world's metres. */
type Best = { piece: FieldPiece | undefined; distance: number }

/**
 * A TERRAIN'S GRASS BETWEEN FRAMES: the terrain it grows on, what it grows, the node its copies hang
 * under, its pieces at the density it grows at, the one growing and what was last looked at.
 */
export type GrassField = {
  readonly terrain: TerrainState
  readonly grass: CheckedGrass
  readonly node: Group
  pieces: FieldPiece[]
  /** The pieces of each component, by its rank: what a walk of the components within an eye's
   *  reach reads (`nearestWanted`), never every piece. */
  byRank: FieldPiece[][]
  /** The pieces whose copies stand (`grown` not `undefined`): the only ones a frame lets go. */
  readonly standing: Set<FieldPiece>
  growing: Growing | null
  /** The terrain's frames worked at and writes last looked at (`TerrainState.worked`). */
  worked: number
  revision: number
  /** Whether a piece within reach of an eye is still to grow, or outgrown copies wait. */
  pending: boolean
  /** The copies outgrown, each drawn until its piece's new ones are (`handOver`). */
  leaving: Leaving[]
  /** Whether the world draws a model's instances now: joined and shown (`ModelJoins.shown`). */
  readonly drawn: (copies: ModelInstances) => boolean
  /** The farthest a variety of its grass grows from an eye, in the world's metres (`reachOf`). */
  readonly reach: number
}

/** The seed of a piece, as the reference seeds a grass component: its grass's name, its component's
 *  place, its subsection's and its variety's rank, lower case, hashed; never 0. */
const seedOf = (name: string, ...place: number[]) =>
  fnv1a([name, ...place].join('_').toLowerCase()) | 0 || 1

/** The pieces of `grass` on `data` at `density` (the world's grass density, 1 for none): each
 *  component's, variety by variety, subsection by subsection — x, then z —, each piece's Halton
 *  points following the previous piece's of its component, as the reference's base index counts
 *  them. A variety with no end cull distance, or no density, has none. */
function piecesOf(data: TerrainSamples, grass: CheckedGrass, density: number) {
  const { grain, quad, componentsX, componentsZ } = data.grid,
    metres = grain * quad
  const layouts = grass.varieties.map((v) =>
    v.endCullDistance > 0 ? pieceCells(metres, v.density * density) : undefined,
  )
  const pieces: FieldPiece[] = []
  for (let cz = 0, rank = 0; cz < componentsZ; cz++)
    for (let cx = 0; cx < componentsX; cx++, rank++) {
      let halton = 1
      layouts.forEach((layout, variety) => {
        if (!layout) return
        const { cells, subsections } = layout,
          extent = metres / subsections,
          // A grid variety leaves the Halton points to the next, as the reference's base index.
          points = grass.varieties[variety].useGrid ? 0 : cells * cells
        for (let sx = 0; sx < subsections; sx++)
          for (let sz = 0; sz < subsections; sz++, halton += points)
            pieces.push({
              x: cx * metres + sx * extent,
              z: cz * metres + sz * extent,
              extent,
              cells,
              seed: seedOf(grass.name, cx, cz, sx, sz, variety),
              halton,
              rank,
              variety,
              grown: undefined,
              revision: 0,
            })
      })
    }
  return pieces
}

/** The field of `grass` on `terrain` at `density`, its copies hung under `node`, `drawn` saying
 *  when the world draws a piece's copies; nothing grown. */
export function createField(
  terrain: TerrainState,
  grass: CheckedGrass,
  density: number,
  node: Group,
  drawn: (copies: ModelInstances) => boolean,
): GrassField {
  const pieces = piecesOf(terrain.data, grass, density)
  return {
    terrain,
    grass,
    node,
    pieces,
    growing: null,
    worked: -1,
    revision: -1,
    pending: true,
    byRank: byRankOf(terrain.data, pieces),
    standing: new Set<FieldPiece>(),
    leaving: [],
    drawn,
    reach: reachOf(grass),
  }
}

/** `pieces` by their component's rank (`GrassField.byRank`). */
function byRankOf(data: TerrainSamples, pieces: readonly FieldPiece[]) {
  const { componentsX, componentsZ } = data.grid
  const byRank = Array.from({ length: componentsX * componentsZ }, (): FieldPiece[] => [])
  for (const piece of pieces) byRank[piece.rank]!.push(piece)
  return byRank
}

/** `piece`'s copies from now on: those grown, `null` grown and none kept, `undefined` let go — the
 *  field's standing pieces following. */
function setGrown(field: GrassField, piece: FieldPiece, grown: ModelInstances | null | undefined) {
  piece.grown = grown
  if (grown === undefined) field.standing.delete(piece)
  else field.standing.add(piece)
}

/** The outgrown copies whose piece's new ones the world draws now let go — in the frame that draws
 *  those, never one with neither —, those whose piece was let go, and any that waited
 *  `LEAVE_FRAMES`. */
function handOver(field: GrassField) {
  const { leaving } = field
  let kept = 0
  for (let k = 0; k < leaving.length; k++) {
    const left = leaving[k]!,
      next = left.piece.grown
    if (next && !field.drawn(next) && ++left.waited < LEAVE_FRAMES) leaving[kept++] = left
    else left.copies.destroy()
  }
  leaving.length = kept
}

/** How far `at` lies outside `[low, high]`, 0 within. */
const gap = (at: number, low: number, high: number) => Math.max(low - at, 0, at - high)

/** The distance in local metres from the nearest eye of the terrain's views to `piece`'s square, its
 *  height its component's box; `Infinity` while its component is not drawn. */
function eyeDistance({ views, viewCount, held }: TerrainState, piece: FieldPiece) {
  const component = held[piece.rank]
  if (!component || component.level < 0) return Infinity
  const box = component.box
  let nearest = Infinity
  for (let v = 0, o = 2; v < viewCount; v++, o += 5)
    nearest = Math.min(
      nearest,
      length3(
        gap(views[o], piece.x, piece.x + piece.extent),
        gap(views[o + 1], box[1], box[4]),
        gap(views[o + 2], piece.z, piece.z + piece.extent),
      ),
    )
  return nearest
}

/** Whether `piece` lies past its discard band of every eye of `field`, its world `scale` times its
 *  terrain's metres, or over a component not drawn. */
const discarded = ({ terrain, grass }: GrassField, piece: FieldPiece, scale: number) =>
  eyeDistance(terrain, piece) * scale >
  DISCARD_BAND * grass.varieties[piece.variety].endCullDistance

/** The pieces `field` lets go (`discarded`), among those whose copies stand alone; the one growing
 *  dropped too when it is, or when its component was written since it began. */
function letGo(field: GrassField, scale: number) {
  for (const piece of field.standing) {
    if (!discarded(field, piece, scale)) continue
    piece.grown?.destroy()
    setGrown(field, piece, undefined)
  }
  const { growing } = field
  if (
    growing &&
    (discarded(field, growing.piece, scale) ||
      field.terrain.data.revisions[growing.piece.rank] !== growing.revision)
  )
    field.growing = null
}

/** The farthest a variety of `grass` grows from an eye, in the world's metres: its grow band past its
 *  end cull distance. */
const reachOf = (grass: CheckedGrass) =>
  grass.varieties.reduce((most, v) => Math.max(most, GROW_BAND * v.endCullDistance), 0)

/** The nearest piece wanted so far and its distance, and the components walked: a search's own,
 *  emptied as it begins, its piece let go as it returns. */
const best: Best = { piece: undefined, distance: Infinity },
  seen = new Set<number>()

/** The nearest piece to grow: not grown, or grown before a write of its component, within its grow
 *  band of an eye; none when every such piece is grown. The components within the farthest band of
 *  an eye (`GrassField.reach`, in the terrain's metres at its world `scale`) are walked alone, each
 *  once. */
function nearestWanted(field: GrassField, scale: number): FieldPiece | undefined {
  const { terrain, byRank } = field
  const { grain, quad, componentsX, componentsZ } = terrain.data.grid,
    metres = grain * quad,
    reach = field.reach / Math.max(scale, 1e-9)
  best.piece = undefined
  best.distance = Infinity
  seen.clear()
  const { views, viewCount } = terrain
  for (let v = 0, o = 2; v < viewCount; v++, o += 5) {
    const x0 = Math.max(0, Math.floor((views[o]! - reach) / metres)),
      x1 = Math.min(componentsX - 1, Math.floor((views[o]! + reach) / metres)),
      z0 = Math.max(0, Math.floor((views[o + 2]! - reach) / metres)),
      z1 = Math.min(componentsZ - 1, Math.floor((views[o + 2]! + reach) / metres))
    for (let cz = z0; cz <= z1; cz++)
      for (let cx = x0; cx <= x1; cx++) {
        const rank = cz * componentsX + cx
        if (seen.has(rank)) continue
        seen.add(rank)
        for (const piece of byRank[rank]!) nearer(field, piece, scale, best)
      }
  }
  const found = best.piece
  best.piece = undefined
  return found
}

/** `best` made `piece` where it is wanted — not grown, or grown before a write of its component —
 *  within its grow band of an eye, and nearer than `best`. */
function nearer({ terrain, grass }: GrassField, piece: FieldPiece, scale: number, best: Best) {
  if (piece.grown !== undefined && piece.revision === terrain.data.revisions[piece.rank]) return
  const distance = eyeDistance(terrain, piece) * scale
  const end = grass.varieties[piece.variety].endCullDistance
  if (distance <= GROW_BAND * end && distance < best.distance) {
    best.piece = piece
    best.distance = distance
  }
}

/**
 * `piece`'s copies of `matrices` placed under the field's node, as the reference's grass component:
 * its variety's model, cull distances and shadow, the random numbers of a seed of its own. Copies it
 * grew before that hold them are written in place, as the reference's instanced mesh updates its
 * instances — the copies drawn at every image —; those that do not are made anew with room to
 * spare (`SLACK`), the ones before drawn until the new ones are (`handOver`), the ones before
 * that no image drew let go at once.
 */
function place(field: GrassField, { piece, revision }: Growing, matrices: Float32Array) {
  const v = field.grass.varieties[piece.variety],
    before = piece.grown,
    count = matrices.length / 16
  piece.revision = revision
  if (before && before.instanceMatrix.count >= count) {
    if (count) before.setMatrices(matrices)
    before.count = count
    return
  }
  setGrown(field, piece, null)
  if (!count) return
  const copies = new ModelInstances(v.model, Math.min(piece.cells ** 2, Math.ceil(count * SLACK)))
  copies.setMatrices(matrices)
  copies.count = count
  copies.setCullDistances(v.startCullDistance, v.endCullDistance)
  copies.castShadow = v.castShadow
  copies.instancingRandomSeed = (piece.seed ^ GOLDEN_U32) | 0 || 1
  field.node.add(copies)
  setGrown(field, piece, copies)
  // Copies the world never drew stand for nothing: let go at once, the ones drawn before them
  // waiting for the new ones, never two of a piece's drawn together.
  if (before && !field.drawn(before)) before.destroy()
  else if (before) field.leaving.push({ piece, copies: before, waited: 0 })
}

/** Grows the nearest pieces wanted while `clock` admits a step — a column of a piece's grid
 *  (`growPiece`) —, each placed once whole. Whether one is left. */
function grow(field: GrassField, scale: number, clock: FrameClock) {
  const { data } = field.terrain
  clock.resume()
  try {
    for (;;) {
      if (!field.growing) {
        const piece = nearestWanted(field, scale)
        if (!piece) return false
        const v = field.grass.varieties[piece.variety]
        const steps = growPiece(data, field.grass.layer, piece, v)
        field.growing = { piece, revision: data.revisions[piece.rank], steps }
      }
      if (!clock.admits()) return true
      const step = field.growing.steps.next()
      clock.spend()
      if (step.done) {
        place(field, field.growing, step.value)
        field.growing = null
      }
    }
  } finally {
    clock.pause()
  }
}

/**
 * A terrain's grass at a frame, after its terrain's (`../frame.ts`): when its terrain worked or
 * was written since, or a piece waits, the pieces out of reach let go and the nearest wanted grown
 * in `clock`, the world's terrain budget; else nothing, O(1). Whether a piece is left to grow, which
 * asks the next frame.
 */
export function fieldFrame(field: GrassField, clock: FrameClock) {
  const { terrain } = field
  if (!field.pending && field.worked === terrain.worked && field.revision === terrain.data.revision)
    return false
  field.worked = terrain.worked
  field.revision = terrain.data.revision
  const scale = largestAxisScale(terrain.root.matrixWorld.elements)
  letGo(field, scale)
  handOver(field)
  const left = grow(field, scale, clock)
  return (field.pending = left || field.leaving.length > 0)
}

/** Every copy of `field` let go, the one growing dropped. */
export function dropField(field: GrassField) {
  for (const piece of field.standing) {
    piece.grown?.destroy()
    piece.grown = undefined
  }
  field.standing.clear()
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
