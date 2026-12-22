import { filedCell, placementCell } from '../../partition/rowCells.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { boxEmpty, boxExpandByPoint } from '../../../../../math/src/geometry/box.ts'
import { atOnce } from '../../../frame/scheduling.ts'
import type { DagRoot } from '../types.ts'
import { sortSteps } from './sortSteps.ts'

/** THE PLACEMENT TREE'S ORDER (`placementTree.ts`): a partition's rows by the cell they lie in,
 *  each cell's in groups of their own, then its rows no cell holds, then the Morton curve of the
 *  other placements' translations, then the HLOD actors, layer by layer. */

/** Bits a coordinate takes in a Morton code: three of them hold in a double's integer with the
 *  rank beside them, up to `2 ** (53 - 3 * MORTON_BITS)` placements. */
const MORTON_BITS = 10

/** What the order reads of a placement: its world, its row, and for an HLOD actor its layer and its
 *  box. */
export type Ordered = Pick<DagRoot, 'world' | 'placement' | 'hlod' | 'localBox'>

/**
 * The key a partition's row placement `w` gathers by in the tree (`../tree/treeSeats.ts`): the
 * placement of its model whose cell placed it (`RowCell.instance`) with that cell — two placements
 * of one partitioned model number their cells alike —, or for a row of an HLOD cell's instanced
 * actor (`RowCell.actor`) the instance with that HLOD cell, apart from every cell's key. None for a
 * row no cell holds, a copy of a model's one cell (`../../partition/cellCopies.ts`) or any other
 * placement. Exact in a double for cell and HLOD cell numbers below 2³¹ and instances below 2²¹.
 */
export function seatKey(roots: readonly Ordered[], w: number) {
  const at = filedCell(placementCell(roots[w]?.placement))
  if (!at) return undefined
  const instance = (at.instance ?? 0) * 2 ** 32
  return at.actor === undefined ? instance + 2 * at.cell : instance + 2 * at.hlod + 1
}

/** Whether placement `w` is a row of a partition (`PlacementRows.cells`, made with its rows by
 *  `placedMesh`): one a cell, an HLOD cell's instanced actor or a copy may hold, parked while none
 *  does. Never an actor of the world's HLOD: its seat is last in the order, past what a ray walks
 *  (`TREE_RAY_COUNT`), and no row may trade into it. */
export const partitionRow = (roots: readonly Ordered[], w: number) =>
  !roots[w]?.hlod && !!roots[w]?.placement?.rows.cells

/**
 * The tree's order of `members`, laid from a slot that starts a group of `span`: a partition's rows
 * by their key (`seatKey`), each key's run closed by spare rows — a partition's rows no one holds —
 * up to the end of its last group, so no group holds two keys while spare rows last; then the spare
 * rows left, whole groups a cell can claim (`../tree/treeSeats.ts`); then every other placement on
 * the Morton curve of its translation over the box that holds them, side by side as they stand; the
 * HLOD actors last, whose boxes are a cell's, a layer after the other, each on the curve of its
 * actors' centres — their pages are world-space, their translation their model's.
 */
export const placementOrder = (...asked: Parameters<typeof orderSteps>) =>
  atOnce(orderSteps(...asked))

/** The members one step of the order reads. */
const PIECE = 512

/** `placementOrder` in steps, a few members read or sorted each: for a cut packed between the frames. */
export function* orderSteps(
  roots: readonly Ordered[],
  members: number[],
  span: number,
): Generator<void, Uint32Array> {
  const rankBits = 53 - 3 * MORTON_BITS
  if (roots.length > 2 ** rankBits) return Uint32Array.from(members)
  const keyed: number[] = [],
    keys: number[] = [],
    spare: number[] = [],
    free: number[] = [],
    actors: number[][] = []
  let read = 0
  for (const w of members) {
    if (++read % PIECE === 0) yield
    const { hlod } = roots[w]
    if (hlod) {
      ;(actors[hlod.layer] ??= []).push(w)
      continue
    }
    const key = seatKey(roots, w)
    if (key !== undefined) {
      keyed.push(w)
      keys.push(key)
    }
    // A partition's row no cell, actor or copy holds now is spare.
    else (partitionRow(roots, w) && !placementCell(roots[w].placement) ? spare : free).push(w)
  }
  // Positions in `keyed` by key, then placement.
  const ranked = Uint32Array.from(keyed.keys())
  yield* sortSteps(
    ranked,
    (a, b) => keys[a] < keys[b] || (keys[a] === keys[b] && keyed[a] < keyed[b]),
  )
  const order = new Uint32Array(members.length)
  let at = 0,
    s = 0
  ranked.forEach((i, k) => {
    order[at++] = keyed[i]
    if (k + 1 < ranked.length && keys[ranked[k + 1]] === keys[i]) return
    while (at % span && s < spare.length) order[at++] = spare[s++]
  })
  while (s < spare.length) order[at++] = spare[s++]
  // A layer no actor is of leaves a hole in the list, which it skips.
  actors.unshift(free)
  for (const list of actors) {
    if (!list) continue
    order.set(yield* mortonOrder(roots, list, rankBits), at)
    at += list.length
  }
  return order
}

/** Where placement `root` stands on axis `a`: its translation, or an HLOD actor's centre. */
function standsAt({ world: { elements: e }, hlod, localBox }: Ordered, a: number) {
  if (!hlod || !localBox) return e[12 + a]
  let at = e[12 + a]
  for (let k = 0; k < 3; k++) at += (e[4 * k + a] * (localBox[k] + localBox[3 + k])) / 2
  return at
}

/** `members` sorted on the Morton curve of where they stand over the box that holds them. */
function* mortonOrder(
  roots: readonly Ordered[],
  members: number[],
  rankBits: number,
): Generator<void, number[]> {
  const box = new Float64Array(6)
  boxEmpty(box, 0)
  for (const [k, w] of members.entries()) {
    if (k % PIECE === PIECE - 1) yield
    boxExpandByPoint(box, 0, standsAt(roots[w], 0), standsAt(roots[w], 1), standsAt(roots[w], 2))
  }
  const cells = 2 ** MORTON_BITS - 1,
    keys = new Float64Array(members.length)
  for (const [k, w] of members.entries()) {
    if (k % PIECE === PIECE - 1) yield
    let code = 0
    for (let a = 0; a < 3; a++) {
      const span = box[3 + a] - box[a],
        q = span > 0 ? Math.floor(((standsAt(roots[w], a) - box[a]) / span) * cells) : 0
      code += spread(clamp(q || 0, 0, cells)) * 2 ** a
    }
    keys[k] = code * 2 ** rankBits + w
  }
  yield* sortSteps(keys)
  return Array.from(keys, (key) => key % 2 ** rankBits)
}

/** `q`'s bits spread three apart, the first at bit 0: one axis of a Morton code. */
function spread(q: number) {
  let code = 0
  for (let bit = 0; bit < MORTON_BITS; bit++) if (q & (1 << bit)) code += 2 ** (3 * bit)
  return code
}
