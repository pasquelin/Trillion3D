/**
 * THE SOURCE NODES THE PLACED CELLS OF A PARTITION DRAW, which the physics reads to make a body or
 * a collider with the cell that draws its node and let it go with it (`physics/modelBodies.ts`): a
 * node is drawn while a cell with a row for it is placed and draws its source meshes — a placed
 * cell whose main grid cell is no longer wished draws its HLOD 0 actor instead (`proxy`), and
 * draws no node as itself. `changes` counts every move of the set, so a reader looks again only
 * when it moved. Each placed cell knows its HLOD 0 cell: what the stand-ins above it replace is
 * read there (`placedUnder`, `world.diagnostic.hlodCellInfo`).
 */
export function createCellDraws() {
  /** Each placed cell's HLOD 0 cell (-1 for none) and the source node of every row of it. */
  const rows = new Map<number, { leaf: number; sources: Uint32Array }>()
  /** The placed cells whose rows draw as their HLOD 0 actor. */
  const proxied = new Set<number>()
  /** How many placed cells draw each source node as themselves. */
  const counts = new Map<number, number>()
  let changes = 0
  /** Every node of `cell` drawn `by` once more (1) or once less (-1). */
  const count = (cell: number, by: 1 | -1) => {
    for (const node of rows.get(cell)!.sources) {
      const drawn = (counts.get(node) ?? 0) + by
      if (drawn > 0) counts.set(node, drawn)
      else counts.delete(node)
    }
    changes++
  }
  return {
    /** How many times the set of nodes drawn changed. */
    get changes() {
      return changes
    },
    /** Whether a placed cell draws source node `node` as itself. */
    drawn: (node: number) => counts.has(node),
    /** Whether the rows of `cell` draw as its HLOD 0 actor. */
    proxied: (cell: number) => proxied.has(cell),
    /** `cell` placed in HLOD 0 cell `leaf` (-1 for none), its rows drawing `sources`, a source
     *  node a row. */
    place(cell: number, sources: Uint32Array, leaf: number) {
      rows.set(cell, { leaf, sources })
      count(cell, 1)
    },
    /** The source node of every row the cells placed now hold in the HLOD 0 cells `under`, each
     *  told to `visit`: the objects the stand-ins over those cells replace. */
    placedUnder(under: ReadonlySet<number>, visit: (node: number) => void) {
      for (const { leaf, sources } of rows.values())
        if (under.has(leaf)) for (const node of sources) visit(node)
    },
    /** The rows of the placed `cell` draw as its HLOD 0 actor (`proxy`) or as itself. */
    proxy(cell: number, proxy: boolean) {
      if (proxied.has(cell) === proxy) return
      if (proxy) proxied.add(cell)
      else proxied.delete(cell)
      count(cell, proxy ? -1 : 1)
    },
    /** `cell` left. */
    leave(cell: number) {
      if (!proxied.delete(cell)) count(cell, -1)
      rows.delete(cell)
    },
  }
}
