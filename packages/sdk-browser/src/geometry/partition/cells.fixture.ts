import { composeStandIn } from './composeStandIn.fixture.ts'
import { readCellPage } from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import { Group, Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { cellRows, decodeCellFile } from './cellDecode.ts'
import { createPartitionCells, type PartitionCells } from './cells.ts'
import type { CellPrimeIo } from './cellsPrime.ts'
import { paged, type CellRecord } from './paged.fixture.ts'
import { placedMesh, type RowLink, type StreamedMeshes } from './rows.ts'
import { seatSourceColumn, type PlacementRows } from '../../placement/rows/rows.ts'
import type { StreamPage } from '../streaming/types.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

const BASE = 'https://cache.test/key/'

/** The rows the cook lists for the two cells below (`partition/pages/rows.rs`): the first rung
 *  16 m wide, and a window of a rung — one and a half times its side — holds both cells once it
 *  spans the 4 990 m between them, else the near cell's two nodes. */
const LADDER = {
  cube: 16,
  rows: (_: number, total: number, rung: number) => (24 * 2 ** (rung / 2) >= 4990 ? total : 2),
}

/** The grids' loading ranges of `world`: the main and HLOD 0 grids within 2.8 km, so an eye between
 *  the two cells places both, and one at either cell that cell alone, its walk short of the other
 *  (`placedReach`). */
const WORLD_RANGES = [2800, 2800, 5600]

/** Two cells of one mesh, one near the origin and one 5 km away, each in a region page of its
 *  own; each hangs under a core node standing 10 m up, or under the scene root when its `far` or
 *  `near` is null. `drawn` are the host meshes of its two primitives; `ranges` the grids' loading
 *  ranges; `blocking` the ranks of the grids that block on slow streaming; `streamed`, when given,
 *  the meshes the core node streams, which every node a cell places is drawn from. */
export function world(
  far: number | null = 0,
  near: number | null = null,
  drawn: readonly Object3D[] = [],
  ranges: readonly number[] = WORLD_RANGES,
  blocking: readonly number[] = [],
  streamed?: StreamedMeshes,
) {
  const node = (x: number, parent: number | null) => ({
    sourceNode: x.toString(16).padStart(8, '0'),
    parent,
    mesh: 7,
    matrix: null,
    translation: [x, 1, 2],
    rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2],
    scale: [2, 2, 2],
    ...(streamed && { source: true }),
  })
  const bodies: Record<string, unknown> = {
    'near.json': { version: 4, nodes: [node(1, near), node(3, near)] },
    'far.json': { version: 4, nodes: [node(5000, far)] },
  }
  const cell = (url: string, rank: number | null, x: number, nodes: number): CellRecord => ({
    url,
    sha256: '',
    bytes: 1,
    // Under the core node, 10 m up, or at the same place under the root.
    parents: [rank === null ? [null, [x, 0, 0, x + 10, 5, 5]] : [rank, [x, -10, 0, x + 10, -5, 5]]],
    meshes: [[7, nodes]],
    meshPages: [],
  })
  const table = [cell('near.json', near, 0, 2), cell('far.json', far, 5000, 1)]
  // Declared where the core node stands at open: 10 m up.
  const up = ({ parents: [[rank, box]] }: CellRecord) =>
    rank === null ? box : [box[0], box[1] + 10, box[2], box[3], box[4] + 10, box[5]]
  const { partition, files } = paged(table, 1, up, LADDER, ranges, blocking)
  const root = new Group()
  const core = new Object3D()
  core.position.set(0, 10, 0)
  root.add(core)
  const links: RowLink[] = [
    { meshes: 7, primitives: 0 },
    { meshes: 7, primitives: 1 },
  ]
  const placed = placedMesh(links, drawn, streamed && [[], []])
  // Its rows read their sources where its columns lie, as a prepared scene's (`placed.ts`).
  const columns = placed.sources
  if (columns) links.forEach((link, at) => seatSourceColumn(link.placements!, columns[at]))
  const cells = createPartitionCells({
    partition,
    base: BASE,
    root,
    parents: [core],
    meshes: new Map([[7, placed]]),
    streamed,
  })
  const bytes = (url: string) => {
    const name = url.split('/').at(-1)!
    return files.get(name) ?? new TextEncoder().encode(JSON.stringify(bodies[name]))
  }
  return { cells, links, root, core, bytes, node, files }
}

/** Reads a cell file into its rows on this thread, by the page worker pool's own task. */
export const decodeHere = async (bytes: Uint8Array, url?: string) =>
  cellRows(decodeCellFile(bytes.slice().buffer as ArrayBuffer, url))

/** Opens `cells` as a session does before its first frame, for a camera at `eye`, reading every
 *  file through `bytes` on this thread — or joins them to a session already `running`; the bytes
 *  read. */
export const opened = (
  cells: PartitionCells,
  bytes: (url: string) => Uint8Array,
  owned = true,
  eye: ArrayLike<number> = [0, 0, 0],
  running?: CellPrimeIo['running'],
) => cells.prime(eye, { ...primeIo(bytes), running }, owned)

/** What a prime reads every file through: `bytes`, on this thread. */
export const primeIo = (bytes: (url: string) => Uint8Array | Promise<Uint8Array>): CellPrimeIo => ({
  read: async (url) => bytes(url),
  decode: decodeHere,
  decodePage: async (read, url) => readCellPage(read, url),
  admit() {},
  forget() {},
})

/** Frames of `cells` until one asks no decode and opens no page: each decode asked lands before the
 *  next frame, so the pages the view reaches are opened and the cells read placed; what the last
 *  frame returns. */
export async function settled(
  cells: PartitionCells,
  ...frame: Parameters<PartitionCells['frame']>
) {
  let opened = cells.stats().pages
  for (let step = 0; ; step++) {
    const later = cells.frame(...frame)
    const asked = cells.decodes(),
      now = cells.stats().pages
    if ((!asked.length && now === opened) || step > 64) return later
    opened = now
    await Promise.all(asked)
  }
}

/** Frames of `cells` at `eye` till its plan rests, then three still ones: a cell placed after a
 *  frame's plan is drawn as the next plan says, and the update keeps its key. */
export async function rested(cells: PartitionCells, eye: ArrayLike<number>, port: PartitionIo) {
  await settled(cells, eye, port, noBudget)
  for (let frame = 0; frame < 3; frame++) cells.frame(eye, port, noBudget)
}

/** A frame's io lent to `cells` at `between`, the near cell's file held, and given back by
 *  `giveBack`, held by the test through a weak reference alone: what the cells keep of it is all
 *  that could keep it. */
export async function lentTo(
  { cells, bytes }: Awaited<ReturnType<typeof sizedWhole>>,
  giveBack: (port: ReturnType<typeof io>['port']) => void = () => {},
) {
  const { port, held } = io(bytes)
  held.add(cellUrl('near.json'))
  await settled(cells, between, port, noBudget)
  giveBack(port)
  return new WeakRef(port)
}

type PartitionIo = Parameters<PartitionCells['frame']>[1]

/** `partition` opened with rows for every node, its first camera at `eye` — by default reaching nothing. */
export async function sizedWhole(
  partition: ReturnType<typeof world>,
  eye: ArrayLike<number> = [1e9, 0, 0],
) {
  await opened(partition.cells, partition.bytes, false, eye)
  return partition
}

/** An io that holds every page of the index, and every cell of `held`; records what it is asked,
 *  what the catalogue takes and lets go, and how often the owner is asked to open anew. */
export function io(bytes: (url: string) => Uint8Array) {
  const asked: string[] = [],
    updates: [PlacementRows, number, number][] = [],
    admitted: StreamPage[] = [],
    forgotten: string[] = []
  const held = new Set<string>(),
    outgrown = { count: 0 }
  const page = (url: string) => url.includes('/scene-page-')
  const compose = composeStandIn((rows, from, to) => port.update(rows, from, to))
  const port: PartitionIo = {
    bytes: (url) => (page(url) || held.has(url) ? bytes(url) : undefined),
    decode: decodeHere,
    decodePage: async (read, url) => readCellPage(read, url),
    failed: () => false,
    request: (urls) => void appendAll(asked, urls),
    admit: (pages) => void appendAll(admitted, pages),
    forget: (urls) => void appendAll(forgotten, urls),
    update: (rows, from, to) => updates.push([rows, from, to]),
    outgrown: () => void outgrown.count++,
    compose,
  }
  return {
    port,
    asked,
    updates,
    held,
    admitted,
    forgotten,
    outgrown,
    rebind: compose.rebind,
  }
}

/** An eye within the grids' range of both cells (`WORLD_RANGES`), nearer the far one. */
export const between = [2600, 0, 0]
/** No arrival budget: what a test places never depends on the time the machine takes. */
export const noBudget = { admits: () => true, spend() {} }
/** The address of the cell file `name`. */
export const cellUrl = (name: string) => `${BASE}${name}`
/** A world DAG's cells as a frame tells them, which draws nothing: the cut decides what draws.
 *  `own` stands in for any of its members. */
export const cutStandIn = (own: object = {}) =>
  ({
    ...{ activated() {}, hlodEnabled() {}, solo: () => false },
    ...{ blockingLoad() {}, fileShown: () => false },
    ...own,
  }) as never

/** A partition whose main grid reaches 1 000 and HLOD 0 grid 3 500, both cell files held, and the
 *  eye it is seen from at x = 2 000, looking ahead: both cells, 1 997 and 3 000 away, lie in the
 *  HLOD 0 grid's range and in no main range. */
export async function beyondMainReach() {
  const { cells, bytes } = await sizedWhole(world(0, null, [], [1000, 3500, 7000]))
  const { port, held } = io(bytes)
  for (const name of ['near.json', 'far.json']) held.add(cellUrl(name))
  return { cells, port, at: [2000, 0, 0], ahead: [0, 0, -1] }
}
