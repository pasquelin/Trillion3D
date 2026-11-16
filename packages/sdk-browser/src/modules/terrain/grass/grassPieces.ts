import { fnv1a } from '../../../../../math/src/scalar/textHash.ts'
import type { Group } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { ModelInstances } from '../../../session/world/models/modelInstances.ts'
import type { TerrainSamples } from '../samples.ts'
import type { TerrainState } from '../state.ts'
import type { CheckedGrass } from './grassOptions.ts'
import { pieceCells, type GrassPiece } from './grassBuild.ts'

/** The reference's guard bands: a variety's copies grown within 1.3 times its end cull distance of
 *  an eye, let go past 1.4 times (`grass.GuardBandMultiplier`, `grass.GuardBandDiscardMultiplier`):
 *  between the two, as they are. */
export const GROW_BAND = 1.3,
  DISCARD_BAND = 1.4

/** A piece of a terrain's grass (`GrassPiece`): its component's rank, its variety, its copies —
 *  `undefined` none grown, `null` grown and none kept —, its component's writes they were grown
 *  at (`TerrainSamples.revisions`) and its place among the field's standing pieces. */
export type FieldPiece = GrassPiece & {
  readonly rank: number
  readonly variety: number
  grown: ModelInstances | null | undefined
  revision: number
  /** Its rank in `GrassField.standing`, -1 while its copies do not stand. */
  at: number
}

/** The piece growing over frames, the writes of its component it began at, and its steps. */
export type Growing = { piece: FieldPiece; revision: number; steps: Generator<void, Float32Array> }

/** Copies a piece outgrew, drawn until the piece's new ones are, and the frames they waited. */
type Leaving = { piece: FieldPiece; copies: ModelInstances; waited: number }

/** What a field asks of its world: whether it draws a model's instances now, joined and shown
 *  (`ModelJoins.shown`), and where a variety it leaves out is told, with why
 *  (`grassField.ts`, `leaveOut`). */
export type FieldWorld = {
  readonly drawn: (copies: ModelInstances) => boolean
  readonly leftOut: (variety: number, reason: string) => void
}

/**
 * A TERRAIN'S GRASS BETWEEN FRAMES: the terrain it grows on, what it grows, the node its copies hang
 * under, its world, its pieces at the density it grows at, those standing and the walk letting them
 * go, the one growing and what was last looked at. Every field is a number, a flag, a list or a
 * record of its own: one shape, whatever the page wrote.
 */
export type GrassField = {
  readonly terrain: TerrainState
  readonly grass: CheckedGrass
  readonly node: Group
  readonly world: FieldWorld
  pieces: FieldPiece[]
  /** The pieces of each component, by its rank: what a walk of the components within an eye's
   *  reach reads (`nearestWanted`), never every piece. */
  byRank: FieldPiece[][]
  /** The pieces whose copies stand (`grown` not `undefined`), each at its `at`: the only ones a
   *  frame lets go. */
  readonly standing: FieldPiece[]
  /** The next standing piece a lap looks at (`letGo`), and the laps still to walk: 1 the one under
   *  way, 2 one more after it, an eye having moved during it. */
  cursor: number
  laps: number
  /** The search each component was last walked by, by its rank, and the last search's number
   *  (`nearestWanted`): a component is walked once a search. */
  readonly walked: Uint32Array
  search: number
  /** The terrain's world as last read (`_worldVersion`), and the world's scale of its metres then. */
  placed: number
  scale: number
  growing: Growing | null
  /** The terrain's frames worked at and writes last looked at (`TerrainState.worked`). */
  worked: number
  revision: number
  /** Whether work is left: a piece within reach of an eye still to grow, outgrown copies waiting,
   *  or standing pieces still to look at since an eye moved. */
  pending: boolean
  /** The copies outgrown, each drawn until its piece's new ones are (`handOver`). */
  leaving: Leaving[]
  /** Whether each variety is left out, by its rank: its model copied no more (`leaveOut`). */
  readonly leftOut: boolean[]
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
export function piecesOf(data: TerrainSamples, grass: CheckedGrass, density: number) {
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
              at: -1,
            })
      })
    }
  return pieces
}

/** `pieces` by their component's rank (`GrassField.byRank`). */
export function byRankOf(data: TerrainSamples, pieces: readonly FieldPiece[]) {
  const { componentsX, componentsZ } = data.grid
  const byRank = Array.from({ length: componentsX * componentsZ }, (): FieldPiece[] => [])
  for (let k = 0; k < pieces.length; k++) byRank[pieces[k]!.rank]!.push(pieces[k]!)
  return byRank
}

/** The farthest a variety of `grass` grows from an eye, in the world's metres: its grow band past its
 *  end cull distance. */
export const reachOf = (grass: CheckedGrass) =>
  grass.varieties.reduce((most, v) => Math.max(most, GROW_BAND * v.endCullDistance), 0)

/** `copies` destroyed, unless destroyed already: the page may reach them under the field's node
 *  and destroy them itself, and a node is not destroyed twice (`STALE_SCENE_NODE`). The one way a
 *  field lets its copies go. */
export function destroyCopies(copies: ModelInstances | null | undefined) {
  if (copies?._alive) copies.destroy()
}

/** `piece`'s copies destroyed (`destroyCopies`) and the piece let go (`setGrown`). */
export function letGoPiece(field: GrassField, piece: FieldPiece) {
  destroyCopies(piece.grown)
  setGrown(field, piece, undefined)
}

/** `piece`'s copies from now on: those grown, `null` grown and none kept, `undefined` let go — the
 *  field's standing pieces following, a piece let go taking the last one's rank. */
export function setGrown(
  field: GrassField,
  piece: FieldPiece,
  grown: ModelInstances | null | undefined,
) {
  piece.grown = grown
  const { standing } = field
  if (grown !== undefined) {
    if (piece.at < 0) piece.at = standing.push(piece) - 1
    return
  }
  if (piece.at < 0) return
  const last = standing.pop()!
  if (last !== piece) {
    standing[piece.at] = last
    last.at = piece.at
  }
  piece.at = -1
}
