// The roots a growth brings join the running GPU cut in place at the next frame entry
// (`startGrownCut`, `GpuSelection.appendRoots`). A cut made beside it for fewer roots, landed but not
// adopted yet, takes the roots that came since into its room, adopted at once; one with no room for
// them is released when the running cut takes them instead; and a running cut whose list is
// growing between two frames takes them at the next entry rather than a whole cut packed, a join
// landing meanwhile waiting for that growth (`cutAhead`), never a frame more. The
// worlds the host sends hold the appended roots' at once: a host walk before their adoption
// compares them as the cut holds them, never as zeros. One cut is made beside it at a time, a
// landed one for fewer roots, without room for the rest, released before the next is made: sources
// streamed over many images never hold the tables of several cuts at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPlacementRows, growPlacementRows, placementWorld } from '../rows/rows.ts'
import { sceneRoots, scenePages } from '../../geometry/dag/cut/cutFrontierScene.fixture.ts'
import { webgpuPlacementApi } from './webgpuGrowth.ts'
import { cutAhead, startGrownCut } from './grownCutStart.ts'
import type { GpuSelection } from '../../gpu/core/selection.ts'
import { createChangedRuns } from '../../geometry/residency/ranges.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { reportsIn } from '../../session/thrown.fixture.ts'

/** A cut that counts what it took in place, and its releases; it takes nothing while growing. */
const fakeCut = () => ({
  growing: undefined as Promise<void> | undefined,
  taken: [] as number[],
  disposed: 0,
  full: false,
  fitsRoots() {
    return !this.full
  },
  appendRoots(roots: readonly unknown[]) {
    if (this.growing || this.full) return false
    this.taken.push(roots.length)
    return true
  },
  dispose() {
    this.disposed++
  },
})

/** A session holding one placed root on a one-row buffer, its running cut, and `grow`: the buffer
 *  grown by one row, as an owner hands it (`growWebgpuPlacements`). The session reads nothing else
 *  while the running cut takes the roots: a cut made beside it would read the row cache. */
function session() {
  const refusals: string[][] = []
  const cut = fakeCut()
  let rows = createPlacementRows(1)
  const [held] = sceneRoots(scenePages(4, 2), [placementWorld(rows, 0)])
  const root = { ...held, placement: { rows, index: 0 }, world: placementWorld(rows, 0) }
  const rt = {
    run: { gpuSelection: cut, movedWorlds: createChangedRuns() },
    layout: { selectionRoots: [root], worldUpdates: new Float32Array(4 * 16) },
    // No blended surface and no deformation: nothing else reads the rows.
    setup: { blendCopies: [], pagedBlendCopies: new Map(), deformationBlocks: [] },
    blendState: { blendGpu: [] },
    vis: {},
    gpu: { device: {} },
    signal: new AbortController().signal,
    context: { onContentRefused: (what: string, reason: string) => refusals.push([what, reason]) },
  } as unknown as WebgpuPagesRuntime
  const grow = () => {
    const to = growPlacementRows(rows, rows.capacity + 1)
    webgpuPlacementApi(rt).growPlacements(rows, to)
    rows = to
  }
  return { rt, cut, grow, refusals }
}

/** `session()` with a cut made beside its running one for its first growth landed, not adopted —
 *  the state `makeCut` leaves —, `full` when it has no room left, then a second growth. */
function landedBeside(full: boolean) {
  const s = session()
  s.grow()
  const made = Object.assign(fakeCut(), { full }),
    growth = s.rt.growth!
  growth.asked = false
  growth.ready = { cut: made as unknown as GpuSelection, roots: 2 }
  s.grow()
  return { ...s, made, growth }
}

test('a made cut not adopted takes the roots that came since into its room, adopted at once', () => {
  const { rt, cut, made, growth } = landedBeside(false)
  // It holds the session's root and the first growth's; the second's rows bring the rest.
  const lacked = growth.roots.length - 1
  assert.equal(startGrownCut(rt), true, 'they join this very image')
  assert.deepEqual(made.taken, [lacked], 'the roots it lacked, in place')
  assert.equal(growth.ready?.cut, made as unknown as GpuSelection, 'the made cut is ready')
  assert.equal(growth.ready?.roots, 1 + growth.roots.length)
  assert.equal(growth.ready?.inPlace, undefined, 'swapped in for the running one')
  assert.deepEqual(cut.taken, [], 'the running cut takes none')
  assert.equal(made.disposed + cut.disposed, 0)
})

test('a made cut not adopted with no room for them is released when the running cut takes the roots in place', () => {
  const { rt, cut, made, growth } = landedBeside(true)
  assert.equal(startGrownCut(rt), true)
  assert.equal(made.disposed, 1, 'the made cut is released, never left behind')
  assert.equal(growth.ready?.cut, cut as unknown as GpuSelection, 'the running cut is ready')
  assert.equal(growth.ready?.inPlace, true)
  assert.equal(cut.disposed, 0)
})

test('a cut whose list grows takes the roots at the next frame entry, no cut made', () => {
  const { rt, cut, grow } = session()
  grow()
  cut.growing = Promise.resolve()
  startGrownCut(rt)
  const growth = rt.growth!
  assert.equal(growth.making, undefined, 'no cut packed beside it')
  assert.equal(growth.asked, true, 'asked again at the next entry')
  assert.deepEqual(cut.taken, [])
  cut.growing = undefined
  startGrownCut(rt)
  assert.deepEqual(cut.taken, [growth.roots.length], 'taken in place once the list grew')
  assert.equal(growth.ready?.inPlace, true)
  assert.equal(growth.asked, false)
})

test('a join whose roots the room holds while the list grows waits for the growth, the entry after it takes them', async () => {
  const { rt, cut, grow } = session()
  let grown!: () => void
  cut.growing = new Promise<void>((settle) => (grown = settle))
  grow()
  // A frame entry meanwhile takes none: the join waits for the growth, never a frame later.
  startGrownCut(rt)
  const waits = cutAhead(rt)
  assert.equal(waits, cut.growing, 'the join waits for the growth')
  assert.equal(rt.growth!.making, undefined, 'no cut packed beside it')
  cut.growing = undefined
  grown()
  await waits
  assert.equal(startGrownCut(rt), true, 'the entry after it takes them')
  assert.deepEqual(cut.taken, [rt.growth!.roots.length], 'in place')
})

test('the roots taken in place join the worlds the host sends, at their ranks', () => {
  const { rt, grow } = session()
  grow()
  const growth = rt.growth!
  const [root] = growth.roots as unknown as { world: { elements: ArrayLike<number> } }[]
  ;(root.world.elements as Float64Array)[12] = 7.5
  startGrownCut(rt)
  assert.deepEqual(
    [...rt.layout.worldUpdates.subarray(16, 32)],
    [...Float32Array.from(root.world.elements)],
    'rank 1 holds its world',
  )
})

test('a cut the device refuses is said by name: the running cut stays, the session is not lost', async () => {
  const { rt, cut, grow, refusals } = session()
  Object.assign(rt.layout, { rows: {}, packedPages: [] })
  ;(rt.run as { lost?: boolean }).lost = false
  cut.full = true
  grow()
  startGrownCut(rt)
  await rt.growth!.making
  assert.equal(refusals.length, 1, 'said once, by name')
  assert.match(refusals[0][1], /refused the cut/)
  assert.equal(rt.run.gpuSelection, cut as unknown as GpuSelection, 'the running cut is kept')
  assert.equal(rt.run.lost, false, 'no lost device: nothing reopens')
  assert.equal(rt.growth!.ready, undefined)
  assert.equal(cut.disposed, 0)
})

test('one cut is made at a time: roots that come while it is made wait for it to land', async () => {
  const { rt, cut, grow } = session()
  Object.assign(rt.layout, { rows: {}, packedPages: [] })
  cut.full = true
  grow()
  startGrownCut(rt)
  const growth = rt.growth!,
    making = growth.making
  assert.ok(making, 'a cut is made beside the running one')
  // A source streamed in a frame later: the cut being made holds its tables, no second one is asked.
  grow()
  startGrownCut(rt)
  assert.equal(growth.making, making, 'no second cut made while the first one is')
  assert.equal(growth.asked, true, 'asked again once it landed')
  await making
  assert.equal(growth.making, undefined, 'landed: the next entry may make one')
})

test('a landed cut for fewer roots, without room for the rest, is released before a cut over them all is made', async () => {
  const { rt, cut, grow } = session()
  Object.assign(rt.layout, { rows: {}, packedPages: [] })
  cut.full = true
  grow()
  const landed = Object.assign(fakeCut(), { full: true }),
    growth = rt.growth!
  growth.ready = { cut: landed as unknown as GpuSelection, roots: 2 }
  grow()
  startGrownCut(rt)
  assert.equal(landed.disposed, 1, 'its tables released before the new cut asks its own')
  assert.equal(growth.ready, undefined)
  await growth.making
})

// Mutant: the callback's error let through, red: the join whose roots wait ends as a refused one.
test("an app's refusal callback that throws is reported, the join waiting for the cut going on", async (t) => {
  const { reported, said } = reportsIn(t)
  const { rt, cut, grow } = session()
  Object.assign(rt.layout, { rows: {}, packedPages: [] })
  const own = new Error('app callback')
  rt.context.onContentRefused = () => {
    throw own
  }
  cut.full = true
  grow()
  await cutAhead(rt)
  assert.deepEqual(reported, [own], 'as it was thrown')
  assert.equal(said(), 1, 'said on the console')
  assert.equal(rt.growth!.making, undefined)
  assert.equal(rt.growth!.roots.length, 1, 'the roots wait still')
})
