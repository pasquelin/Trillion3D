// A growth of the cut's tables that throws (`queueDagGrowth`, asked by `tablesHeld`): what a join
// waits for (`GpuSelection.growing`, `../../placement/growth/grownCutStart.ts`, `cutAhead`) settles
// as the growth ends and never rejects — the join goes on, a growth it does not own failing —, and
// the failure is still told, the owner's work (`behind`, `state.pending`) that a drain and a landing
// await rejecting with it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { tablesHeld } from './queueGrowth.ts'
import { createDagRuntimeState } from './runtime/runtimeState.ts'
import type { DagResources } from './resources.ts'

test('a growth that throws fails no join that waits for it, and its failure is still told', async () => {
  const failure = new Error('the device is gone')
  // The visible list asked to grow, on a device whose limits throw as it reads them.
  const resources = {
    owner: { cuts: [] },
    readbacks: { held: () => false },
    visibleCap: 0,
    listCap: 0,
    device: {
      get limits(): never {
        throw failure
      },
    },
  } as unknown as DagResources
  const state = createDagRuntimeState()
  state.growVisible = 8
  assert.equal(tablesHeld(resources, state), true, 'no cut while the tables grow')
  const growing = state.growing
  assert.ok(growing, 'a growth in flight')
  assert.equal(await growing, undefined, 'the wait settles, not rejected')
  assert.equal(state.growing, undefined, 'the growth ended')
  await assert.rejects(state.pending, failure, "the failure is the owner's work's")
})
