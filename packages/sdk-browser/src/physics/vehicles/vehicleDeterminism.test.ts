// The same inputs give the same vehicles, step for step, bit for bit: a chase of eighteen vehicles
// (`vehicleChase.fixture.ts`) — collisions, every step's pedals, wheel and gear, a grip set and
// settings tuned live — run twice on the one-thread module, then on the threaded one stepped by two
// threads and by eight, which runs the vehicles' step listeners in jobs of eight on any of its
// threads. Read by id: a step's poses by slot, its events as a set. The module is deterministic for
// one binary; the one-thread and threaded modules are two, built without cross-platform
// determinism: whether they agree is told by the step they first part at.
// Needs the modules built with the vehicle sources (layout 34).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startModule, startThreaded } from '../module.fixture.ts'
import { CHASE_VEHICLES, chase, firstDivergence, type Chase } from './vehicleChase.fixture.ts'

/** The chase on the threaded module stepped by `count` threads. */
async function threaded(count: number) {
  const pool = await startThreaded(count)
  try {
    return chase(pool.jolt)
  } finally {
    await pool.close()
  }
}

/** Each run once, kept for every test that reads it. */
const runs = new Map<string, Promise<Chase>>()
const run = (name: string, start: () => Promise<Chase>) => {
  if (!runs.has(name)) runs.set(name, start())
  return runs.get(name)!
}
const alone = () => run('one thread', async () => chase(await startModule()))
const again = () => run('one thread again', async () => chase(await startModule()))
const two = () => run('two threads', () => threaded(2))
const eight = () => run('eight threads', () => threaded(8))

/** Asserts `b` is `a` at every step and at its end: every body's last pose, every vehicle's and
 *  wheel's last state. */
function assertSame(a: Chase, b: Chase, what: string) {
  const step = firstDivergence(a, b)
  assert.equal(step, -1, `${what} part at step ${step}`)
  assert.deepEqual(b.poses, a.poses, `${what}: the bodies' last poses`)
  assert.deepEqual(b.states, a.states, `${what}: the vehicles' and wheels' last states`)
}

test('the chase is a chase: its vehicles all drive, into each other and into crates', async () => {
  const { states, hits, hashes } = await alone()
  assert.equal(hashes.length, 600)
  assert.ok(CHASE_VEHICLES > 16, `${CHASE_VEHICLES} vehicles: three jobs of step listeners`)
  assert.equal(states.size, CHASE_VEHICLES, 'every vehicle wrote its state')
  assert.ok(hits.vehicles >= 3, `${hits.vehicles} vehicles struck vehicles`)
  assert.ok(hits.crates >= 2, `${hits.crates} vehicles struck crates`)
})

test('the one-thread module runs the chase twice the same, step for step', async () => {
  assertSame(await alone(), await again(), 'two runs on one thread')
})

test('the threaded module runs the chase the same on two threads and on eight', async () => {
  assertSame(await two(), await eight(), 'two threads and eight')
})

test('the one-thread and the threaded module run the chase the same, or tell where they part', async () => {
  assertSame(await alone(), await two(), 'one thread and two')
})
