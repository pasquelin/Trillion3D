import { multiplyMatrix4 } from '../../../../../math/src/matrix/matrix4.ts'
import { MATRIX_VALUES } from '../../../../../math/src/batch/strides.ts'
import {
  seatDrawDistance,
  seatMaxDrawDistance,
  writePlacementRow,
  type PlacementRows,
} from '../../../placement/rows/rows.ts'
import type { PlacementLink } from '../../../placement/compose/gpuCompose.ts'
import { nodeCasting, SHADOWLESS_ROOT } from '../../../visibility/shader/castingMark.ts'
import type { CopiedNode } from '../../../geometry/partition/cellCopies.ts'
import type { DrawDistance } from '../../../geometry/selection/types.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { ModelInstances } from './modelInstances.ts'
import { copiedCell } from './modelInstanceCell.ts'
import { placedMatrix } from './placementPose.ts'
import { seatInstanceData, type CopyData } from './copyData.ts'

/**
 * THE ROWS OF THE ONE CELL A MODEL'S INSTANCES COPY, written with the copies' own
 * (`modelInstanceRows.ts`), in the copies' family (`modelCopiesCode.ts`): a model its compile
 * partitioned whole into one cell draws that cell at every copy (`modelInstanceCell.ts`), each node
 * of it a row of its mesh the copy took, written as the sources' rows — its local the copy's matrix
 * times the node's pose within the graph (the node it hangs under times its own), live while the
 * object is shown, the copy among the `count` and the node it hangs under, or the streamed node it
 * is drawn from, none it hides; casting as its mesh, shadowless with the object; drawn within the
 * object's `maxDrawDistance`, else at the node's own distances; carrying the copy's random number,
 * its fade and the centre of the whole copy in the node's frame as the copy's own rows do. A slot's material does not reach it, as for the cells'
 * rows of any placement (`placedMaterials.ts`).
 */

/** Scratch: a node's local under a copy, and its row. */
const nodeLocal = new Float64Array(MATRIX_VALUES),
  composed = new Float64Array(MATRIX_VALUES)

/** What every row `model` writes of `node`, a node of the one cell its model is, carries, read
 *  once for the run: its pose within the graph — the node it hangs under as the copies pose it,
 *  times its own —, whether it is shown in each primitive of its mesh — the object shown, the node
 *  it hangs under and the streamed node it is drawn from none of `hides` —, how each casts, and the
 *  distances it is drawn at: the object's `maxDrawDistance` (`own`), else the node's own. */
function cellNodeRows(
  node: CopiedNode,
  model: ModelInstances,
  hides: ReadonlySet<Object3D>,
  shown: boolean,
) {
  const local = new Float64Array(MATRIX_VALUES)
  // The node it hangs under as the copies pose it (`placedMatrix`), else as its file put it.
  const parent = placedMatrix(model, node.parent) ?? node.parent.matrixWorld.elements
  multiplyMatrix4(local, parent, node.local)
  const live = shown && !hides.has(node.parent),
    shadowless = model.castShadow ? 0 : SHADOWLESS_ROOT
  const drawnShown = (at: number) => {
    const drawn = node.drawn?.[at]
    return !drawn || !hides.has(drawn)
  }
  return {
    links: node.mesh.links,
    local,
    live: node.mesh.links.map((_, at) => live && drawnShown(at)),
    casting: node.mesh.nodes.map((host) => nodeCasting(host) | shadowless),
    own: model.maxDrawDistance,
    distance: node.distance,
  }
}

/** Row `row` of `rows` drawn within `own` of the eye, tested at its copy's centre, or — none
 *  (`0`) — at `distance`, its node's own. */
function seatCopyDistance(
  rows: PlacementRows,
  row: number,
  own: number,
  distance: DrawDistance | undefined,
) {
  if (own > 0) seatMaxDrawDistance(rows, row, own, true)
  else seatDrawDistance(rows, row, distance)
}

/**
 * The writer of the rows `model`'s copies took of its model's one cell, shown as `shown` says, what
 * the object hides and the nodes' facts read once; none for a model that took none. `locals` the
 * values each copy links; `write(at, copy, world, drawn, block, held, data)` writes copy `at`,
 * its matrix `copy` under the object's `world`, drawn as `drawn` says, carrying what `data` gives it
 * (`copyData`):
 * with `links`, each row linked there at its local, a view of `block` from `held`, its matrix left
 * to the session; otherwise written. It returns where the next local lies in `block`.
 */
export function cellRowsWriter(
  model: ModelInstances,
  hides: ReadonlySet<Object3D>,
  shown: boolean,
  links?: PlacementLink[],
) {
  const cell = copiedCell(model)
  if (!cell) return undefined
  const nodes = cell.nodes.map((node) => cellNodeRows(node, model, hides, shown))
  // The centre of the whole copy in each node's frame, found at the first copy a write carries.
  let centres: Float64Array[] | undefined
  return {
    locals: nodes.length * MATRIX_VALUES,
    write(
      at: number,
      copy: Float64Array,
      world: Float64Array,
      drawn: boolean,
      block: Float64Array | undefined,
      held: number,
      data: CopyData | undefined,
    ) {
      // The copy's row of each node, the same row in every primitive of its mesh.
      if (data) centres ??= nodes.map(({ local }) => data.centreIn(local))
      for (let n = 0; n < nodes.length; n++) {
        const node = nodes[n],
          index = cell.rows[at * nodes.length + n]
        const local = block ? block.subarray(held, (held += MATRIX_VALUES)) : nodeLocal
        multiplyMatrix4(local, copy, node.local)
        const matrix = links ? null : multiplyMatrix4(composed, world, local)
        for (let k = 0; k < node.links.length; k++) {
          const rows = node.links[k].placements!
          if (links) links.push({ rows, index, local })
          writePlacementRow(rows, index, matrix, node.live[k] && drawn, node.casting[k])
          seatCopyDistance(rows, index, node.own, node.distance)
          if (data) seatInstanceData(rows, index, data.random[at] ?? 0, data.group, centres![n]!)
        }
      }
      return held
    },
  }
}
