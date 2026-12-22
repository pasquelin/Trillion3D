/**
 * THE WORLD'S TABLE OF AN INDEX READ WHOLE (docs/FORMAT.md, World HLOD, version 41).
 *
 * Every reader of the chain takes `WorldRoots`: from version 41 on it is made of the cells' entries
 * (`worldRootsIndex.ts`), with no head read. The bundles are counted cell after cell, a cell's root
 * bundles first and its rows' last, so each one's world rank is known from the entries alone; what
 * a bundle is — its range, its digest, its pages — comes with its cell's head
 * (`worldRootsHead.ts`), and is in `bundles` only while who holds the head keeps it there.
 *
 * Cost: one walk of the entries; held, the chain's columns and a list of ranks a cell.
 */
import { CHAIN_ACTOR, refuseWorldRoots, type WorldRoots } from './worldRoots.ts'
import {
  standingChildren,
  type readWorldActors,
  type WorldRootsEntry,
  type WorldRootsHeader,
} from './worldRootsIndex.ts'
import { newChain } from './worldRootsTable.ts'

/** The entries of every cell of `header`'s world by its rank, those of `read`, or `INVALID_CACHE`: a
 *  cell missing or listed twice, or fewer children than a cell states. */
export function everyEntry(header: WorldRootsHeader, read: readonly WorldRootsEntry[]) {
  const entries = new Array<WorldRootsEntry>(header.cells)
  for (const entry of read) {
    if (entries[entry.cell]) refuseWorldRoots(`HLOD cell ${entry.cell} listed twice`)
    entries[entry.cell] = entry
  }
  if (read.length !== header.cells) refuseWorldRoots(`${read.length} of ${header.cells} cells`)
  const standing = standingChildren(entries)
  for (const { cell, children } of entries)
    if ((standing.get(cell) ?? 0) !== children) refuseWorldRoots(`HLOD cell ${cell} children`)
  return entries
}

/** The world actors that poured each of the `cells` HLOD cells' objects, their lists run end to end
 *  (`WorldRoots.objects`). */
function actorsByCell(cells: number, worldActors: ReturnType<typeof readWorldActors>) {
  const lists: number[][] = Array.from({ length: cells }, () => [])
  worldActors.forEach((actor, rank) => actor.cells.forEach((cell) => lists[cell].push(rank)))
  const actorStart = new Uint32Array(cells + 1)
  lists.forEach((list, cell) => (actorStart[cell + 1] = actorStart[cell] + list.length))
  return { actorStart, actors: Uint32Array.from(lists.flat()) }
}

/** The table of `header`'s world, `entries` its cells by rank (`everyEntry`), `worldActors` those its
 *  section names (`readWorldActors`). It holds no bundle, no page and no node: a cell's come with its
 *  head. */
export function indexedWorldRoots(
  header: WorldRootsHeader,
  entries: readonly WorldRootsEntry[],
  worldActors: ReturnType<typeof readWorldActors> = [],
): WorldRoots {
  const { version, payload, cells, clusters } = header,
    chain = newChain(cells),
    rows = { bundle: new Int32Array(cells).fill(-1), count: new Uint32Array(cells) }
  let first = 0
  const hlod = entries.map((entry) => {
    const { cell, rootBundles, bundles } = entry,
      { parent, level, actorLevel, grid, rung, warmup } = entry
    const held = Array.from({ length: rootBundles }, (_, k) => first + k)
    if (entry.rows > 0) {
      rows.count[cell] = entry.rows
      rows.bundle[cell] = first + bundles - 1
      held.push(rows.bundle[cell])
    }
    first += bundles
    chain.parent[cell] = parent
    chain.level[cell] = level
    chain.actorLevel[cell] = actorLevel
    chain.grid[cell] = grid
    chain.rung[cell] = rung
    chain.actor[cell] = bundles > 0 ? CHAIN_ACTOR.built | (warmup ? CHAIN_ACTOR.warmup : 0) : 0
    chain.bounds.set(entry.bounds, 6 * cell)
    chain.content.set(entry.content, 6 * cell)
    return held
  })
  const bundles: WorldRoots['bundles'] = []
  bundles.length = first
  return {
    ...{
      version,
      payload,
      bundles,
      hlod,
      chain,
      rows,
      worldActors: worldActors.map(({ id }) => id),
    },
    pages: { count: clusters, at: (page) => refuseWorldRoots(`page ${page} before its head`) },
    objects: {
      nodeStart: new Uint32Array(cells + 1),
      nodes: new Uint32Array(0),
      ...actorsByCell(cells, worldActors),
    },
  }
}
