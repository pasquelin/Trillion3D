// Each HLOD cell in the state its sources ask (`hlodCells.ts`, `hlodWishes.ts`, `hlodPulls.ts`): a
// cell wished while the sources split is only loaded — told so (`CELL_TOLD.dormant`) — unless a
// source that asks the cells activated meets it or an activated cell pulls it in, as the reference
// gives each cell of each runtime grid its sources' state (`ForEachStreamingCellsSources`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { CHAIN_ACTOR } from '../../../../sdk-core/src/manifest/worldRoots.ts'
import {
  resolveWorldStreaming,
  type WorldStreaming,
} from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { createHlodCells } from './hlodCells.ts'
import { createHlodPulls, type HlodPulls } from './hlodPulls.ts'
import type { ActorRows } from './hlodRows.ts'
import { createCellHolds } from '../partition/cellHolds.ts'
import { createCoarserPulls } from '../partition/coarser.ts'
import { createLoadSlots } from '../partition/loadSlots.ts'
import { createStreamingSource } from '../partition/source.ts'
import { createSourceSet } from '../partition/sourceSet.ts'
import { sourceAt } from '../partition/sourceAt.fixture.ts'
import type { LeafWish } from '../partition/plan.ts'
import type { SourceRecord } from '../partition/sourceFeed.ts'
import { CELL_TOLD } from '../dag/worlds/worldFollow.ts'
import type { WorldCells } from '../dag/worlds/worldCells.ts'

/** A flat grid of loading range `range` at HLOD level `level` (-1: the main grid). */
const grid = (range: number, level: number) => ({
  ...{ cell: 10, range, priority: 0, level, blocks: false },
  ...{ files: level < 0, main: level < 0, flat: true },
})
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
/** An eye far from every cell. */
const FAR = [1e6, 0, 0]

/** The camera at `eye`, asking `view` — or under the settings `view` —, and the page's `sources`:
 *  their set, posed. */
function sourcesOf(
  grids: readonly ReturnType<typeof grid>[],
  sources: SourceRecord[],
  view: SourceRecord['targetState'] | WorldStreaming = 'activated',
  eye = FAR,
) {
  const streaming =
    typeof view === 'string' ? resolveWorldStreaming({ worldStreamingTargetState: view }) : view
  const partition = { scheme: 'hashSet' as const, flat: true, hlod: { grids } }
  const set = createSourceSet(createStreamingSource(streaming, partition), streaming, partition)
  set.adopt({ revision: 1, sources })
  set.pose(IDENTITY)
  set.weigh()
  set.set(eye, [0, 0, -1])
  return set
}

/** The chain of `bounds` — per cell its parent, level, rung on its grid and grid —, each actor
 *  built, followed under the sources `set` (`sourcesOf`) with the chain's `pulls`, its actors'
 *  rows `rows`; a frame from `eye`, far off unless said, the plan meeting HLOD 0 cell 0 as `leaf`
 *  says, gives whether each cell is told `bit` — only loaded unless said. */
function chainOf(
  cells: { parent: number[]; level: number[]; rung: number[]; grid: number[] },
  bounds: Float64Array,
) {
  const count = cells.parent.length
  const chain = {
    ...{ parent: Int32Array.from(cells.parent), level: Uint8Array.from(cells.level) },
    ...{ rung: Uint8Array.from(cells.rung), grid: Uint16Array.from(cells.grid) },
    actorLevel: Uint16Array.from(cells.level, (level) => level + 1),
    ...{ actor: new Uint8Array(count).fill(CHAIN_ACTOR.built), bounds, content: bounds.slice() },
  }
  const world = { table: { chain } as never, hold: async () => {}, release() {} }
  const follow = (
    grids: ReturnType<typeof grid>[],
    set: ReturnType<typeof sourcesOf>,
    pulls?: HlodPulls,
    rows?: ActorRows,
  ) => {
    const words = new Array<number>(count).fill(0)
    const cut = {
      show: (_: number, cell: number, word: number) => ((words[cell] = word), true),
      visible: () => false,
      moved() {},
    } as unknown as WorldCells
    const slots = createLoadSlots(resolveWorldStreaming(), 'hashSet')
    const hlod = createHlodCells(world, createCellHolds(world), grids, set, slots, pulls, rows)
    hlod.lend(cut)
    return (leaf?: LeafWish, eye = FAR, bit: number = CELL_TOLD.dormant) => {
      pulls?.update()
      hlod.follow(new Map(leaf ? [[0, leaf]] : []), eye, 0)
      return words.map((word) => (word & bit) !== 0)
    }
  }
  return { chain, follow }
}

test('an HLOD cell only loaded is told so; activated, it is told without it; wished no more, it keeps its state', () => {
  // HLOD 0 cell 0 at the origin, in HLOD 1 cell 1 around it, always loaded.
  const { follow } = chainOf(
    { parent: [1, -1], level: [0, 1], rung: [0, 0], grid: [1, 2] },
    Float64Array.of(0, -1, -1, 1, 1, 1, -2, -1, -2, 2, 1, 2),
  )
  const grids = [grid(5, -1), grid(5, 0), grid(5, 1)]
  const frame = (sources: SourceRecord[]) => follow(grids, sourcesOf(grids, sources))
  const leaf = { wished: true, placed: false, lost: false }
  const gone = { ...leaf, wished: false, activated: false }
  // A source that only loads by them, the camera activating far off: both only loaded.
  const loading = frame([sourceAt(0, 'loaded')])
  assert.deepEqual(loading({ ...leaf, activated: false }), [true, true])
  assert.deepEqual(loading(gone)[0], true, 'wished no more: only loaded still')
  // One that activates them: neither.
  const lit = frame([sourceAt(0, 'activated')])
  assert.deepEqual(lit({ ...leaf, activated: true }), [false, false])
  assert.deepEqual(lit(gone)[0], false, 'wished no more: activated still')
  // The sources do not split: every wished cell in the one state they ask — every one only loaded
  // told so to the cut at once (`WorldCells.activated`), none apart.
  assert.deepEqual(frame([])({ ...leaf, activated: true }), [false, false])
  const quiet = follow(grids, sourcesOf(grids, [sourceAt(0, 'loaded')], 'loaded'))
  assert.deepEqual(quiet({ ...leaf, activated: true }), [false, false])
})

// An actor whose rows wait for room the session refused (`roomless`, `hlodRows.ts`) does not come
// while it lasts: its cell is told so (`CELL_TOLD.failed`), as one whose hold failed for good, and
// the cut neither waits for it nor holds a file under the actor above it for good
// (`../dag/worlds/worldReady.ts`, `failedOut`).
test('an HLOD cell whose actor’s rows wait for room the session refused is told its actor does not come', () => {
  const { follow } = chainOf(
    { parent: [1, -1], level: [0, 1], rung: [0, 0], grid: [1, 2] },
    Float64Array.of(0, -1, -1, 1, 1, 1, -2, -1, -2, 2, 1, 2),
  )
  const grids = [grid(5, -1), grid(5, 0), grid(5, 1)]
  const rows = {
    ...{ roomless: (cell: number) => cell === 0, seated: () => false },
    ...{ turn() {}, place() {}, hold() {}, release() {} },
  } as unknown as ActorRows
  const frame = follow(grids, sourcesOf(grids, []), undefined, rows)
  assert.deepEqual(frame(undefined, FAR, CELL_TOLD.failed), [true, false], 'its cell alone')
})

test('an HLOD cell above HLOD 0 takes the state the camera asks once it is written, the camera still', () => {
  // HLOD 0 cell 0 at the origin, in HLOD 1 cell 1 around it; the camera at the origin.
  const { follow } = chainOf(
    { parent: [1, -1], level: [0, 1], rung: [0, 0], grid: [1, 2] },
    Float64Array.of(0, -1, -1, 1, 1, 1, -2, -1, -2, 2, 1, 2),
  )
  const grids = [grid(5, -1), grid(5, 0), grid(5, 1)]
  const eye = [0, 0, 0]
  // A far source that activates: the camera's state alone splits the sources or not. One that
  // only loads beside it: they split whatever the camera asks.
  const far = sourceAt(1e9, 'activated')
  for (const sources of [[far], [far, sourceAt(1e9, 'loaded')]])
    for (const [from, to] of [
      ['loaded', 'activated'],
      ['activated', 'loaded'],
    ] as const) {
      const streaming = resolveWorldStreaming({ worldStreamingTargetState: from })
      const set = sourcesOf(grids, sources, streaming, eye)
      const frame = follow(grids, set)
      const what = `${sources.length} sources, ${from} then ${to}`
      assert.equal(frame(undefined, eye)[1], from === 'loaded', what)
      streaming.targetState = to
      set.weigh()
      set.set(eye, [0, 0, -1])
      assert.equal(frame(undefined, eye)[1], to === 'loaded', `${what}: the eye still`)
    }
})

test('an HLOD cell above HLOD 0 an activated cell pulls in is activated; one a loaded cell pulls in is only loaded', () => {
  // Two HLOD 1 cells on a grid of 10 m cells that pulls in the coarser ones: cell 0 at the origin,
  // of the finest level, pulls in cell 1, of the level above, whose content no source meets.
  const bounds = Float64Array.of(-5, 0, -5, 5, 1, 5, -10, 0, -10, -9, 1, -9)
  const { chain, follow } = chainOf(
    { parent: [-1, -1], level: [1, 1], rung: [0, 1], grid: [1, 1] },
    bounds,
  )
  const grids = [grid(5, -1), grid(5, 1)]
  const pulls = createCoarserPulls({ grids, coarser: [null, { x: 0, z: 0, cells: 4 }] })
  for (const state of ['activated', 'loaded'] as const) {
    const set = sourcesOf(grids, [sourceAt(4, state), sourceAt(1e5, 'loaded')])
    const pulled = createHlodPulls(chain as never, grids, pulls, set)
    const words = follow(grids, set, pulled)()
    assert.equal(pulled.pulled(1), true, `${state}: pulled in`)
    assert.deepEqual(words, [state === 'loaded', state === 'loaded'], state)
  }
})

test('an HLOD cell an activated cell pulls in is activated; one a loaded cell pulls in is not', () => {
  // On an HLOD 0 grid of 10 m cells that pulls in the coarser ones: cell 0 at the origin, of the
  // finest level, pulls in cell 1, of the level above, whose content in its corner no source meets.
  const bounds = Float64Array.of(-5, 0, -5, 5, 1, 5, -10, 0, -10, -9, 1, -9)
  const chain = {
    ...{ parent: Int32Array.of(-1, -1), grid: Uint16Array.of(1, 1), rung: Uint8Array.of(0, 1) },
    bounds,
  }
  const grids = [grid(5, -1), grid(5, 0)]
  const pulls = createCoarserPulls({ grids, coarser: [null, { x: 0, z: 0, cells: 4 }] })
  for (const state of ['activated', 'loaded'] as const) {
    const set = sourcesOf(grids, [sourceAt(4, state), sourceAt(1e5, 'loaded')])
    const pulled = createHlodPulls(chain as never, grids, pulls, set)
    pulled.update()
    assert.deepEqual([pulled.pulled(1), pulled.lit(1)], [true, state === 'activated'], state)
  }
})

test('an HLOD cell an activated cell and a loaded one both pull in is activated', () => {
  // On an HLOD 0 grid of 10 m cells that pulls in the coarser ones: cell 0 at the origin, which a
  // source that activates meets, and cell 2 west of it, which one that only loads meets, both pull
  // in cell 1, of the level above, whose content in its corner no source meets.
  const bounds = Float64Array.of(-5, 0, -5, 5, 1, 5, -10, 0, -10, -9, 1, -9, -15, 0, -5, -5, 1, 5)
  const chain = {
    ...{ parent: Int32Array.of(-1, -1, -1), grid: Uint16Array.of(1, 1, 1) },
    ...{ rung: Uint8Array.of(0, 1, 0), bounds },
  }
  const grids = [grid(5, -1), grid(5, 0)]
  const pulls = createCoarserPulls({ grids, coarser: [null, { x: 0, z: 0, cells: 4 }] })
  const set = sourcesOf(grids, [sourceAt(4, 'activated'), sourceAt(-12, 'loaded')])
  const pulled = createHlodPulls(chain as never, grids, pulls, set)
  pulled.update()
  assert.deepEqual([pulled.pulled(1), pulled.lit(1)], [true, true])
})
