/**
 * THE HLOD 0 CELLS THAT HOLD WHAT A WORLD ACTOR POURED (docs/FORMAT.md, World HLOD): what the
 * diagnostics name an actor's cells by (`world.diagnostic.hlodCellsOf`). A table read whole lists
 * them (`WorldRoots.objects`); a world on its index has them in a section of its binary, which no
 * image needs: it is read on the first question, its digest checked, and kept.
 */
import { readWorldActors } from '../../../../sdk-core/src/manifest/worldRootsIndex.ts'
import type { WorldRoots } from '../../../../sdk-core/src/manifest/worldRoots.ts'
import type { StreamPage } from '../streaming/types.ts'
import type { IndexedWorld } from './worldHeads.ts'
import { rangePage } from './worldRuns.ts'

/** The ranks of the HLOD 0 cells that hold an object world actor `actor` (its `extras.actor`)
 *  poured, ascending; none for an actor the world does not name. */
export type PouredBy = (actor: string) => Promise<readonly number[]>

/** What `table` lists, read whole: none before version 39. */
export function pouredInTable({ objects, worldActors }: WorldRoots): PouredBy {
  const { actorStart, actors } = objects
  return async (actor) => {
    const rank = worldActors.indexOf(actor),
      cells: number[] = []
    if (rank < 0) return cells
    for (let cell = 0; cell + 1 < actorStart.length; cell++)
      if (actors.subarray(actorStart[cell], actorStart[cell + 1]).includes(rank)) cells.push(cell)
    return cells
  }
}

/** What the world actors' section of a world on its index names, read by `file`. */
export function pouredInSection(
  { header, url }: Pick<IndexedWorld, 'header' | 'url'>,
  file: (page: StreamPage) => Promise<Uint8Array>,
): PouredBy {
  let named: ReturnType<typeof readWorldActors> | undefined
  return async (actor) => {
    if (header.worldActors === 0) return []
    named ??= readWorldActors(await file(rangePage(url, header.actors)), header)
    return named.find(({ id }) => id === actor)?.cells ?? []
  }
}
