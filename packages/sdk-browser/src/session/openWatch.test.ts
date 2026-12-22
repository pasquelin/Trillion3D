import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { watchFirstFrame, watchOpening, type Waited } from './openWatch.ts'

/** The console's warnings and informations, and the watches' timers, led by the test. */
function led(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const lines = (method: 'warn' | 'info') => {
    const { mock } = t.mock.method(console, method, () => {})
    return () => mock.calls.map((call) => String(call.arguments[0]))
  }
  const looks = (count: number) => {
    for (let look = 0; look < count; look++) t.mock.timers.tick(10_000)
  }
  return { warned: lines('warn'), told: lines('info'), looks }
}
const water = (done: number): Waited[] => [{ what: 'programs compiling: water', done }]
const BEGAN = '[trillion3d] no frame drawn'

test('what a first frame waits for is told, no warning; once nothing is on its way, the world is said to draw nothing', (t) => {
  const { warned, told, looks } = led(t)
  let waits = water(0)
  watchFirstFrame(() => ({ at: 'its session is open and draws nothing', waits }))
  looks(2)
  assert.deepEqual(warned(), [], 'its programs compile: no fault')
  assert.deepEqual(told(), [
    `${BEGAN} 10 s after the world began: it waits for: programs compiling: water`,
  ])
  waits = []
  looks(1)
  assert.deepEqual(
    warned(),
    [],
    'its last program has just landed: the frame may be a moment behind',
  )
  looks(3)
  assert.deepEqual(warned(), [
    `${BEGAN} 40 s after the world began: its session is open and draws nothing`,
  ])
  assert.equal(told().length, 1)
})

test('a wait that becomes another is told again; one that stands still a minute is warned of once', (t) => {
  const { warned, told, looks } = led(t)
  let waits: Waited[] = [{ what: 'Loading the models', done: 0 }]
  watchFirstFrame(() => ({ at: 'stuck', waits }))
  looks(1)
  waits = water(0)
  looks(6)
  assert.equal(told().length, 2, 'the models, then the programs')
  assert.match(told()[1], /20 s .*programs compiling: water$/)
  assert.deepEqual(warned(), [], 'still for 50 s')
  looks(60)
  assert.deepEqual(warned(), [
    `${BEGAN} 80 s after the world began: it still waits, unchanged for 60 s, for: programs compiling: water`,
  ])
})

test('a long wait that advances under the same words is never warned of', (t) => {
  const { warned, told, looks } = led(t)
  let landed = 0
  watchFirstFrame(() => ({ at: 'stuck', waits: water(Math.floor(landed++ / 5)) }))
  looks(60)
  assert.deepEqual(warned(), [])
  assert.equal(told().length, 1)
})

test('a scene filled after the first look is watched too, given a whole delay; a watch over or ended looks no more', (t) => {
  const { warned, looks } = led(t)
  let filled = false,
    over = false,
    count = 0
  const stage = () => {
    count++
    if (over) return 'over' as const
    return filled ? { at: 'draws nothing', waits: [] } : null
  }
  const end = watchFirstFrame(stage)
  looks(1)
  filled = true
  looks(1)
  assert.deepEqual(warned(), [], 'filled since the last look')
  looks(1)
  assert.deepEqual(warned(), [`${BEGAN} 30 s after the world began: draws nothing`])
  over = true
  looks(5)
  assert.equal(count, 4, 'over: one look, the last')
  end()
  watchFirstFrame(stage)()
  looks(5)
  assert.equal(count, 4, 'ended: none')
})

test('an opening is told by its step and its programs, warned of once neither moves for a minute', (t) => {
  const { warned, told, looks } = led(t)
  let landed = 0
  const opening = watchOpening('models/avenue/manifest.json', undefined, undefined, () =>
    water(landed),
  )
  opening.note('preparation', 'Reading the cache')
  looks(5)
  opening.note('preparation', 'Reading the cache')
  looks(5)
  landed++
  looks(6)
  assert.deepEqual(warned(), [], 'a page read, a program landed: it advances')
  assert.equal(told().length, 1)
  assert.match(
    told()[0],
    /avenue\/manifest\.json: the session has not opened after 10 s: it waits for: preparation \(Reading the cache\); programs compiling: water$/,
  )
  looks(20)
  assert.equal(warned().length, 1)
  assert.match(warned()[0], /not opened after .*unchanged for 60 s, for: preparation/)
})

test('an opening done is watched no more', (t) => {
  const { warned, told, looks } = led(t)
  watchOpening('world').done()
  looks(20)
  assert.deepEqual([warned(), told()], [[], []])
})

test('nothing on its way is warned of at two looks in a row only, the first look included; a wait that comes back is not told again', (t) => {
  const { warned, told, looks } = led(t)
  let waits: Waited[] = []
  watchFirstFrame(() => ({ at: 'draws nothing', waits }))
  for (let turn = 0; turn < 4; turn++) {
    waits = []
    looks(1)
    waits = water(turn)
    looks(1)
  }
  assert.deepEqual(warned(), [], 'its last program may have landed just before each look')
  assert.equal(told().length, 1, 'the same wait, told once')
  waits = []
  looks(2)
  assert.deepEqual(warned(), [`${BEGAN} 100 s after the world began: draws nothing`])
})
