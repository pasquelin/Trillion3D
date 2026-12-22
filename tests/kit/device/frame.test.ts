import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { track } from '../../../packages/sdk-browser/src/lighting/deferred/compileLedger.ts'
import { compilesFlushed } from './frame.ts'

/** Lets the promises settled so far be heard. */
const heard = () => new Promise((done) => setImmediate(done))

/** `count` seconds of the mocked clock of `t`, what each lets go heard before the next. */
async function seconds(t: TestContext, count: number) {
  for (let second = 0; second < count; second++) {
    t.mock.timers.tick(1000)
    await heard()
  }
}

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
    await seconds(t, 50)
    assert.equal(said, 'waiting', 'a program ended less than a minute ago')
    land()
    await heard()
  }
  assert.equal(said, 'flushed')

  track(device, new Promise(() => {}), false, 'stuck')
  void compilesFlushed(device).catch((error: Error) => (said = error.message))
  await seconds(t, 60)
  assert.equal(said, 'A pipeline compile never settled: programs compiling: stuck')
})

test('the minute counts from the last compile that ended, a stuck one named at its end', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const device = {} as GPUDevice
  let land!: () => void
  track(device, new Promise(() => {}), false, 'stuck')
  track(device, new Promise<void>((resolve) => (land = resolve)), false, 'quick')
  let said = 'waiting'
  void compilesFlushed(device).catch((error: Error) => (said = error.message))
  await seconds(t, 20)
  land()
  await heard()
  await seconds(t, 59)
  assert.equal(said, 'waiting', 'a program ended 59 s ago')
  await seconds(t, 2)
  assert.equal(said, 'A pipeline compile never settled: programs compiling: stuck')
})
