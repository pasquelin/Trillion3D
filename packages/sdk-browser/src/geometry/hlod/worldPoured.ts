/**
 * THE HLOD 0 CELLS THAT HOLD WHAT A WORLD ACTOR POURED (docs/FORMAT.md, World HLOD): what the
 * diagnostics name an actor's cells by (`world.diagnostic.hlodCellsOf`). A table read whole lists
 * them (`WorldRoots.objects`); a world on its index has them in a section of its binary, which no
 * image needs: it is read on the first question, its digest checked, and kept.
 */
import { readWorldActors } from '../../../../sdk-core/src/manifest/worldRootsIndex.ts'
import { waited } from '../../../../sdk-core/src/runtime/sharedRead.ts'
import type { WorldRoots } from '../../../../sdk-core/src/manifest/worldRoots.ts'
import type { StreamPage } from '../streaming/types.ts'
import type { IndexedWorld } from './worldHeads.ts'
import { rangePage } from './worldRuns.ts'

/** The ranks of the HLOD 0 cells that hold an object world actor `actor` (its `extras.actor`)
 *  poured, ascending; none for an actor the world does not name. One whose `signal` aborts while the
 *  section is read stops waiting: no session may come to read it. */
export type PouredBy = (actor: string, signal?: AbortSignal) => Promise<Iterable<number>>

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

/** What the world actors' section of a world on its index names, read by `file` once
 *  whoever asks meanwhile, and again after a read that failed. */
export function pouredInSection(
  { header, url }: Pick<IndexedWorld, 'header' | 'url'>,
  file: (page: StreamPage) => Promise<Uint8Array>,
): PouredBy {
  let named: Promise<ReturnType<typeof readWorldActors>> | undefined
  const read = async () => readWorldActors(await file(rangePage(url, header.actors)), header)
  return async (actor, signal) => {
    if (header.worldActors === 0) return []
    signal?.throwIfAborted()
    named ??= read().catch((error: unknown) => {
      named = undefined
      throw error
    })
    return (await waited(named, signal)).find(({ id }) => id === actor)?.cells ?? []
  }
}
