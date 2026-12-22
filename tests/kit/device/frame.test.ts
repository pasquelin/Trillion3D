import test from 'node:test'
import assert from 'node:assert/strict'
import { track } from '../../../packages/sdk-browser/src/lighting/deferred/compileLedger.ts'
import { compilesFlushed } from './frame.ts'

/** Lets the promises settled so far be heard. */
const heard = () => new Promise((done) => setImmediate(done))

test('compiles that end one after another are waited for past a minute; one that never does is refused', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const device = {} as GPUDevice
  const lands = ['first', 'second', 'third'].map((name) => {
    let land!: () => void
    track(device, new Promise<void>((resolve) => (land = resolve)), false, name)
    return land
  })
  let said = 'waiting'
  void compilesFlushed(device).then(
    () => (said = 'flushed'),
    (error: Error) => (said = error.message),
  )
  for (const land of lands) {
    t.mock.timers.tick(50_000)
    await heard()
    assert.equal(said, 'waiting', 'a program ended less than a minute ago')
    land()
    await heard()
  }
  assert.equal(said, 'flushed')

  track(device, new Promise(() => {}), false, 'stuck')
  void compilesFlushed(device).catch((error: Error) => (said = error.message))
  t.mock.timers.tick(60_000)
  await heard()
  assert.equal(said, 'A pipeline compile never settled')
})
