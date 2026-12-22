import test from 'node:test'
import assert from 'node:assert/strict'
import { HeldWorker, postedNames, withHeldWorkers } from './workerPool.fixture.ts'
import { createWorkerPool } from './workerPool.ts'

type Asked = { id: number; name: string }
type Answered = { id: number; refused?: true }

const poolOf = (size: number) =>
  createWorkerPool<Asked, Answered>({
    source: 'file:///held.js',
    size,
    depth: 1,
    refusal: (id) => ({ id, refused: true }),
  })

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

// A field's plan, asked while a cold store's cuts hold every worker, waited behind all of them, first in first out (#1599). Mutants,
// each red: the long work's bound left out (`if (long && pool.longHeld >= pool.size) return undefined` removed: the third cut takes
// the worker the plan freed); no worker past the pool's size (`+ (!long && pool.longHeld > 0 ? 1 : 0)` as `+ 0`: the plan queued).
test('a short request never waits behind long ones: long work holds the pool’s size at most, and a short one starts a worker past it', () =>
  withHeldWorkers(async () => {
    const pool = poolOf(2)
    void pool.submit({ name: 'cut 1' }, [], { long: true })
    void pool.submit({ name: 'cut 2' }, [], { long: true })
    void pool.submit({ name: 'cut 3' }, [], { long: true })
    assert.deepEqual(postedNames(), [['cut 1'], ['cut 2']], 'two cuts on the two workers')
    assert.equal(pool.waiting, 1, 'the third waits')
    const plan = pool.submit({ name: 'plan' })
    assert.deepEqual(postedNames(), [['cut 1'], ['cut 2'], ['plan']], 'a worker past the size')
    HeldWorker.made[2].answer('plan')
    assert.equal((await plan).refused, undefined)
    assert.deepEqual(
      postedNames()[2],
      ['plan'],
      'the third cut never takes the short work’s worker',
    )
    HeldWorker.made[0].answer('cut 1')
    await settle()
    assert.deepEqual(postedNames()[0], ['cut 1', 'cut 3'], 'it takes the worker a cut freed')
    assert.equal(pool.waiting, 0)
  }))

// Mutant: the long queue posted before the short (`if (post(pool, pool.queue, false)) post(pool, pool.longs, true)` with the queues
// swapped), red: the cut takes the worker before the plan.
test('the short requests queued go before the long ones, whatever order they came in', () =>
  withHeldWorkers(async () => {
    const pool = poolOf(1)
    void pool.submit({ name: 'cells' })
    void pool.submit({ name: 'cut' }, [], { long: true })
    void pool.submit({ name: 'plan' })
    assert.deepEqual(postedNames(), [['cells']], 'no long work held: no worker past the size')
    HeldWorker.made[0].answer('cells')
    await settle()
    assert.deepEqual(postedNames(), [['cells', 'plan']])
  }))

// Mutants, each red: a posted request withdrawn with its worker left running (`slot.worker.terminate()` removed from `withdraw`); a
// queued one left in its queue (`queue.splice(at, 1)` removed: the worker is posted it once free).
test('a request withdrawn answers the refusal: queued, it leaves the queue; posted, its worker stops and the pool lives on', () =>
  withHeldWorkers(async () => {
    const pool = poolOf(1)
    const queuedAbort = new AbortController()
    void pool.submit({ name: 'cells' })
    const queued = pool.submit({ name: 'queued' }, [], { signal: queuedAbort.signal })
    queuedAbort.abort()
    assert.equal((await queued).refused, true)
    HeldWorker.made[0].answer('cells')
    await settle()
    assert.deepEqual(postedNames(), [['cells']], 'never posted')
    const postedAbort = new AbortController()
    const posted = pool.submit({ name: 'measure' }, [], { long: true, signal: postedAbort.signal })
    assert.deepEqual(postedNames(), [['cells', 'measure']])
    postedAbort.abort()
    assert.equal((await posted).refused, true)
    assert.equal(HeldWorker.made[0].terminated, true, 'its worker stopped')
    assert.equal(pool.alive, true)
    void pool.submit({ name: 'cut' }, [], { long: true })
    assert.deepEqual(postedNames()[1], ['cut'], 'a new worker takes the next, the long work let go')
  }))

test('warm starts every worker ahead of a request, each greeted first, and a request goes to one of them', () =>
  withHeldWorkers(async () => {
    const pool = createWorkerPool<Asked, Answered>({
      source: 'file:///held.js',
      size: 3,
      depth: 1,
      refusal: (id) => ({ id, refused: true }),
      greeting: () => ({ name: 'hello' }),
    })
    pool.warm()
    assert.deepEqual(postedNames(), [['hello'], ['hello'], ['hello']])
    void pool.submit({ name: 'cut' }, [], { long: true })
    assert.equal(HeldWorker.made.length, 3, 'no worker past the warmed ones')
    assert.deepEqual(postedNames(), [['hello', 'cut'], ['hello'], ['hello']])
    pool.warm()
    assert.equal(HeldWorker.made.length, 3, 'warming twice starts none more')
  }))

test('a greeting known only after workers started is posted to them once, and read at start by those after', () =>
  withHeldWorkers(async () => {
    let hello: Asked | undefined = undefined
    const pool = createWorkerPool<Asked, Answered>({
      source: 'file:///held.js',
      size: 2,
      depth: 1,
      refusal: (id) => ({ id, refused: true }),
      greeting: () => hello,
    })
    void pool.submit({ name: 'cells' })
    pool.greet()
    assert.deepEqual(postedNames(), [['cells']], 'no greeting yet: none posted')
    hello = { id: 0, name: 'hello' }
    pool.greet()
    pool.warm()
    assert.deepEqual(postedNames(), [['cells', 'hello'], ['hello']])
  }))

// The cuts went first asked, first served, whatever the view: a mesh behind the camera held the one ahead (#1677). Mutant, red:
// `queue.splice(nextWaiting(queue), 1)` as `queue.shift()`.
test('a queued request goes by its rank as read when a worker frees, the lowest first, send order between equals', () =>
  withHeldWorkers(async () => {
    const pool = poolOf(1)
    const ranks: Record<string, number> = { behind: 700, ahead: 300, beside: 450 }
    void pool.submit({ name: 'first' }, [], { long: true })
    for (const name of ['behind', 'ahead', 'beside', 'unranked'])
      void pool.submit({ name }, [], {
        long: true,
        rank: ranks[name] ? () => ranks[name] : undefined,
      })
    HeldWorker.made[0].answer('first')
    await settle()
    ranks.behind = 100 // the view turned: what was behind is ahead now
    HeldWorker.made[0].answer('unranked')
    await settle()
    HeldWorker.made[0].answer('behind')
    await settle()
    HeldWorker.made[0].answer('ahead')
    await settle()
    assert.deepEqual(postedNames(), [['first', 'unranked', 'behind', 'ahead', 'beside']])
  }))

// Each worker freed ranked the whole queue, each rank reading the camera anew: N² reads of the view
// with a meadow's 1800 cuts queued (#1677). A post names its scan, one for every rank it reads, so
// a rank reads its view once per post. Mutant, red: no scan given (`rank?.()`).
test('the ranks read in one post share its scan, a later post another', () =>
  withHeldWorkers(async () => {
    const pool = poolOf(1)
    const scans: number[][] = []
    const rank = (scan: number) => (scans.at(-1)!.push(scan), 0)
    void pool.submit({ name: 'first' }, [], { long: true })
    for (const name of ['a', 'b', 'c']) void pool.submit({ name }, [], { long: true, rank })
    for (const name of ['first', 'a']) {
      scans.push([])
      HeldWorker.made[0].answer(name)
      await settle()
    }
    const [one, two] = scans
    assert.deepEqual([one.length, two.length], [3, 2], 'every rank queued read at each post')
    assert.equal(new Set(one).size, 1, 'one scan for the post')
    assert.equal(new Set(two).size, 1)
    assert.notEqual(one[0], two[0], 'a later post, another scan')
  }))
