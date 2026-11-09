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
 * The cells that stand for one world actor (`world.diagnostic.hlodCellsOf`) are read from the chain
 * alone, as its cook wrote them (`WorldRoots.objects`, `worldActors`): no ray, no placement.
 *
 * Cost: O(cells under it) for the chain, O(rows placed) for the objects, nothing kept; an actor's
 * cells O(cells + the cells' actor lists).
 */
import type { HlodHit } from '../../api/query/types.ts'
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

/** @internal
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

/** The world roots `models` draw the chain of: the first of theirs, as `rootsOf` reads a model's,
 *  that open a DAG; nothing made on the way. */
function drawnRoots(models: Iterable<LoadedModel>, rootsOf = modelWorldRoots) {
  for (const model of models) for (const roots of rootsOf(model)) if (roots.dag) return roots
  return undefined
}

/** Whether `models` draw an HLOD chain (`world.diagnostic.hlodChain`): a walk of their world
 *  roots, a few per model, nothing made — cheap enough for every frame. */
export const drawsHlodChain = (models: Iterable<LoadedModel>, rootsOf = modelWorldRoots) =>
  !!drawnRoots(models, rootsOf)?.table

/** @internal
 * The cells of `roots`' chain that stand for world actor `actor` (its `extras.actor`), each as
 * `world.diagnostic.hlodCell` shows it (`HlodHit`): the HLOD 0 cells whose objects it poured and
 * every cell above them, at the level their actor draws as — none for a cell whose actor is not
 * built —, an HLOD 0 cell whose actor is of a level above also at level 0, its own rows; only those
 * of `level` when given, by rank. None for an actor the chain does not name, as a table cooked
 * before version 39 names none.
 */
export function cellsOfActor(
  roots: Pick<WorldRoots, 'chain' | 'objects' | 'worldActors'>,
  actor: string,
  level?: number,
): HlodHit[] {
  const rank = roots.worldActors.indexOf(actor)
  if (rank < 0) return []
  const { chain } = roots,
    { actorStart, actors } = roots.objects
  const cells = new Set<number>()
  for (let leaf = 0; leaf + 1 < actorStart.length; leaf++)
    if (actors.subarray(actorStart[leaf], actorStart[leaf + 1]).includes(rank))
      for (let at = leaf; at >= 0 && !cells.has(at); at = chain.parent[at]) cells.add(at)
  const found: HlodHit[] = []
  for (const cell of [...cells].sort((a, b) => a - b)) {
    if (chain.level[cell] === 0 && chain.actorLevel[cell] > 0) found.push({ cell, level: 0 })
    if (chain.actor[cell] & CHAIN_ACTOR.built) found.push({ cell, level: chain.actorLevel[cell] })
  }
  return level === undefined ? found : found.filter((hit) => hit.level === level)
}

/** The cells of the chain `models` draw that stand for world actor `actor` (`cellsOfActor`); none
 *  for a world drawing no chain. */
export function hlodCellsOf(models: Iterable<LoadedModel>, actor: string, level?: number) {
  const table = drawnRoots([...models])?.table
  return table ? cellsOfActor(table, actor, level) : []
}

/** Cell `cell` of the chain `models` draw — the first world roots of theirs that open a DAG —
 *  (`cellInfo`); `null` without such a chain, or for a cell it lacks. */
export function hlodCellInfo(models: Iterable<LoadedModel>, cell: number) {
  const all = [...models]
  const hold = drawnRoots(all)
  if (!hold?.table) return null
  const placed = all.map(
    (model) => [model, modelPartitions(model).filter(({ world }) => world === hold)] as const,
  )
  return cellInfo(hold.table.chain, cell, placed)
}
