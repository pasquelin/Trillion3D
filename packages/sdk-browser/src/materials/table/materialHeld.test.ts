// A value written in place that moves a surface's rows into a resolve class not compiled yet leaves
// its rows and its record as they were, the class it wore drawn with the values it wore, until the
// new class landed (`materialHold.ts`): never a class drawn over a record laid out for another; a
// hold that ends on a program the device refused keeps the program worn. The reads of a held record
// and the joins waiting on it: `materialHeldReads.test.ts`; the slots it reads:
// `materialHeldSlots.test.ts`.
import '../graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { surfaceVariant } from '../../geometry/pages/surfaceVariant.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { FLAG_DOUBLE } from '../../visibility/types.ts'
import {
  colouredOf,
  paint,
  programId,
  recordAndRows,
  releasedOf,
  wearing,
} from './materialHeld.fixture.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { createMaterialTable } from './materialTable.ts'
import { layers, settledNow } from './materialTable.fixture.ts'
import { sessionClasses, type TableRasters } from './tableClasses.ts'
import { createShadeCensus } from '../../visibility/passes/shadeCensus.ts'
import { emptyGeometryBlock } from '../../geometry/rows/page/pageRowMaterial.ts'
import { NO_RASTERS } from '../graph/graphRasters.ts'
import type { GraphSurface } from '../graph/surfaceProgram.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

test('a surface whose graph is replaced in place keeps the record and the rows it wore until the new classes landed, then takes both in one follow; the device dropped, none released is kept', () => {
  const { table, state, l, drawn } = recordAndRows()
  const worn = wearing(paint())
  const tinted = programId(worn)
  assert.deepEqual(drawn(worn), { rows: tinted, record: tinted })
  worn.graph = paint(3)
  worn.version++
  const noisy = programId(worn)
  assert.notEqual(noisy, tinted)
  assert.deepEqual(drawn(worn), { rows: tinted, record: tinted }, 'the rows and the record it wore')
  assert.equal(state.asked.length, 1, 'its move told once')
  assert.equal(table.follow(l), false, 'held: no row to write')
  assert.equal(releasedOf(table), undefined, 'none released')
  state.compiled = true
  assert.equal(table.follow(l), true, 'its rows are written again once its classes landed')
  const now = drawn(worn)
  assert.deepEqual(now, { rows: noisy, record: noisy }, 'the rows and the record it now wears')
  assert.deepEqual(releasedOf(table), [worn], 'released once')
  assert.equal(releasedOf(table), undefined)
  // Held and released again, then the device dropped before a frame read it: no reader after it
  // hears it.
  state.compiled = false
  worn.graph = paint()
  worn.version++
  assert.deepEqual(drawn(worn), now, 'held again')
  state.compiled = true
  table.follow(l)
  table.dispose()
  assert.equal(releasedOf(table), undefined, 'the device dropped: none kept')
})

// A hold that ends on a program the device refused keeps the program its rows wore, and writes
// every other value with it: the write that moved it, and every write after, never held again for
// the refused one. Once the marks are lifted, the record is read again and moves onto its graph's
// program as a write in place does. Before, the write that moved it was taken as read and lost, and
// every later write held again for the refused program, then ended unwritten.
test('a hold ended on a refused program keeps the program worn and writes every value with it; the marks lifted, it moves onto its own', () => {
  const { table, state, l, drawn, thickness } = recordAndRows()
  const worn = wearing(paint())
  const tinted = programId(worn)
  assert.deepEqual(drawn(worn), { rows: tinted, record: tinted })
  worn.graph = paint(3)
  worn.thickness = 0.5
  worn.version++
  const noisy = programId(worn)
  assert.deepEqual(drawn(worn), { rows: tinted, record: tinted }, 'held')
  state.refused = true
  table.follow(l)
  assert.equal(table.holding, false, 'the hold ends')
  assert.deepEqual(drawn(worn), { rows: tinted, record: tinted }, 'on the program worn')
  assert.equal(thickness(worn), 0.5, 'the values the write brought written with it')
  assert.deepEqual(releasedOf(table), [worn], 'released')
  worn.thickness = 0.75
  worn.version++
  assert.deepEqual(drawn(worn), { rows: tinted, record: tinted })
  assert.equal(table.holding, false, 'a later write is not held for the refused program')
  assert.equal(thickness(worn), 0.75, 'it is written')
  assert.deepEqual(
    table.keptPrograms.map(({ id }) => id),
    [tinted],
    'the program kept worn',
  )
  // The device's refusal lifted: the record read again at the next follow.
  state.refused = false
  table.rereadAccepted()
  table.follow(l)
  assert.equal(table.holding, true, 'held for the program its graph compiles to')
  assert.deepEqual(table.keptPrograms, [], 'none kept worn any more')
  state.compiled = true
  table.follow(l)
  assert.deepEqual(drawn(worn), { rows: noisy, record: noisy }, 'moved onto it once landed')
  assert.equal(thickness(worn), 0.75)
})

// One write in place replaces the graph, whose program the device refuses, and draws both sides, as
// an editor replacing a material does: the hold moves onto the program worn, whose two-sided class
// was never asked — the classes gathered were the refused program's. (Vertex colours would move
// none: a row that wears a graph reads them through it, `wearGraph`.) Before, the hold ended at
// once: the rows moved into a class not compiled yet.
test('a hold ended on a refused program waits for the classes the program worn moves into with the other values the write brought', () => {
  const { table, state, l, drawn } = recordAndRows()
  const worn = wearing(paint())
  const tinted = programId(worn)
  assert.deepEqual(drawn(worn), { rows: tinted, record: tinted })
  worn.graph = paint(3)
  worn.side = 'double'
  worn.version++
  assert.deepEqual(drawn(worn), { rows: tinted, record: tinted }, 'held')
  const told = state.asked.length
  /** Whether `worn`'s rows draw both sides. */
  const twoSided = () => (table.surface(worn, l).row.bits & FLAG_DOUBLE) !== 0
  state.refused = true
  table.follow(l)
  assert.equal(table.holding, true, 'held on: the two-sided class of the program worn')
  assert.ok(state.asked.length > told, 'its move onto the program worn told')
  assert.equal(twoSided(), false, 'its rows as worn')
  assert.equal(releasedOf(table), undefined, 'none released')
  state.compiled = true
  table.follow(l)
  assert.equal(table.holding, false, 'the hold ends once it landed')
  assert.deepEqual(drawn(worn), { rows: tinted, record: tinted }, 'on the program worn')
  assert.equal(twoSided(), true, 'drawn on both sides')
  assert.deepEqual(releasedOf(table), [worn], 'released')
})

// A wearer first read while its record is held takes into its rows the program the write brings
// (`refresh`). The wearers from before collected, the hold then moved onto the program worn: that
// program is the one its record was last written for (`GraphBlock.program`). Before, it was read
// from the first wearer's rows left — the newcomer's, the program the write brought — and the
// record and every row were written with it.
test('a hold moved onto the program worn keeps the one its record was written for, though only a wearer first read during the hold is left', async () => {
  const { table, state, l, drawn } = recordAndRows()
  const plain = wearing(paint())
  const tinted = programId(plain)
  const variant = (vertexColors: boolean) =>
    surfaceVariant(plain, new Map(), { vertexColors, flatShading: !vertexColors, twoSided: false })
  /** `graph` written on `surface` in place, then read. */
  const write = (surface: PageSurface, graph: ReturnType<typeof paint>) => {
    surface.graph = graph
    surface.version++
    return drawn(surface)
  }
  // The wearer from before, the first its material's record holds: let go below.
  const gone = new WeakRef(variant(true))
  assert.deepEqual(drawn(gone.deref()!), { rows: tinted, record: tinted })
  assert.deepEqual(write(gone.deref()!, paint(3)), { rows: tinted, record: tinted }, 'held')
  // A wearer first read during the hold takes the program the write brings into its rows.
  const late = variant(false)
  late.graph = paint(3)
  const noisy = programId(late)
  assert.deepEqual(drawn(late), { rows: noisy, record: tinted }, 'first read during the hold')
  // The first graph written back on both: the newcomer's rows alone move, the wearer from before
  // waited on no more.
  write(late, paint())
  write(gone.deref()!, paint())
  assert.equal(table.holding, true, 'held for the newcomer')
  // The moves told keep their surfaces: let go with the wearer.
  state.asked.length = 0
  assert.ok(await collectUntil(() => !gone.deref(), 10), 'the wearer from before collected')
  // Where the newcomer moves refused, its classes compiled: the hold ends on the program worn.
  state.refused = true
  state.compiled = true
  table.follow(l)
  assert.equal(table.holding, false, 'the hold ended')
  assert.deepEqual(
    drawn(late),
    { rows: tinted, record: tinted },
    'on the program its record was written for',
  )
})

// A hold moved onto the program worn (`acceptHold`) that still waits on the classes that program
// moves into is asked at each follow only whether they landed (`holdLanded`), as any hold is. Before,
// a hold whose waits still named the refused program — a wearer first read during the hold wears it
// in its rows; here the classes say every program refused — moved onto the program worn again at
// each follow, every wearer read ahead anew.
test('a hold moved onto the program worn moves once, each follow after asking only whether its classes landed', () => {
  const { table, state, l, drawn } = recordAndRows()
  const worn = wearing(paint())
  drawn(worn)
  worn.graph = paint(3)
  worn.side = 'double'
  worn.version++
  drawn(worn)
  state.refused = true
  table.follow(l)
  assert.equal(table.holding, true, 'held on: the two-sided class of the program worn')
  const asked = state.asked.length
  for (let frame = 0; frame < 3; frame++) table.follow(l)
  assert.equal(state.asked.length, asked, 'no wearer read ahead again')
  state.compiled = true
  table.follow(l)
  assert.equal(table.holding, false, 'the hold ends once they landed')
})

// A wearer first read while its record is held takes the program the write brings into its rows
// (`refresh`); the device refuses that program, and the hold moves onto the program worn
// (`acceptHold`), that wearer's rows moving onto it. Every set of graph outputs keeps the program
// worn (`keptPrograms`), and the rasters are asked of a surface by its graph's program — the
// refused one, which none holds. Before, that wearer was among the surfaces the rasters were asked
// of: the hold never ended, its wearers drawn as they were, its slots pinned, and a join waiting on
// it waited for ever. Over the session's own classes (`sessionClasses`), the rasters refusing that
// program: the fake classes above never read the surfaces, which hid it.
test('a hold moved onto the program worn ends once its classes landed, though a wearer first read during the hold carries the refused program', async () => {
  const l = layers()
  const plain = wearing(paint()),
    late = colouredOf(plain)
  const tinted = programId(plain),
    refusedGraph = paint(3)
  const noisy = programId({ ...plain, graph: refusedGraph } as GraphSurface)
  // Both worn on one geometry, each of their classes compiling until the test says.
  const attributes = {}
  const census = createShadeCensus(
    [plain, late].map(
      (material) => ({ material, attributes, transparent: false }) as unknown as PageRec,
    ),
    new Map([[attributes, { ...emptyGeometryBlock(), count: 3, hasUv: true, hasNormal: true }]]),
    l,
  )
  let compiling = true
  const pipe = () => ({
    start() {
      return this
    },
    get pending() {
      return compiling
    },
  })
  const shadeClasses = { of: pipe, displaced: pipe, imprints: (): unknown => shadeClasses }
  const vis = { shadeClasses, shadeCensus: census, rasters: NO_RASTERS }
  const rt = { vis, context: {} } as unknown as WebgpuPagesRuntime
  // Rasters that hold every program but the refused one, and the programs they were asked of.
  const asked: number[] = []
  const wears = (surface: object) => programId(surface as GraphSurface)
  const rasters: TableRasters = {
    held(surfaces) {
      for (const surface of surfaces) asked.push(wears(surface))
      return surfaces.every((surface) => wears(surface) !== noisy)
    },
    refused: (surfaces) => surfaces.some((surface) => wears(surface) === noisy),
  }
  const table = createMaterialTable()
  table.takeClassesBy(sessionClasses(rt, rasters))
  assert.equal(table.surface(plain, l).row.graph?.id, tinted)
  plain.graph = refusedGraph
  plain.version++
  assert.equal(table.surface(plain, l).row.graph?.id, tinted, 'held: its rows wear the graph worn')
  assert.equal(table.holding, true)
  late.graph = refusedGraph
  assert.equal(table.surface(late, l).row.graph?.id, noisy, 'first read during the hold')
  const join = table.holdEnds([late])!
  asked.length = 0
  table.follow(l)
  assert.equal(table.holding, true, 'on the program worn, held while its classes compile')
  compiling = false
  table.follow(l)
  assert.equal(table.holding, false, 'the hold ends once they landed')
  assert.equal(await settledNow(join), true, 'the join waiting on it wakes')
  assert.equal(table.surface(late, l).row.graph?.id, tinted, 'its rows on the program worn')
  assert.deepEqual(asked, [], 'the rasters never asked of the refused program again')
})
