// The tables the engine's own writers of a row's source write, held as a session holds them — a
// world's batches (`../../session/world/seats.ts`), a loaded model's mesh source
// (`ModelMeshSource`), a partition's placed mesh (`../../geometry/partition/placements.ts`) —, the
// roots that read each of their rows, parked as their row is, and meshes at their own world; and a
// read of the primed draw's far-field set checked against the walk of every root (`oracle`).
import assert from 'node:assert/strict'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { mulberry32, type Random } from '../../../../math/src/sequence/random.ts'
import { BOX_VALUES } from '../../../../math/src/geometry/box.ts'
import {
  createPlacementRows,
  placementWorld,
  seatSourceColumn,
  type PlacementRows,
} from '../../placement/rows/rows.ts'
import type { Batch, BatchState } from '../../session/world/seats.ts'
import { ModelMeshSource } from '../../session/world/models/modelMeshSource.ts'
import type { PageMesh } from '../../geometry/pages/pageMesh.ts'
import {
  placedMesh,
  sizeRows,
  type PlacedMesh,
  type RowLink,
} from '../../geometry/partition/rows.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { farFieldOf, type FarField } from './primeFarField.ts'
import { oracle, pagesOf, rootOf, runtimeOf } from './primeFarField.fixture.ts'

export type Root = ClusterRoot<PageRec>

/** What a test drives: the runtime whose roots read the tables; the meshes the writers seat, draw
 *  and flag, one in three far-field; a world's two batches and their state; a model's mesh source,
 *  which draws `meshes[1]` where a row draws the file's mesh; a partition's placed mesh and its one
 *  link, placed under `PLACED_RANK`. */
export type World = {
  rt: WebgpuPagesRuntime
  random: Random
  meshes: Mesh[]
  state: BatchState
  batches: readonly [Batch, Batch]
  model: ModelMeshSource
  placed: PlacedMesh
  link: RowLink
}

/** The partition's mesh rank. */
export const PLACED_RANK = 1

/** The roots a world's cut walks. */
export const rootsOf = (world: World) => world.rt.layout.selectionRoots as Root[]

/** The tables a world's rows lie in, as they stand: its batches', its model's, its partition's. */
export const tablesOf = (world: World): PlacementRows[] => [
  world.batches[0].rows!,
  world.batches[1].rows!,
  world.model.rows,
  world.link.placements!,
]

/** A root of row `index` of `rows` on `pages`, parked as its row is, a world box of its own. */
export const rowRoot = (rows: PlacementRows, index: number, pages: PageRec[]) =>
  ({
    world: placementWorld(rows, index),
    worldBox: new Float64Array(BOX_VALUES),
    pages,
    placement: { rows, index },
    parked: rows.live[index] === 0,
  }) as unknown as Root

/** A world's batch of `capacity` rows, each free, its rows' sources its owners (`batches.ts`). */
function batchOf(capacity: number) {
  const owners = new Array<Mesh | null>(capacity).fill(null),
    rows = createPlacementRows(capacity, owners)
  const free = Array.from({ length: capacity }, (_, k) => capacity - 1 - k)
  return { rows, owners, free, wearers: new Set(), cut: {}, way: '' } as unknown as Batch
}

/** The state a world's batches share, telling nothing. */
const stateOf = () =>
  ({
    seats: new Map(),
    next: new Map(),
    short: new Set(),
    unseen: new Set(),
    emptied: new Set(),
    batches: new Map(),
    cells: new WeakSet(),
    rowChanges: 0,
    touched() {},
    hidden() {},
    released() {},
  }) as unknown as BatchState

/** A partition's placed mesh whose streamed nodes draw some rows (`placed.ts`), its rows sized to
 *  `capacity` (`sizeRows`), then drawn from its column: a growth after is what keeps it. */
function partitionOf(capacity: number) {
  const link: RowLink = { meshes: PLACED_RANK, primitives: 0 },
    column: (Mesh<object> | null)[] = []
  const placed = placedMesh([link], [], [column])
  sizeRows(new Map([[PLACED_RANK, placed]]), new Map([[PLACED_RANK, capacity]]))
  seatSourceColumn(link.placements!, column)
  return { link, placed }
}

/** A world drawn from `seed`: its tables of `capacity` rows, a root a row, on one page list a
 *  table that names no node, and three meshes at their own world, the first far-field. */
export function worldOf(seed: number, capacity = 8): World {
  const meshes = Array.from({ length: 9 }, (_, k) => {
    const mesh = new Mesh()
    mesh.farField = k % 3 === 0
    return mesh
  })
  const model = new ModelMeshSource(meshes[1] as unknown as PageMesh, { meshes: 0, primitives: 0 })
  model.rows = model.grown(capacity)
  const rt = runtimeOf()
  const batches = [batchOf(capacity), batchOf(capacity)] as const,
    { link, placed } = partitionOf(capacity),
    random = mulberry32(seed)
  const world: World = { rt, random, meshes, state: stateOf(), batches, model, placed, link }
  const roots = rootsOf(world)
  for (const rows of tablesOf(world)) {
    const pages = pagesOf()
    for (let index = 0; index < rows.capacity; index++) roots.push(rowRoot(rows, index, pages))
  }
  for (let k = 6; k < 9; k++) roots.push(rootOf(pagesOf(meshes[k])))
  return world
}

/** The set of `world`'s runtime — a world's, a session's — read and checked against the walk of
 *  every root at `at`: its count, its bits, and — after `before`, the last read of both — the
 *  record and the array read before exactly where the walk's is. Both reads, side by side. */
export function readAgainst(
  world: { rt: WebgpuPagesRuntime },
  at: string,
  before?: { got: FarField; want: FarField },
) {
  const got = farFieldOf(world.rt),
    want = oracle(world.rt)
  assert.equal(got.count, want.count, `${at}: the count`)
  assert.deepEqual(got.bits, want.bits, `${at}: the bits`)
  if (before) {
    assert.equal(got === before.got, want === before.want, `${at}: the record read before`)
    assert.equal(got.bits === before.got.bits, want.bits === before.want.bits, `${at}: the array`)
  }
  return { got, want }
}
