// Each cell a placement loads, shows, hides or lets go, told while a listener hears
// (`cellEvents.ts`): a cell file by its record — its main grid, its coordinates, its level, its
// bounds —, the HLOD actor standing for a chain cell by the chain — no coordinates —, each word
// once, in the order a page follows: loaded then shown, hidden then unloaded; what was told is said
// again, as it stands, to a listener added (`replay`). The HLOD cells give
// what the events read of their actors (`../hlod/hlodCells.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { CHAIN_ACTOR } from '../../../../sdk-core/src/manifest/worldRoots.ts'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import type { TableCell } from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import { createCellEvents, type CellStates, type StreamingCellEvent } from './cellEvents.ts'
import { createHlodCells } from '../hlod/hlodCells.ts'
import { createCellHolds } from './cellHolds.ts'
import { createLoadSlots } from './loadSlots.ts'
import { createStreamingSource } from './source.ts'
import type { WorldCells } from '../dag/worlds/worldCells.ts'

const record = (main: number, x: number): TableCell =>
  ({ main, grid: [1, x, 2], bounds: [x, 0, 0, x + 8, 1, 8] }) as unknown as TableCell
const chain = {
  grid: Uint16Array.of(1, 1, 2),
  rung: Uint8Array.of(0, 0, 1),
  bounds: Float64Array.from({ length: 18 }, (_, at) => at),
}

/** States of a placement: `files` placed by record, those of `shown` shown; actors `actors`, those
 *  of `drawn` drawing, every one read. */
function states(
  files: Map<number, TableCell>,
  shown: Set<number>,
  actors: Set<number>,
  drawn: Set<number>,
): CellStates {
  return {
    held: files,
    record: (cell) => files.get(cell)!,
    shown: (cell) => shown.has(cell),
    actors,
    landed: () => true,
    draws: (cell) => drawn.has(cell),
    chain,
  }
}

test('a placed file is told loaded then shown, hidden then unloaded, each once, by its record', () => {
  const placement = {}
  const events = createCellEvents(placement)
  const told: Omit<StreamingCellEvent, 'model'>[] = []
  const tell = (event: Omit<StreamingCellEvent, 'model'>, from: object) => {
    assert.equal(from, placement)
    told.push(event)
  }
  const files = new Map([[4, record(1, 16)]]),
    shown = new Set<number>()
  events.frame(tell, states(files, shown, new Set(), new Set()))
  assert.deepEqual(told, [
    {
      kind: 'cell',
      cell: 4,
      grid: 1,
      level: 1,
      coordinates: [1, 16, 2],
      bounds: [16, 0, 0, 24, 1, 8],
      state: 'loaded',
    },
  ])
  told.length = 0
  events.frame(tell, states(files, shown, new Set(), new Set()))
  assert.deepEqual(told, [], 'nothing moved, nothing told')
  shown.add(4)
  events.frame(tell, states(files, shown, new Set(), new Set()))
  assert.deepEqual(
    told.map(({ state }) => state),
    ['shown'],
  )
  // Said again to a listener added: loaded, then shown, as it stands.
  const again: string[] = []
  events.replay(({ state, cell }) => again.push(`${state} ${cell}`))
  assert.deepEqual(again, ['loaded 4', 'shown 4'])
  // Its record gone with its page, its last words name it as it was.
  told.length = 0
  events.frame(tell, states(new Map(), shown, new Set(), new Set()))
  assert.deepEqual(
    told.map(({ state, cell, grid }) => [state, cell, grid]),
    [
      ['hidden', 4, 1],
      ['unloaded', 4, 1],
    ],
  )
  assert.equal(events.told, false)
})

test('an HLOD actor is told by its chain cell: its grid, its level, its bounds, no coordinates', () => {
  const events = createCellEvents({})
  const told: string[] = []
  const tell = (event: Omit<StreamingCellEvent, 'model'>) =>
    told.push(
      `${event.state} ${event.kind} ${event.cell} ${event.grid} ${event.level} ${event.coordinates} ${event.bounds.join(',')}`,
    )
  const actors = new Set([2]),
    drawn = new Set([2])
  events.frame(tell, states(new Map(), new Set(), actors, drawn))
  assert.deepEqual(told, [
    'loaded hlod 2 2 1 null 12,13,14,15,16,17',
    'shown hlod 2 2 1 null 12,13,14,15,16,17',
  ])
  told.length = 0
  drawn.clear()
  events.frame(tell, states(new Map(), new Set(), actors, drawn))
  assert.deepEqual(told, ['hidden hlod 2 2 1 null 12,13,14,15,16,17'])
  // An actor whose reads are not done is not loaded yet; let go, unloaded.
  told.length = 0
  events.frame(tell, { ...states(new Map(), new Set(), actors, drawn), landed: () => false })
  assert.deepEqual(told, ['unloaded hlod 2 2 1 null 12,13,14,15,16,17'])
  // A close tells every cell told hidden and let go; a clear forgets them, telling nothing.
  told.length = 0
  events.frame(tell, states(new Map([[0, record(0, 0)]]), new Set([0]), actors, new Set()))
  events.close(tell)
  assert.deepEqual(
    told.map((line) => line.split(' ').slice(0, 2).join(' ')),
    ['loaded cell', 'shown cell', 'loaded hlod', 'hidden cell', 'unloaded cell', 'unloaded hlod'],
  )
  events.frame(tell, states(new Map([[0, record(0, 0)]]), new Set(), actors, new Set()))
  told.length = 0
  events.clear()
  assert.equal(events.told, false)
  assert.deepEqual(told, [])
})

test('the HLOD cells give the events their actors: held, read, and drawn as the cut says', async () => {
  const bounds = Float64Array.from({ length: 12 }, (_, at) => (at % 6 < 3 ? -1 : 1))
  const table = {
    parent: Int32Array.of(1, -1),
    level: Uint8Array.of(0, 1),
    actorLevel: Uint16Array.of(1, 2),
    grid: Uint16Array.of(1, 2),
    rung: new Uint8Array(2),
    actor: Uint8Array.of(CHAIN_ACTOR.built, 0),
    bounds,
    content: bounds.slice(),
  }
  const world = { table: { chain: table } as never, hold: async () => {}, release() {} }
  const grid = (range: number, level: number) => ({
    ...{ cell: 1, range, priority: 0, level, blocks: false },
    ...{ files: level < 0, main: level < 0, flat: true },
  })
  const grids = [grid(1, -1), grid(2, 0), grid(4, 1)]
  const streaming = resolveWorldStreaming()
  const source = createStreamingSource(streaming, { scheme: 'hashSet', hlod: { grids } })
  const cells = createHlodCells(
    world,
    createCellHolds(world),
    grids,
    source,
    createLoadSlots(streaming, 'hashSet'),
  )
  let drawing = false
  const cut = {
    show: () => true,
    visible: () => false,
    moved() {},
    solo: () => true,
    draws: (_: number, cell: number) => drawing && cell === 0,
  } as unknown as WorldCells
  const frame = () => {
    cells.lend(cut)
    cells.solo({ cell: 0 })
    cells.follow(new Map(), [1e6, 0, 0], 0)
  }
  frame()
  assert.deepEqual([...cells.actors], [0], 'shown, its actor loaded')
  assert.equal(cells.chain, table)
  await Promise.resolve()
  frame()
  assert.equal(cells.landed(0), true, 'its reads done')
  assert.equal(cells.draws(0), false)
  drawing = true
  assert.equal(cells.draws(0), true, 'as the cut lent draws it')
  cells.lend(undefined)
  assert.equal(cells.draws(0), false, 'no cut lent, none drawn')
})
