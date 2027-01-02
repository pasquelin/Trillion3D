// A growth of the cut's tables that throws (`queueDagGrowth`, asked by `tablesHeld`, which never
// holds the frame's cut for it — the tables grow beside the ones in place): what a join
// waits for (`GpuSelection.growing`, `../../placement/growth/grownCutStart.ts`, `cutAhead`) settles
// as the growth ends and never rejects — the join goes on, a growth it does not own failing —, and
// the failure is still told, the owner's work (`behind`, `state.pending`) that a drain and a landing
// await rejecting with it; with no drain asked, it is no unhandled rejection.
import test from 'node:test'
import assert from 'node:assert/strict'
import { tablesHeld } from './queueGrowth.ts'
import { createDagRuntimeState } from './runtime/runtimeState.ts'
import { askVisibleCap } from './visible/visibleGrowth.ts'
import { selectionTables } from './runtime/runtimeFace.ts'
import { voidCuts, type DagRun } from './runtime/runtimeOps.ts'
import type { DagResources } from './resources.ts'

/** The visible list asked to grow, on a device whose limits throw `failure` as it reads them. */
function throwingGrowth(failure: Error) {
  const resources = {
    owner: { cuts: [] },
    readbacks: { held: () => false },
    visibleCap: 0,
    listCap: 0,
    beside: { bytes: 0 },
    device: {
      get limits(): never {
        throw failure
      },
    },
  } as unknown as DagResources
  const state = createDagRuntimeState()
  state.growVisible = 8
  return { resources, state }
}

test('a growth that throws fails no join that waits for it, and its failure is still told', async () => {
  const failure = new Error('the device is gone')
  const { resources, state } = throwingGrowth(failure)
  assert.equal(tablesHeld(resources, state), false, 'the frame cuts on the tables in place')
  const growing = state.growing
  assert.ok(growing, 'a growth in flight')
  assert.equal(await growing, undefined, 'the wait settles, not rejected')
  assert.equal(state.growing, undefined, 'the growth ended')
  await assert.rejects(state.pending, failure, "the failure is the owner's work's")
})

// No drain asked while the growth fails: the platform tells no rejection unhandled — which, under
// its default, ends the process —, and the drain asked later still takes the failure. Mutant: the
// growth's work left with no handler of its own, told unhandled, red.
test('a growth that throws while nothing drains is no unhandled rejection, and a later drain takes its failure', async () => {
  const failure = new Error('the device is gone')
  const { resources, state } = throwingGrowth(failure)
  const unhandled: unknown[] = []
  const tell = (reason: unknown) => void unhandled.push(reason)
  process.on('unhandledRejection', tell)
  try {
    tablesHeld(resources, state)
    await state.growing
    // Turns of the event loop: the platform tells by then a rejection no handler took.
    await new Promise((resolve) => setTimeout(resolve, 10))
    assert.deepEqual(unhandled, [], 'none told unhandled')
  } finally {
    process.off('unhandledRejection', tell)
  }
  await assert.rejects(state.pending, failure, 'a drain takes the failure')
})

// The first image waits for the visible list asked (`firstImageWaits.ts`). Mutant: the slots made in the same growth, whose copies it
// would wait for too.
test('the slots owed are made in the growth after the visible list’s', async () => {
  const { resources, state } = throwingGrowth(new Error('refused'))
  let asked = 0
  const slots = { owed: 4, ask: () => (asked++, 4), more: () => [], grown() {}, refuse() {} }
  Object.assign(resources, { packed: { slots: { count: 4 } } })
  state.slots = slots
  tablesHeld(resources, state)
  assert.deepEqual([asked, state.makingVisible], [0, 8], 'the visible list alone')
  await assert.rejects(state.pending)
  assert.equal(state.growing, undefined)
  // Its next cut asks the slots, owed still, and no list.
  tablesHeld(resources, state)
  assert.deepEqual([asked, state.makingVisible], [1, 0], 'then the slots')
  await state.growing
})

// What a session's first image reads of its cut's list of visible clusters (`firstImageWaits.ts`, #1745). Mutants: `makingVisible`
// unread, or kept past the growth; the flags laid out anew counted; each red.
test('the cut says the list asked of it till it is made or refused, a second readback meanwhile too', async () => {
  const { resources, state } = throwingGrowth(new Error('refused'))
  const tables = {
    packed: { pageCount: 8 },
    listCaps: { visible: 8 },
    frames: { rows: {}, worlds: {}, previous: { table: {} } },
    workLayout: {},
  }
  const run = { resources: Object.assign(resources, tables), state } as unknown as DagRun
  const face = selectionTables(run)
  assert.equal(face.visibleAsked, 8, 'asked')
  tablesHeld(resources, state)
  assert.equal(face.visibleAsked, 8, 'made beside the one in place')
  // A readback of a cut made meanwhile, on the list in place, asks the same again.
  state.growVisible = 8
  await assert.rejects(state.pending)
  // The next readback asks again: a size the device refused is asked no more.
  askVisibleCap(resources, state, 6)
  const wanted = face.visibleAsked
  assert.ok(wanted > 0)
  state.refusedVisible = wanted
  askVisibleCap(resources, state, 6)
  assert.equal(face.visibleAsked, 0, 'refused: the list in place is kept')
  state.growVisible = wanted
  Object.assign(resources, { visibleCap: wanted })
  assert.equal(face.visibleAsked > face.visibleCap, false, 'in place: nothing more is asked')
  state.growVisible = 0
  state.growing = Promise.resolve()
  assert.equal(face.visibleAsked, 0, 'other tables made again ask no list')
  state.last = {} as NonNullable<typeof state.last>
  assert.equal(face.unread, false)
  voidCuts(state, true)
  assert.equal(face.unread, true, 'the roots changed: none read yet')
})
