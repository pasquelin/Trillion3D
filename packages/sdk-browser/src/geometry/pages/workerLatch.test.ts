// The one lifecycle of a worker that may fail (`workerLatch.ts`): served once its probe says yes,
// latched broken when it dies, made again after a release — and a probe that answers after its
// worker was released judges nothing. Nothing keeps a worker no task asks: a task a release
// overtook makes none, and one idle for its hold retires — its tasks stamping their use on the
// engine's CPU clock, which a wall clock set back does not move, the one wait of its hold armed
// again for the time left when it runs out.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createWorkerLatch } from './workerLatch.ts'

/** The timers and the engine's CPU clock (`cpuNow`) mocked, `tick` moving both and the wall clock
 *  (`Date.now`) alike — a wait that runs out reads the tick's end, as the mocked timers' own clock
 *  does —; `setBack` sets the wall clock back alone. */
function clocked(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let now = 0,
    wall = 1_700_000_000_000
  t.mock.method(performance, 'now', () => now)
  t.mock.method(Date, 'now', () => wall)
  return {
    tick(ms: number) {
      now += ms
      wall += ms
      t.mock.timers.tick(ms)
    },
    setBack: (ms: number) => void (wall -= ms),
  }
}

const worker = () => ({ alive: true, owed: 0, retired: false, retire() {} })

/** A worker that says whether it was retired. */
type Counted = { alive: boolean; owed: number; retired: boolean; retire(): void }

/** Workers that say whether they were retired, and those a latch made of them. */
function counted() {
  const made: Counted[] = []
  const make = () => {
    const one: Counted = {
      alive: true,
      owed: 0,
      retired: false,
      retire: () => {
        one.retired = true
      },
    }
    made.push(one)
    return one
  }
  return { made, make, alive: () => made.filter((kept) => !kept.retired).length }
}

test('a worker serves once its probe says yes, and stays broken once it dies', async () => {
  const latch = createWorkerLatch(worker, async () => true)
  assert.equal(latch.open(), undefined, 'nothing waits on the probe')
  await Promise.resolve()
  const served = latch.open()!
  assert.ok(served)
  served.alive = false
  assert.equal(latch.open(), undefined)
  assert.ok(latch.broken)
  latch.release()
  assert.ok(!latch.broken, 'a release opens it again')
})

test("a probe that answers after its worker's release latches nothing", async () => {
  const verdicts: ((ok: boolean) => void)[] = []
  const latch = createWorkerLatch(worker, () => new Promise<boolean>((done) => verdicts.push(done)))
  latch.open()
  latch.release()
  latch.open()
  verdicts[0](false)
  await Promise.resolve()
  assert.ok(!latch.broken, 'the released worker is no judge of the new one')
  verdicts[1](true)
  await Promise.resolve()
  assert.ok(latch.open())
})

test('without a probe a worker serves at once; none made, none served', () => {
  assert.ok(createWorkerLatch(worker).open())
  assert.equal(createWorkerLatch(() => undefined).open(), undefined)
})

test('a task a release overtook makes no worker; a task asked after it makes one', () => {
  const { made, make, alive } = counted()
  const latch = createWorkerLatch(make)
  const asked = latch.epoch
  assert.ok(latch.open(asked), 'its world served')
  latch.release()
  assert.equal(latch.open(asked), undefined, "a closed world's late task: on the main thread")
  assert.equal(made.length, 1, 'no worker made for it')
  assert.equal(alive(), 0, 'none left alive')
  assert.ok(latch.open(latch.epoch), "a new world's task opens one")
  assert.equal(alive(), 1)
  latch.release()
})

test('a worker no task asked for its hold retires, and the next task makes it again', (t) => {
  const clock = clocked(t)
  const { made, make, alive } = counted()
  const latch = createWorkerLatch(make, undefined, 1000)
  latch.open()
  clock.tick(600)
  latch.open()
  clock.tick(600)
  assert.equal(alive(), 1, 'a task within the hold keeps it')
  clock.tick(400)
  assert.equal(alive(), 0, 'retired once idle for the hold')
  assert.equal(latch.held, undefined)
  assert.ok(latch.open(latch.epoch), 'no release: a task asked before still serves')
  assert.equal(made.length, 2, 'made again')
  latch.release()
})

test('a wall clock set back holds an idle worker no longer than its hold', (t) => {
  const clock = clocked(t)
  const { make, alive } = counted()
  const latch = createWorkerLatch(make, undefined, 1000)
  latch.open()
  clock.tick(600)
  // A resume from sleep, or a correction of the time: an hour back.
  clock.setBack(3_600_000)
  clock.tick(400)
  assert.equal(alive(), 0, 'retired once idle for the hold')
  assert.equal(latch.held, undefined)
})

test('a worker still answering past its hold is kept until it owes nothing', (t) => {
  const clock = clocked(t)
  const { make, alive } = counted()
  const latch = createWorkerLatch(make, undefined, 1000)
  const busy = latch.open()!
  busy.owed = 1
  clock.tick(1000)
  assert.equal(alive(), 1, 'its task in flight keeps it')
  busy.owed = 0
  clock.tick(1000)
  assert.equal(alive(), 0, 'retired a hold after')
})

test('a broken latch stays broken past its idle hold', (t) => {
  const clock = clocked(t)
  const latch = createWorkerLatch(worker, undefined, 1000)
  latch.open()!.alive = false
  clock.tick(1000)
  assert.ok(latch.broken, 'a worker dead since its last task is no idle one')
  assert.equal(latch.open(), undefined, 'none made again')
})

test('a burst of tasks arms one wait for the hold, not one a task', (t) => {
  const armed = t.mock.method(globalThis, 'setTimeout')
  const latch = createWorkerLatch(worker, undefined, 1000)
  for (let k = 0; k < 100; k++) latch.open()
  assert.equal(armed.mock.callCount(), 1, 'one wait, whatever the tasks')
  latch.release()
})
