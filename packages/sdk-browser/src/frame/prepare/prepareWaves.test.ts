// The preparation asks the programs of the first image in waves that overlap, not one after the
// other (#1677): the lit programs and the temporal pass compile beside the geometry and the
// transparents' table, the lights' lists beside the cut. Each compile of the device is held until the
// test lands the ones asked so far (`gateCompiles`): a step that starts in the same round as another
// did not wait for that one's compiles.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { turns } from '../../../../../tests/kit/turns.ts'
import { gateCompiles } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { quadBackend } from '../backend/testScenes.fixture.ts'

test('the lit programs compile beside the geometry, the lights’ lists beside the cut: neither wave waits for the other', async () => {
  installGpuGlobals()
  const { device } = fakeDevice(BACKEND)
  const { land } = gateCompiles(device)
  /** The round of landings each step started in. */
  const rounds = new Map<string, number>()
  let round = 0
  const { fixture, backend } = quadBackend(device, {
    preparationStep: (step) => void (rounds.has(step) || rounds.set(step, round)),
  })
  let done = false
  const prepared = backend.prepare().finally(() => (done = true))
  while (!done && round < 200) {
    await turns(4)
    await land()
    round++
  }
  await prepared
  const at = (step: string) => {
    assert.ok(rounds.has(step), `the step ${step} ran`)
    return rounds.get(step)
  }
  assert.equal(
    at('transparent compaction'),
    at('lighting and antialiasing programs'),
    'the geometry and the transparents’ table do not wait for the lit programs',
  )
  assert.equal(at('GPU cut'), at('direct lights'), 'the cut does not wait for the lights’ lists')
  await backend.dispose()
  fixture.geometry.dispose()
  fixture.material.dispose()
})
