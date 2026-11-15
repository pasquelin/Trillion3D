import {
  DISCARD_BAND,
  GROW_BAND,
  letGoPiece,
  type FieldPiece,
  type GrassField,
} from './grassPieces.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

/**
 * WHAT A TERRAIN'S GRASS LOOKS AT IN A FRAME ITS TERRAIN WORKED (`grassField.ts`): the standing
 * pieces past their discard band let go, a bounded part of them a frame, and the nearest piece
 * wanted, among the components within reach of an eye. Nothing is made: the distances go through
 * one slot, the walks by rank, the components a search walked stamped in the field's own list.
 */

/** The most standing pieces a frame looks at to let go (`letGo`): a lap of them over the frames
 *  after an eye moved, never every piece in one — a piece past its discard band a few frames longer
 *  costs memory alone, its copies past their end cull distance drawn by none. */
const LET_GO_SPAN = 64

/** Scratch: the distance `measure` found, in the world's metres. */
const eye = new Float64Array(1)

/** How far `at` lies outside `[low, high]`, 0 within. */
const gap = (at: number, low: number, high: number) => Math.max(low - at, 0, at - high)

/** The distance in the world's metres from the nearest eye of the terrain's views to `piece`'s
 *  square, its height its component's box, at the field's scale, into `eye`; `Infinity` while its
 *  component is not drawn. Its root taken here: a terrain's metres square far within a double. */
function measure({ terrain, scale }: GrassField, piece: FieldPiece) {
  const { views, viewCount, held } = terrain
  const component = held[piece.rank]
  let nearest = Infinity
  if (component && component.level >= 0)
    for (let v = 0, o = 2; v < viewCount; v++, o += 5) {
      const dx = gap(views[o], piece.x, piece.x + piece.extent),
        dy = gap(views[o + 1], component.box[1], component.box[4]),
        dz = gap(views[o + 2], piece.z, piece.z + piece.extent)
      nearest = Math.min(nearest, Math.sqrt(dx * dx + dy * dy + dz * dz))
    }
  eye[0] = nearest * scale
}

/** Whether `piece` lies past its discard band of every eye of `field`, or over a component not
 *  drawn. */
function discarded(field: GrassField, piece: FieldPiece) {
  measure(field, piece)
  return eye[0] > DISCARD_BAND * field.grass.varieties[piece.variety].endCullDistance
}

/**
 * The next `LET_GO_SPAN` standing pieces of the lap under way looked at, those past their discard
 * band let go — the last one takes the place of a piece let go, looked at next —, the lap ended at
 * the last and the next begun where one waits (`GrassField.laps`); then the one growing dropped
 * when it is past its band, or when its component was written since it began.
 */
export function letGo(field: GrassField) {
  const { standing } = field
  for (let looked = 0; field.laps > 0 && looked < LET_GO_SPAN; looked++) {
    if (field.cursor >= standing.length) {
      field.cursor = 0
      field.laps--
      continue
    }
    const piece = standing[field.cursor]!
    if (!discarded(field, piece)) {
      field.cursor++
      continue
    }
    letGoPiece(field, piece)
  }
  const { growing } = field
  if (
    growing &&
    (discarded(field, growing.piece) ||
      field.terrain.data.revisions[growing.piece.rank] !== growing.revision)
  )
    field.growing = null
}

/** The nearest piece wanted so far and its distance: a search's own, emptied as it begins, its
 *  piece let go as it returns — one record, read in one synchronous call. */
const best: { piece: FieldPiece | undefined; distance: number } = frameRecord({
  piece: undefined,
  distance: Infinity,
})

/** `best` made `piece` where it is wanted — its variety not left out, not grown or grown before a
 *  write of its component — within its grow band of an eye, and nearer than `best`. */
function nearer(field: GrassField, piece: FieldPiece) {
  if (field.leftOut[piece.variety]) return
  if (piece.grown !== undefined && piece.revision === field.terrain.data.revisions[piece.rank])
    return
  measure(field, piece)
  const end = field.grass.varieties[piece.variety].endCullDistance
  if (eye[0] <= GROW_BAND * end && eye[0] < best.distance) {
    best.piece = piece
    best.distance = eye[0]
  }
}

/**
 * The nearest piece to grow (`nearer`); none when every such piece is grown. The components within
 * the farthest band of an eye (`GrassField.reach`, in the terrain's metres at its scale) are walked
 * alone, each once a search: stamped with the search's number, the stamps begun again past the last
 * number they hold.
 */
export function nearestWanted(field: GrassField): FieldPiece | undefined {
  const { terrain, byRank, walked } = field
  const { grain, quad, componentsX, componentsZ } = terrain.data.grid,
    metres = grain * quad,
    reach = field.reach / Math.max(field.scale, 1e-9)
  if (field.search === 0xffffffff) {
    walked.fill(0)
    field.search = 0
  }
  field.search++
  best.piece = undefined
  best.distance = Infinity
  const { views, viewCount } = terrain
  for (let v = 0, o = 2; v < viewCount; v++, o += 5) {
    const x0 = Math.max(0, Math.floor((views[o]! - reach) / metres)),
      x1 = Math.min(componentsX - 1, Math.floor((views[o]! + reach) / metres)),
      z0 = Math.max(0, Math.floor((views[o + 2]! - reach) / metres)),
      z1 = Math.min(componentsZ - 1, Math.floor((views[o + 2]! + reach) / metres))
    for (let cz = z0; cz <= z1; cz++)
      for (let cx = x0; cx <= x1; cx++) {
        const rank = cz * componentsX + cx
        if (walked[rank] === field.search) continue
        walked[rank] = field.search
        const pieces = byRank[rank]!
        for (let k = 0; k < pieces.length; k++) nearer(field, pieces[k]!)
      }
  }
  const found = best.piece
  best.piece = undefined
  return found
}
