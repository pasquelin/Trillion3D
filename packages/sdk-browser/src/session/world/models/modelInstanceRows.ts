import { copyMatrix4, multiplyMatrix4 } from '../../../../../math/src/matrix/matrix4.ts'
import { MATRIX_VALUES } from '../../../../../math/src/batch/strides.ts'
import {
  seatDrawDistance,
  writePlacementRow,
  type PlacementRows,
} from '../../../placement/rows/rows.ts'
import { SHADOWLESS_ROOT } from '../../../visibility/shader/castingMark.ts'
import { placementIndex, placementRows } from './loadedModel.ts'
import type { ModelInstances } from './modelInstances.ts'
import type { ModelMeshSource } from './modelMeshSource.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { placementHides } from './nodeRows.ts'

/**
 * THE ROWS OF A MODEL'S INSTANCES (`modelInstances.ts`). Copy `i` of a run starting at rank `r` is
 * row `r + i` of every source of the model's record: the object's world times the copy's matrix
 * (`placed`), times the mesh's world within the graph — the product a placement's row is
 * (`ModelMeshSource.write`) —, live while the object is shown and the mesh is none it hides of its
 * graph (`placementHides`: a node of its own hidden, or one its file hides), its source the one the
 * object's material dresses it in, and the copy among the `count` drawn; casting as the mesh says,
 * none while the object's `castShadow` is `false`; drawn within the object's `maxDrawDistance`,
 * else the mesh's own, tested per copy. The world DAG's pose row of the copy is `placed` itself.
 * Every row is the CPU's: the session composes none of them, so a move of the object writes them
 * all, a write of copies their rows alone.
 */

/** The draws of a model's record: its sources, and its world DAG's poses once drawn. */
type InstanceDraws = {
  readonly rowed: readonly ModelMeshSource[]
  readonly world?: {
    readonly rows: PlacementRows
    write(row: number, world: Float64Array | null, shown: boolean, matrices?: boolean): void
  }
}

/** Scratch: a copy's matrix, its world, and a mesh's row. */
const local = new Float64Array(MATRIX_VALUES),
  placed = new Float64Array(MATRIX_VALUES),
  composed = new Float64Array(MATRIX_VALUES)
/** The distance a copy's row is drawn within, written in place. */
const reach = { min: 0, max: 0, perInstance: true }

/** What every row `model` writes in `source` carries, read once for the run: `hides` the graph
 *  objects it hides, `shown` whether it is, `live` whether its dress shows `source`. */
function sourceRows(
  source: ModelMeshSource,
  model: ModelInstances,
  hides: ReadonlySet<Object3D>,
  shown: boolean,
  live: boolean,
) {
  const { local, shown: meshShown, casting, distance } = source.copied(hides)
  const own = model.maxDrawDistance
  return {
    rows: source.rows,
    local,
    live: shown && live && meshShown,
    casting: model.castShadow ? casting : casting | SHADOWLESS_ROOT,
    max: own > 0 ? own : distance,
  }
}

/**
 * Writes the rows of copies `from` to `to` of `model` in every source of `draws`, shown as `shown`
 * says, each source shown or parked as `shows` says of it (the material the object wears):
 * `(to − from + 1) · (S + 1)` products of matrices, `S` the sources.
 */
export function writeInstanceRows(
  draws: InstanceDraws,
  model: ModelInstances,
  shown: boolean,
  shows: (source: ModelMeshSource) => boolean,
  from: number,
  to: number,
) {
  const first = placementIndex(model),
    count = model.count,
    matrices = model.instanceMatrix.array,
    world = model.matrixWorld.elements
  const last = Math.min(to, model.instanceMatrix.count - 1)
  const hides = placementHides(model)
  const sources = draws.rowed.map((source) =>
    sourceRows(source, model, hides, shown, shows(source)),
  )
  for (let at = Math.max(0, from); at <= last; at++) {
    copyMatrix4(local, matrices, 0, at * MATRIX_VALUES)
    multiplyMatrix4(placed, world, local)
    const row = first + at,
      drawn = at < count
    for (const source of sources) {
      const matrix = multiplyMatrix4(composed, placed, source.local)
      writePlacementRow(source.rows, row, matrix, source.live && drawn, source.casting)
      reach.max = source.max
      seatDrawDistance(source.rows, row, source.max > 0 ? reach : undefined)
    }
    draws.world?.write(row, placed, shown && drawn)
  }
}

/** Every row `model`'s run holds in `draws` parked, none read from it: the object destroyed. */
export function parkInstanceRows(draws: InstanceDraws, model: ModelInstances) {
  const first = placementIndex(model),
    end = first + placementRows(model)
  for (const { rows } of draws.rowed) rows.live.fill(0, first, end)
  draws.world?.rows.live.fill(0, first, end)
}
