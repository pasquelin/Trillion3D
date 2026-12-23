// Worlds of HLOD cells drawn from a seed, their index paged as the cook pages it (`cell_index.rs`),
// and the cells the partition's own functions ask of them: the plan, the pulls and the wishes.
import type {
  WorldRootsEntry,
  WorldRootsSlot,
} from '../../../../sdk-core/src/manifest/worldRootsIndex.ts'
import type {
  CoarserGrid,
  PartitionGrid,
  TableCell,
} from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import {
  resolveWorldStreaming,
  type WorldStreaming,
} from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { BOX_VALUES, boxEmpty, boxUnionBox } from '../../../../math/src/geometry/box.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'
import type { Random } from '../../../../math/src/sequence/random.ts'
import { createCoarserPulls } from '../partition/coarser.ts'
import { createCellPlan } from '../partition/plan.ts'
import { createStreamingSource } from '../partition/source.ts'
import { createSourceSet, type SourceSet } from '../partition/sourceSet.ts'
import type { SourceRecord } from '../partition/sourceFeed.ts'
import { createHlodPulls } from './hlodPulls.ts'
import { createWishes } from './hlodWishes.ts'

/** Half the side of the world, and its objects. */
export const HALF = 400
const OBJECTS = 160

/** A number of `[from, to)` drawn of `random`, and one of a list. */
export const within = (random: Random, from: number, to: number) => from + (to - from) * random()
export const oneOf = <T>(random: Random, list: readonly T[]) =>
  list[Math.floor(random() * list.length)]

/** One cell of the chain, `actor` whether its actor stands. */
type Cell = Pick<WorldRootsEntry, 'cell' | 'parent' | 'level' | 'grid' | 'rung'> & {
  bounds: Float64Array
  content: Float64Array
  actor: boolean
}
type Place = { at: [number, number, number]; bounds: Float64Array }

/** The grids of a world: a main one, one of an instanced layer half the times, then one to three of
 *  HLOD levels, whose ranges need not grow with their levels. */
function gridsOf(random: Random, square: boolean) {
  const levels = [0, ...(random() < 0.5 ? [0] : []), ...[1, 2, 3].slice(0, 1 + 3 * random())]
  const flat = square || random() < 0.5
  const grids = levels.map((level, at): PartitionGrid => {
    const cell = oneOf(random, [25, 40]) * 2 ** level,
      name = `grid-${at}`
    return {
      ...{ cell, range: cell * within(random, 0.5, 3), priority: 0, level, blocks: false, name },
      ...{ files: level === 0, main: at === 0, flat: flat || random() < 0.5 },
    }
  })
  const squares = grids.map(({ cell }): CoarserGrid => {
    const [x, z] = [within(random, -20, 20), within(random, -20, 20)]
    return { x, z, cells: 2 ** Math.ceil(Math.log2((2 * HALF + 40) / cell)) }
  })
  return { grids, squares }
}

/** Where `content` lies on a grid of `cell` metres: itself on a loose one; on `square`, the finest
 *  square that holds it, none under the top's one cell, always loaded. */
function placeOn(content: Float64Array, { cell }: PartitionGrid, square?: CoarserGrid) {
  const centre = [0, 2].map((k) => (content[k] + content[3 + k]) / 2)
  if (!square) {
    const [x, z] = centre.map((at) => Math.floor(at / cell))
    return { at: [0, x, z], bounds: content } as Place
  }
  for (let rung = 0; 2 ** rung < square.cells; rung++) {
    const side = cell * 2 ** rung,
      half = ((square.cells / 2 ** rung + 1) * side) / 2,
      [x, z] = [square.x, square.z].map((from, k) => Math.floor((centre[k] - from + half) / side)),
      [minX, minZ] = [square.x - half + x * side, square.z - half + z * side]
    if (minX <= content[0] && minZ <= content[2])
      if (minX + side >= content[3] && minZ + side >= content[5])
        return {
          at: [rung, x, z],
          bounds: Float64Array.of(minX, content[1], minZ, minX + side, content[4], minZ + side),
        } as Place
  }
  return undefined
}

const emptyBox = () => {
  const box = new Float64Array(BOX_VALUES)
  boxEmpty(box, 0)
  return box
}

/** A world drawn of `random`: its grids, its chain's cells by rank and its cell files. */
export function drawnWorld(random: Random) {
  const square = random() < 0.5,
    { grids, squares } = gridsOf(random, square),
    cells: Cell[] = [],
    files: TableCell[] = []
  /** The cell of `grid` at level `level` that `content` lies in, grown to hold it. */
  const known = new Map<string, Cell>()
  const cellOn = (content: Float64Array, level: number, grid: number, layer = '') => {
    const place = placeOn(content, grids[grid], square ? squares[grid] : undefined)
    if (!place) return undefined
    const cell = entryOf(known, [grid, layer, place.at].join(), () => {
      const made = { cell: cells.length, parent: -1, level, grid, rung: place.at[0] }
      cells.push({ ...made, bounds: emptyBox(), content: emptyBox(), actor: random() < 0.9 })
      return cells.at(-1)!
    })
    boxUnionBox(cell.content, 0, content)
    boxUnionBox(cell.bounds, 0, place.bounds)
    return cell
  }
  const leafGrids = grids.flatMap(({ level }, at) => (level === 0 ? [at] : []))
  const leaves: { cell?: Cell; place: Place }[] = []
  for (let k = 0; k < OBJECTS; k++) {
    const [x, z] = [within(random, -HALF, HALF - 20), within(random, -HALF, HALF - 20)],
      y = within(random, 0, 60),
      [wide, deep] = [within(random, 1, 20), within(random, 1, 20)]
    const content = Float64Array.of(x, y, z, x + wide, y + within(random, 1, 20), z + deep),
      place = placeOn(content, grids[0], square ? squares[0] : undefined)
    if (!place) continue
    // One in ten lies in no layer.
    const cell = random() < 0.1 ? undefined : cellOn(content, 0, oneOf(random, leafGrids))
    leaves.push({ cell, place })
  }
  // Each level's cells whole before the next is found: a cell's rank is below its parent's.
  let from = 0
  for (let grid = leafGrids.length; grid < grids.length; grid++) {
    const to = cells.length
    for (const cell of cells.slice(from, to))
      cell.parent = cellOn(cell.content, grids[grid].level, grid)?.cell ?? -1
    from = to
  }
  // Nothing is built of the last grid's.
  for (const cell of cells.slice(from)) cell.actor &&= cell.level === 0
  for (const { cell, place } of leaves)
    files.push({
      ...{ url: `cell-${files.length}`, main: 0, grid: place.at, bounds: [...place.bounds] },
      hlod: cell ? [cell.cell, [...cell.bounds], cell.grid, cell.rung] : null,
    } as unknown as TableCell)
  const coarser = squares.map((one) => (square && random() < 0.7 ? one : null))
  return {
    scheme: square ? ('spatialHash' as const) : ('hashSet' as const),
    grids,
    coarser,
    cells,
    files,
  }
}
type DrawnWorld = ReturnType<typeof drawnWorld>

/** Where each cell's page must reach, as the cook says it (`cell_entry.rs`, `Reach`): within its own
 *  range of its bounds, and its parent's where its actor stands, everywhere for an actor of no parent;
 *  and wherever a cell under it must. */
function reachesOf({ cells, grids }: DrawnWorld) {
  const own = cells.map(({ grid, bounds }) => ({
    range: grids[grid].range,
    bounds: bounds.slice(),
  }))
  const reaches = cells.map(({ parent, actor }, at) => {
    const reach = { range: own[at].range, bounds: own[at].bounds.slice() }
    if (!actor) return reach
    return parent < 0 ? { ...reach, range: Infinity } : joined(reach, own[parent])
  })
  cells.forEach(({ parent }, at) => parent >= 0 && joined(reaches[parent], reaches[at]))
  return reaches
}
type Reach = { range: number; bounds: Float64Array }
/** `reach` grown to hold `other`. */
function joined(reach: Reach, other: Reach) {
  reach.range = Math.max(reach.range, other.range)
  boxUnionBox(reach.bounds, 0, other.bounds)
  return reach
}

type Read = { slots: WorldRootsSlot[]; entries: WorldRootsEntry[] }

/** The index of `world` in pages of `size` cells, near ones apart from far ones, under pages of four
 *  slots: its top slots, and what each slot's page reads. */
export function pagedIndex(world: DrawnWorld, size: number) {
  const reaches = reachesOf(world),
    pages = new Map<WorldRootsSlot, Read>()
  const slotOver = (under: readonly Reach[], read: Read, cells: number) => {
    const reach = under.slice(1).reduce(joined, { ...under[0], bounds: under[0].bounds.slice() }),
      lists = read.slots.length ? ('pages' as const) : ('cells' as const),
      slot = { ...reach, lists, cells, offset: pages.size, bytes: 1, sha256: '' }
    pages.set(slot, read)
    return slot
  }
  const inFours = <T>(list: readonly T[], each: number) =>
    Array.from({ length: Math.ceil(list.length / each) }, (_, k) =>
      list.slice(k * each, (k + 1) * each),
    )
  const order = world.cells
    .map(({ cell }) => cell)
    .sort(
      (a, b) =>
        Math.sign(reaches[a].range - reaches[b].range || 0) ||
        Math.floor(world.cells[a].content[0] / 100) - Math.floor(world.cells[b].content[0] / 100) ||
        world.cells[a].content[2] - world.cells[b].content[2],
    )
  let slots = inFours(order, size).map((ranks) =>
    slotOver(
      ranks.map((rank) => reaches[rank]),
      { slots: [], entries: ranks.map((rank) => world.cells[rank] as unknown as WorldRootsEntry) },
      ranks.length,
    ),
  )
  while (slots.length > 8)
    slots = inFours(slots, 4).map((under) =>
      slotOver(
        under,
        { slots: under, entries: [] },
        under.reduce((sum, { cells }) => sum + cells, 0),
      ),
    )
  return { slots, read: (slot: WorldRootsSlot) => pages.get(slot)!, pages: pages.size }
}

/** The settings a session may stream by, drawn. */
function drawnSettings(random: Random): WorldStreaming {
  const flag = () => random() < 0.3
  return Object.assign(resolveWorldStreaming(), {
    ...{ useGridRange: !flag(), radius: within(random, 0, 150), force2D: flag() },
    ...{ rangeScale: flag() ? within(random, 0.3, 3) : 1, zCulling: flag() },
    ...{ extraRadius: flag() ? within(random, 0, 80) : 0 },
    ...{ sector: flag(), sectorAngle: within(random, 30, 300) },
    ...{ forcedLevel: oneOf(random, [-1, -1, -1, 0, 0, 1, 2]), cameraSource: random() < 0.9 },
  })
}

/** The chain's columns, of `cells` by rank (`WorldRoots.chain`). */
function chainOf(cells: readonly Cell[]) {
  const column = (of: (cell: Cell) => number) => Int32Array.from(cells, of),
    boxes = (of: (cell: Cell) => Float64Array) =>
      Float64Array.from(cells.flatMap((c) => [...of(c)]))
  return {
    ...{ parent: column((c) => c.parent), level: Uint8Array.from(column((c) => c.level)) },
    ...{
      grid: Uint16Array.from(column((c) => c.grid)),
      rung: Uint8Array.from(column((c) => c.rung)),
    },
    ...{ bounds: boxes((c) => c.bounds), content: boxes((c) => c.content) },
    ...{
      actor: Uint8Array.from(column((c) => Number(c.actor))),
      actorLevel: new Uint16Array(cells.length),
    },
  }
}

/** What the partition of `world` asks, its streaming made as `cells.ts` makes it (`streamingParts`):
 *  the sources, and the chain's cells they wish. */
export function drawnPartition(world: DrawnWorld, random: Random) {
  const { scheme, grids, coarser, cells, files } = world,
    streaming = drawnSettings(random),
    partition = { scheme, flat: grids[0].flat, hlod: { grids } },
    source: SourceSet = createSourceSet(
      createStreamingSource(streaming, partition),
      streaming,
      partition,
    )
  const chain = chainOf(cells)
  const pulls = createCoarserPulls({ grids, coarser }),
    pulled = createHlodPulls(chain, grids, pulls, source)
  const flags = () => new Uint8Array(cells.length)
  const wishes = createWishes(chain, grids, source, pulled, {
    ...{ wished: flags(), started: flags(), dormant: flags() },
    ...{ tell() {}, weighChildren() {} },
  })
  const everyFile = {
    cell: (cell: number) => files[cell],
    near(...[, , , , visit]: Parameters<Parameters<typeof createCellPlan>[0]['near']>) {
      files.forEach(({ bounds, hlod }, cell) => visit(cell, bounds, hlod && hlod[1]))
      return { pages: 0, cells: files.length }
    },
  }
  const plan = createCellPlan(everyFile, source, pulls, pulled)
  /** The cells wished with the sources standing at `eye`, looking along `axis`, in the cells' frame,
   *  the page's own `sources` under the root's world `root`. */
  const wished = (
    eye: number[],
    axis: number[],
    sources: SourceRecord[],
    revision: number,
    root: ArrayLike<number>,
  ) => {
    source.adopt({ revision, sources })
    source.weigh()
    source.pose(root)
    source.set(eye, axis)
    pulled.update()
    const { leaves } = plan.plan(eye, grids, new Map())
    wishes.measure(eye)
    return [
      ...[...leaves].filter(([, leaf]) => leaf.wished).map(([cell]) => cell),
      ...[...wishes.lists.values()].flatMap(([now]) => now),
    ]
  }
  return { source, pulls, wished }
}
