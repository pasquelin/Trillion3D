import { copyMatrix4, multiplyMatrix4 } from '../../../../../math/src/matrix/matrix4.ts'
import { clampLowWins } from '../../../../../math/src/scalar/reals.ts'
import { MATRIX_VALUES } from '../../../../../math/src/batch/strides.ts'
import {
  clearInstanceData,
  seatInstanceData,
  seatMaxDrawDistance,
  writePlacementRow,
} from '../../../placement/rows/rows.ts'
import type { PlacementLink } from '../../../placement/compose/gpuCompose.ts'
import { SHADOWLESS_ROOT } from '../../../visibility/shader/castingMark.ts'
import { placementIndex, placementRows } from './loadedModel.ts'
import type { ModelInstances } from './modelInstances.ts'
import type { ModelMeshSource } from './modelMeshSource.ts'
import type { ModelDraws, RecordDraws } from './models.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { placementHides } from './nodeRows.ts'
import { families } from '../../host/families.ts'

/**
 * THE ROWS OF A MODEL'S INSTANCES (`modelInstances.ts`). Copy `i` of a run starting at rank `r` is
 * row `r + i` of every source of the model's record: the object's world times its local — the
 * copy's matrix times the mesh's world within the graph (`ModelMeshSource.local`), the product a
 * placement's row is under the object's world (`ModelMeshSource.write`) —, live while the object
 * is shown and the mesh is none it hides of its graph (`placementHides`: a node of its own hidden,
 * or one its file hides), its source the one the object's material dresses it in, and the copy
 * among the `count` drawn — and, the object scaling with the foliage's density
 * (`enableDensityScaling`), its random number not above it —, each row drawing the object the
 * instances draw of the mesh
 * (`placedRowOf`: its switches the object's where the mesh leaves one at its default); casting as
 * that object says, none while the object's `castShadow` is `false`; drawn within the object's
 * `maxDrawDistance`, else the mesh's own, tested per copy; carrying the copy's random number and
 * its fade, from the object's `instanceStartCullDistance` to that distance
 * (`PlacementRows.instanceData`). The world DAG's pose row of the copy is the object's world times
 * the copy's matrix.
 *
 * A model its compile partitioned whole into one cell draws that cell at every copy, each node of
 * it a row of its mesh the copy took, written with the copy's own by the copies' family, fetched
 * with that cell (`modelInstanceCellRows.ts`): none of it for a model that copies no cell.
 *
 * Where the session composes the rows (`../poses/poseLinks.ts`), each is linked at its local under
 * the object's world, its matrix the session's: a move of the object sends its world alone, a write
 * of copies their rows and locals alone. Otherwise the CPU writes every matrix, in the order the
 * session composes it, `world · (copy · mesh)`. A write visits the copies that may be drawn alone:
 * those below the `count`, and those drawn when last written (`drawnEnds`), never the capacity.
 */

/** The draws of a model's record a model's instances write: its sources, and its world DAG's poses
 *  once drawn. */
type InstanceDraws = Pick<RecordDraws, 'rowed'> & Pick<ModelDraws, 'world'>

/** Scratch: a copy's matrix, its world, a mesh's local under it, and its row. */
const copy = new Float64Array(MATRIX_VALUES),
  placed = new Float64Array(MATRIX_VALUES),
  meshLocal = new Float64Array(MATRIX_VALUES),
  composed = new Float64Array(MATRIX_VALUES)

/** One past the last copy of each model's instances whose rows may be drawn: every row of a copy
 *  at or past it is parked. */
const drawnEnds = new WeakMap<ModelInstances, number>()

/** What every row `model` writes in `source` carries, read once for the run: `hides` the graph
 *  objects it hides, `shown` whether it is, `live` whether its dress shows `source`. */
function sourceRows(
  source: ModelMeshSource,
  model: ModelInstances,
  hides: ReadonlySet<Object3D>,
  shown: boolean,
  live: boolean,
) {
  const { object, local, shown: meshShown, casting, distance } = source.copied(model, hides)
  const own = model.maxDrawDistance
  const max = own > 0 ? own : distance
  return {
    source,
    object,
    rows: source.rows,
    local,
    live: shown && live && meshShown,
    casting: model.castShadow ? casting : casting | SHADOWLESS_ROOT,
    max,
    start: model.instanceStartCullDistance,
  }
}

/** Whether a copy of random number `random` is drawn at the foliage's density `scale`: always at
 *  1, never at 0, else where its number is not above it (the reference's `FClusterBuilder::Init`). */
export const keptAtDensity = (random: number, scale: number) =>
  scale >= 1 || (scale > 0 && random <= scale)

/** The end of the copies that may be drawn once copies `from` to `last` were written, `end` before
 *  and `count` drawn: the count once every copy from it to `end` was written — parked —, else
 *  `end`, or past it to the last copy written drawn. */
const drawnEndAfter = (end: number, count: number, from: number, last: number) =>
  from <= count && last >= end - 1 ? count : clampLowWins(last + 1, end, count)

/**
 * The writer of `model`'s copies in every source of `draws`, shown as `shown` says, each source
 * shown or parked as `shows` says of it (the material the object wears), at the foliage's density
 * `density` (`keptAtDensity`, where the object scales with it), what the object hides and the
 * sources' facts read once: `write(from, to)` writes copies `from` to `to` that may be drawn and
 * returns the last written. With `links`, each copy's rows are linked there at their locals —
 * `S` products a copy, `S` the sources —, their matrices left to the session; otherwise written,
 * `2·S` products, one more for the world DAG's pose.
 */
export function instanceRowsWriter(
  draws: InstanceDraws,
  model: ModelInstances,
  shown: boolean,
  shows: (source: ModelMeshSource) => boolean,
  density: number,
  links?: PlacementLink[],
) {
  const scale = model.enableDensityScaling ? density : 1
  const first = placementIndex(model),
    count = model.count,
    { array: matrices, count: capacity } = model.instanceMatrix,
    world = model.matrixWorld.elements
  const hides = placementHides(model)
  const sources = draws.rowed.map((source) =>
    sourceRows(source, model, hides, shown, shows(source)),
  )
  const cell = families.modelCopies.get()?.cellRowsWriter(model, hides, shown, links)
  const pose = draws.world,
    randoms = model.instanceRandoms
  return (asked: number, to: number) => {
    const end = drawnEnds.get(model) ?? 0,
      from = Math.max(0, asked),
      last = Math.min(to, capacity - 1, Math.max(count, end) - 1)
    // The locals linked, one block for the run: each link a view of it, read during the link.
    const locals = sources.length * MATRIX_VALUES + (cell?.locals ?? 0)
    const block = links && new Float64Array(Math.max(0, last - from + 1) * locals)
    let held = 0
    for (let at = from; at <= last; at++) {
      copyMatrix4(copy, matrices, 0, at * MATRIX_VALUES)
      if (pose && !links) multiplyMatrix4(placed, world, copy)
      const row = first + at,
        drawn = at < count && keptAtDensity(randoms[at], scale)
      for (const source of sources) {
        const local = block ? block.subarray(held, (held += 16)) : meshLocal
        multiplyMatrix4(local, copy, source.local as Float64Array)
        if (links) links.push({ rows: source.rows, index: row, local })
        const matrix = links ? null : multiplyMatrix4(composed, world, local)
        source.source.draw(row, source.object)
        writePlacementRow(source.rows, row, matrix, source.live && drawn, source.casting)
        seatMaxDrawDistance(source.rows, row, source.max, true)
        seatInstanceData(source.rows, row, randoms[at], source.start, source.max)
      }
      if (cell) held = cell.write(at, copy, world, drawn, block, held, randoms[at])
      if (!pose) continue
      const own = matrices.subarray(at * MATRIX_VALUES, (at + 1) * MATRIX_VALUES)
      if (links) links.push({ rows: pose.rows, index: row, local: own })
      pose.write(row, links ? null : placed, shown && drawn, !links)
    }
    drawnEnds.set(model, drawnEndAfter(end, count, from, last))
    return last
  }
}

/** Every row `model`'s run holds in `draws` parked, none read from it, each drawing the file's
 *  mesh again, and the rows it took of its model's one cell given back: the object destroyed. */
export function parkInstanceRows(draws: InstanceDraws, model: ModelInstances) {
  const first = placementIndex(model),
    end = first + placementRows(model)
  for (const source of draws.rowed) {
    source.forget(first, end)
    clearInstanceData(source.rows, first, end)
  }
  draws.world?.rows.live.fill(0, first, end)
  const copies = families.modelCopies.get()
  // The rows it took of its model's one cell carry no copy's data for their next owner.
  copies?.eachCellRow(model, 0, end - first - 1, ({ rows }, at) =>
    clearInstanceData(rows, at, at + 1),
  )
  copies?.giveCellRows(model)
  drawnEnds.delete(model)
}
