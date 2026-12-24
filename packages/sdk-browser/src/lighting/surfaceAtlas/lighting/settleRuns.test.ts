// The update that brings the light of pages captured or copied to its end counts it (`lightSettled`): what the probes'
// rays read of the pages before is not their light, and their series opens again
// (`restartOnLightChange`, `../../../frame/systemsOff.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { settleRuns } from './surfaceLighting.ts'

test("the update that brings the pages' light to its end counts it, once", () => {
  const state = { settle: 0, lightSettled: 0, pagesDark: true }
  settleRuns(state, 1)
  assert.equal(state.lightSettled, 0, 'a light already settled ends nothing')
  state.settle = 6
  settleRuns(state, 4)
  assert.deepEqual([state.settle, state.lightSettled], [2, 0], 'still settling')
  settleRuns(state, 4)
  assert.deepEqual([state.settle, state.lightSettled], [0, 1], 'ended, by more runs than it took')
  settleRuns(state, 1)
  assert.equal(state.lightSettled, 1, 'once')
  state.settle = 1
  settleRuns(state, 1)
  assert.equal(
    state.lightSettled,
    1,
    'a light that changed over the pages held: the probes opened again at the change itself',
  )
  Object.assign(state, { settle: 1, pagesDark: true })
  settleRuns(state, 1)
  assert.equal(state.lightSettled, 2, 'pages captured again end again')
})
