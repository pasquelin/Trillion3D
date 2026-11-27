// What the far-field test reads its scenes and its oracle from: the former walk of every root, kept
// whole with the resolver it calls; the scenes drawn from fixed seeds, runs of roots on tables of
// rows (shared page lists, roots of no row inside a run, tables grown) and on nodes of their own;
// the count of each sort of case a scene plays; and the comparisons of a read against the oracle's.
import { nodeWrites } from '../../../../sdk-core/src/scene/core/nodeEdits.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { mulberry32, type Random } from '../../../../math/src/sequence/random.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { sameRange, sameValues } from '../../../../math/src/matrix/matrixElements.ts'
import { rootSource as engineSource } from '../../placement/hidden.ts'
import {
  createPlacementRows,
  growPlacementRows,
  rowColumn,
  rowFarFieldMoves,
  seatFarField,
  type PlacementOf,
  type PlacementRows,
} from '../../placement/rows/rows.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { FarField } from './primeFarField.ts'

/** The former resolver, kept whole as the oracle's text. The engine's (`engineSource`, the
 *  `rootSource` of `../../placement/hidden.ts`), written with its parts, names the nodes this
 *  names. */
const oracleSource = <T extends { drawSource?: { node?: Object3D } }>(
  root: ClusterRoot<T>,
): Object3D | undefined =>
  root.pages[0]?.drawSource?.node ??
  root.placement?.rows.sources?.[root.placement.index] ??
  undefined

type OracleRead = {
  roots: number
  epoch: number
  writes: number
  revision: number
  rows: number
  held: FarField
}
const oracleReads = new WeakMap<object, OracleRead>()
const rowFarField = (placement: PlacementOf | undefined) =>
  !!placement && placement.rows.farField?.[placement.index] === 1
const sameBits = (a: Uint32Array | undefined, b: Uint32Array | undefined) =>
  a === b || (!!a && !!b && sameValues(a, b))

/** The oracle: every root read through `oracleSource` and its row, new words at each read. */
export function oracle(rt: WebgpuPagesRuntime): FarField {
  const roots = rt.layout.selectionRoots,
    epoch = rt.layout.ranksEpoch,
    writes = nodeWrites(),
    revision = rt.run.gate.revisions.scene,
    rows = rowFarFieldMoves()
  const read = oracleReads.get(rt)
  if (
    read &&
    read.roots === roots.length &&
    read.epoch === epoch &&
    read.writes === writes &&
    read.revision === revision &&
    read.rows === rows
  )
    return read.held
  const words = Math.max(1, ceilDiv(roots.length, 32)),
    bits = new Uint32Array(words).fill(0xffffffff)
  const used = roots.length - 32 * (words - 1)
  if (used < 32) bits[words - 1] = used > 0 ? (1 << used) - 1 : 0
  let count = 0
  for (let rank = 0; rank < roots.length; rank++) {
    if (!oracleSource(roots[rank])?.farField && !rowFarField(roots[rank].placement)) continue
    bits[rank >> 5] &= ~(1 << (rank & 31))
    count++
  }
  const before = read?.held
  const same =
    before && before.count === count && sameBits(before.bits, count > 0 ? bits : undefined)
  const held: FarField = same ? before : { bits: count > 0 ? bits : undefined, count }
  oracleReads.set(rt, { roots: roots.length, epoch, writes, revision, rows, held })
  return held
}

/** A placement's own object of a model's mesh: its flag is its node's (`PlacedRow.farField`). */
class Placed {
  readonly node: Object3D
  constructor(node: Object3D) {
    this.node = node
  }
  get farField() {
    return this.node.farField
  }
}

/** The sorts of case the scenes must play: `sharedPages`, `unplacedInRun`, `grownTable` and
 *  `shrunk` counted where the roots are read (`tally`), `nodeInPlace` and `permuted` where they
 *  are played (the test's `CHANGES`). */
export const SORTS = [
  'sharedPages',
  'unplacedInRun',
  'grownTable',
  'nodeInPlace',
  'permuted',
  'shrunk',
] as const
type Seen = Record<(typeof SORTS)[number], number>
export const unseen = (): Seen => ({
  sharedPages: 0,
  unplacedInRun: 0,
  grownTable: 0,
  nodeInPlace: 0,
  permuted: 0,
  shrunk: 0,
})

type Root = ClusterRoot<PageRec>
export type Scene = {
  rt: WebgpuPagesRuntime
  random: Random
  nodes: Object3D[]
  tables: PlacementRows[]
  /** The page list of the roots that pad the tail: its node never flagged nor changed. */
  pads: PageRec[]
  seen: Seen
}

export const rootOf = (pages: PageRec[], placement?: PlacementOf) =>
  ({ world: { elements: [] }, pages, boxes: true, placement }) as unknown as Root
export const pagesOf = (node?: Object3D) => [{ drawSource: { node } }] as unknown as PageRec[]

/** A new node of `scene`, flagged one time in five. */
export function nodeOf(scene: Scene) {
  const node = scene.random() < 0.5 ? new Mesh() : new Object3D()
  node.farField = scene.random() < 0.2
  scene.nodes.push(node)
  return node
}

/** The source of a row: the model's mesh it shares, an object of its own, or none. */
function sourceOf(scene: Scene, shared: Mesh) {
  const pick = scene.random()
  if (pick < 0.5) return shared
  if (pick < 0.9) return new Placed(nodeOf(scene)) as unknown as Mesh<object>
  return null
}

/** The pages of a run: at times those of the run it follows — two tables on one page list —, else
 *  new ones with no node, the mesh's, or none. */
function runPages(scene: Scene, last: Root | undefined) {
  if (last?.placement && scene.random() < 0.3) return last.pages
  const kind = scene.random()
  return kind < 0.1 ? [] : pagesOf(kind < 0.3 ? nodeOf(scene) : undefined)
}

/** `rows` grown (`growPlacementRows`): a table of its own that shares its sources. */
function grownOf(scene: Scene, rows: PlacementRows) {
  const grown = growPlacementRows(rows, rows.capacity + 1 + Math.floor(scene.random() * 8))
  scene.tables.push(grown)
  return grown
}

/** A run of roots of one table of rows, its pages shared, its rows from `split` on at times on the
 *  table grown, a root of no row at times before row `lone`. */
function runOf(scene: Scene, into: Root[]) {
  const { random } = scene,
    capacity = 1 + Math.floor(random() * 40),
    rows = createPlacementRows(capacity),
    shared = nodeOf(scene) as Mesh
  if (random() < 0.9) rows.sources = Array.from({ length: capacity }, () => sourceOf(scene, shared))
  if (random() < 0.3) rowColumn(rows, 'drawDistance')
  if (random() < 0.4) for (let i = 0; i < capacity; i++) seatFarField(rows, i, random() < 0.3)
  scene.tables.push(rows)
  const pages = runPages(scene, into[into.length - 1]),
    tail = random() < 0.2 ? grownOf(scene, rows) : rows,
    split = Math.floor(random() * capacity),
    lone = random() < 0.2 ? Math.floor(random() * capacity) : -1
  for (let index = 0; index < capacity; index++) {
    if (index === lone) into.push(rootOf(random() < 0.5 ? pages : pagesOf(nodeOf(scene))))
    into.push(rootOf(pages, { rows: index < split ? rows : tail, index }))
  }
}

/** Roots in runs of rows and of nodes at their own world, as a collection lays them. */
export function rootsOf(scene: Scene, runs: number) {
  const roots: Root[] = []
  for (let k = 0; k < runs; k++) {
    if (scene.random() < 0.6) runOf(scene, roots)
    else
      for (let n = 1 + Math.floor(scene.random() * 6); n > 0; n--)
        roots.push(rootOf(pagesOf(nodeOf(scene))))
  }
  return roots
}

/** A scene of `runs` runs, a node and a table of rows aside that its changes may pick too. */
export function sceneOf(seed: number, runs: number, seen = unseen()): Scene {
  const rt = {
    layout: { selectionRoots: [], ranksEpoch: 0 },
    run: { gate: { revisions: { scene: 0 } } },
  } as unknown as WebgpuPagesRuntime
  const tables = [createPlacementRows(1)],
    pads = pagesOf(new Object3D()),
    scene: Scene = { rt, random: mulberry32(seed), nodes: [], tables, pads, seen }
  nodeOf(scene)
  rt.layout.selectionRoots = rootsOf(scene, runs)
  return scene
}

/** One of `list`, drawn from `random`. */
export const pick = <T>(random: Random, list: readonly T[]) =>
  list[Math.floor(random() * list.length)]

/** Whether each root names the node the copied resolver names. */
export const sameNodes = (roots: readonly Root[]) =>
  roots.every((root) => engineSource(root) === oracleSource(root))

/** The sorts of case the roots read hold, counted into `seen`; and the set read, when it is the one
 *  before cut back under a word, its count and its words before the cut the same. */
export function tally(
  roots: readonly Root[],
  before: FarField | undefined,
  after: FarField,
  seen: Seen,
) {
  for (let rank = 1; rank < roots.length; rank++) {
    const a = roots[rank - 1].placement,
      b = roots[rank].placement,
      c = rank + 1 < roots.length ? roots[rank + 1].placement : undefined
    if (a && b && a.rows !== b.rows) {
      if (a.rows.sources && a.rows.sources === b.rows.sources) seen.grownTable++
      else if (roots[rank - 1].pages === roots[rank].pages) seen.sharedPages++
    }
    if (!b && a && c && a.rows === c.rows) seen.unplacedInRun++
  }
  if (!before?.bits || !after.bits || before.count !== after.count) return
  const size = after.bits.length
  if (before.bits.length > size && sameRange(before.bits, after.bits, size)) seen.shrunk++
}
