import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { watchFirstFrame, watchOpening } from './openWatch.ts'

const wait = () => new Promise((wake) => setTimeout(wake, 20))

test('an opening that never settles is named on the console with the step it waits in', async (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const stuck = watchOpening('models/avenue/manifest.json', 5)
  stuck.note('engine-preparation-start', 'Engine preparation started')
  watchOpening('models/avenue/manifest.json', 5).done()
  await wait()
  assert.equal(warned.mock.callCount(), 1)
  assert.match(
    String(warned.mock.calls[0].arguments[0]),
    /avenue\/manifest\.json.*not opened.*engine-preparation-start/,
  )
})

test('a world that has drawn nothing says where it stands; one with nothing to say is quiet', async (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  watchFirstFrame(() => ({ at: 'no session has opened', waits: [] }), 5)
  watchFirstFrame(() => null, 5)
  await wait()
  assert.equal(warned.mock.callCount(), 1)
  assert.match(String(warned.mock.calls[0].arguments[0]), /no frame drawn.*no session has opened/)
})

/** The console's warnings and informations, and the watches' timers, led by the test. */
function led(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const lines = (method: 'warn' | 'info') => {
    const { mock } = t.mock.method(console, method, () => {})
    return () => mock.calls.map((call) => String(call.arguments[0]))
  }
  return {
    warned: lines('warn'),
    told: lines('info'),
    tick: (ms: number) => t.mock.timers.tick(ms),
  }
}

test('what a first frame waits for is told once, no warning; once nothing is on its way, the world is said to draw nothing', (t) => {
  const { warned, told, tick } = led(t)
  let waits = ['programs compiling: water']
  watchFirstFrame(() => ({ at: 'its session is open and draws nothing', waits }), 10_000)
  tick(10_000)
  tick(10_000)
  assert.deepEqual(warned(), [], 'its programs compile: no fault')
  assert.deepEqual(told(), [
    '[trillion3d] no frame drawn 10 s after the world began: it waits for programs compiling: water',
  ])
  waits = []
  tick(10_000)
  tick(10_000)
  assert.deepEqual(warned(), [
    '[trillion3d] no frame drawn 30 s after the world began: its session is open and draws nothing',
  ])
  assert.equal(told().length, 1)
})

test('a watch ended between two looks says nothing more, and one whose frame came neither', (t) => {
  const { warned, told, tick } = led(t)
  let looks = 0
  const end = watchFirstFrame(() => (looks++, { at: 'stuck', waits: ['its pages'] }), 10)
  let drawn = false
  watchFirstFrame(() => (drawn ? null : { at: 'stuck', waits: ['its pages'] }), 10)
  tick(10)
  end()
  drawn = true
  tick(50)
  assert.equal(looks, 1)
  assert.equal(told().length, 2)
  assert.deepEqual(warned(), [])
})

test('an opening whose programs compile is told by their names, and warned of once none does', (t) => {
  const { warned, told, tick } = led(t)
  let compiling = ['programs compiling: visibility']
  const opening = watchOpening('world', 10, undefined, () => compiling)
  opening.note('engine-preparation-step', 'visibility programs')
  tick(10)
  assert.deepEqual(warned(), [])
  assert.match(
    told()[0],
    /has not opened after 0.01 s: it waits for programs compiling: visibility/,
  )
  compiling = []
  tick(10)
  assert.match(warned()[0], /not opened after 0.02 s; last step: .*visibility programs/)
})
