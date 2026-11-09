/**
 * WHAT ONE HLOD CELL'S STAND-IN REPLACES (`world.diagnostic.hlodCellInfo`), read from the chain of
 * HLOD cells the world's session draws (`WorldRoots.chain`) and from what its partitions place now.
 *
 * A world draws one chain: the first of its models' world roots that opens a DAG, as its session
 * picks it (`../engine.ts`). A cell's stand-in replaces the HLOD 0 cells under it — itself for an
 * HLOD 0 cell —, and so the objects their cell files hold. Only the files placed now are read
 * (`../../geometry/partition/cellDraws.ts`, `placedUnder`): an object whose file is not placed —
 * past its grid's range — is not listed. Each object is named as `world.raycast` names a hit on
 * it (`placedNodeOf`), under every placement of the model that draws the chain.
 *
 * Cost: O(cells under it) for the chain, O(rows placed) for the objects, nothing kept.
 */
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { CHAIN_ACTOR, type WorldRoots } from '../../../../sdk-core/src/manifest/worldRoots.ts'
import { cellChildren } from '../../geometry/dag/worlds/worldLinks.ts'
import type { PartitionCells } from '../../geometry/partition/cells.ts'
import {
  modelPartitions,
  modelWorldRoots,
  placedNodeOf,
  type LoadedModel,
} from './models/loadedModel.ts'

/** One HLOD cell of the world's chain (`world.diagnostic.hlodCellInfo`). */
export type HlodCellInfo = {
  /** Its level in the chain: 0 an HLOD 0 cell, whose objects it draws, 1 at least for a cell of
   *  actors (`WorldRoots.chain.level`). */
  level: number
  /** The HLOD level its own actor draws as — what the HLOD view paints it and a hit on it names
   *  (`Intersection.hlod`) —, -1 when none is built of it. */
  actorLevel: number
  /** The cell its actor lies in, -1 for an actor always loaded. */
  parent: number
  /** The cells whose actors lie in it. */
  children: number[]
  /** The HLOD 0 cells under it, itself for an HLOD 0 cell: what its stand-in replaces. */
  leaves: number[]
  /** The objects of those cells the partitions place now, each once, as `world.raycast` names
   *  them; an object whose cell file is not placed now is not listed. */
  objects: Object3D[]
}

/** The HLOD 0 cells under `cell` of `chain`, itself for one, in the chain's order. */
function leavesOf(chain: Pick<WorldRoots['chain'], 'parent' | 'level'>, cell: number) {
  const below = cellChildren(chain.parent),
    leaves: number[] = []
  for (const stack = [cell]; stack.length;) {
    const at = stack.pop()!
    if (chain.level[at] === 0) leaves.push(at)
    stack.push(...below[at])
  }
  return leaves.sort((a, b) => a - b)
}

/**
 * Cell `cell` of `chain` as its stand-in replaces it, the objects named under each placement of
 * `placed` — a model drawing the chain, with its partitions following it —; `null` for a cell the
 * chain lacks.
 */
export function cellInfo(
  chain: Pick<WorldRoots['chain'], 'parent' | 'level' | 'actorLevel' | 'actor'>,
  cell: number,
  placed: Iterable<readonly [LoadedModel, readonly Pick<PartitionCells, 'draws'>[]]>,
): HlodCellInfo | null {
  if (!(Number.isInteger(cell) && cell >= 0 && cell < chain.parent.length)) return null
  const leaves = leavesOf(chain, cell),
    under = new Set(leaves),
    objects = new Set<Object3D>()
  for (const [model, partitions] of placed)
    for (const { draws } of partitions)
      draws.placedUnder(under, (node) => objects.add(placedNodeOf(model, model, node)))
  return {
    level: chain.level[cell],
    actorLevel: chain.actor[cell] & CHAIN_ACTOR.built ? chain.actorLevel[cell] : -1,
    parent: chain.parent[cell],
    children: [...cellChildren(chain.parent)[cell]],
    leaves,
    objects: [...objects],
  }
}

/** Cell `cell` of the chain `models` draw — the first world roots of theirs that open a DAG —
 *  (`cellInfo`); `null` without such a chain, or for a cell it lacks. */
export function hlodCellInfo(models: Iterable<LoadedModel>, cell: number) {
  const all = [...models]
  const hold = all.flatMap(modelWorldRoots).find((roots) => roots.dag)
  if (!hold?.table) return null
  const placed = all.map(
    (model) => [model, modelPartitions(model).filter(({ world }) => world === hold)] as const,
  )
  return cellInfo(hold.table.chain, cell, placed)
}
