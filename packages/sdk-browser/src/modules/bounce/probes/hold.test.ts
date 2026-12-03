// A held cache's probes are made off the frame: only the making the cache asked last is kept; one
// it dropped, or outran by asking again, is disposed when it lands, never kept beside the other.
import test from 'node:test'
import assert from 'node:assert/strict'
import { settleMaking } from './hold.ts'

/** A making the test lands by hand (`land`), its probes counting their disposals. */
function making(name: string) {
  const probes = { name, disposed: 0, dispose: () => void probes.disposed++ }
  let land!: () => void
  const promise = new Promise<typeof probes>((done) => (land = () => done(probes)))
  return { probes, promise, land }
}

const turn = () => new Promise((done) => setTimeout(done, 0))

test('a making outrun by a later one is disposed when it lands; the later one is kept', async () => {
  const hold: { making?: object } = {},
    kept: string[] = []
  let given = 0
  const ends = {
    kept: (probes: { name: string }) => void kept.push(probes.name),
    given: () => void given++,
    failed: () => assert.fail('no failure'),
  }
  const first = making('first'),
    second = making('second')
  settleMaking(hold, first.promise, () => true, ends)
  // The cache dropped its shape (`hold.making` forgotten), then asked the same shape again.
  hold.making = undefined
  settleMaking(hold, second.promise, () => true, ends)
  first.land()
  second.land()
  await turn()
  assert.deepEqual(kept, ['second'])
  assert.equal(first.probes.disposed, 1, 'the outrun making given back')
  assert.equal(second.probes.disposed, 0)
  assert.equal(given, 1)
})

test('a making for a device no longer current is given back; a failure is said only for the last asked', async () => {
  const hold: { making?: object } = {},
    failed: unknown[] = []
  let given = 0
  const ends = { kept: () => assert.fail('nothing kept'), given: () => void given++ }
  const stale = making('stale')
  settleMaking(hold, stale.promise, () => false, { ...ends, failed: (e) => void failed.push(e) })
  stale.land()
  await turn()
  assert.equal(stale.probes.disposed, 1)
  settleMaking(hold, Promise.reject(new Error('outrun')), () => true, {
    ...ends,
    failed: (e) => void failed.push(e),
  })
  settleMaking(hold, Promise.reject(new Error('last')), () => true, {
    ...ends,
    failed: (e) => void failed.push(e),
  })
  await turn()
  assert.deepEqual(
    failed.map((e) => (e as Error).message),
    ['last'],
  )
  assert.equal(given, 3)
})

test('a making kept whose keeping throws is said, and what it kept is not given back', async () => {
  const hold: { making?: object } = {},
    failed: unknown[] = []
  let given = 0
  const one = making('one')
  settleMaking(hold, one.promise, () => true, {
    kept() {
      throw new Error('keeping failed')
    },
    given: () => void given++,
    failed: (error) => void failed.push(error),
  })
  one.land()
  await turn()
  assert.deepEqual(
    failed.map((error) => (error as Error).message),
    ['keeping failed'],
  )
  assert.equal(given, 0, 'what was kept stays')
  assert.equal(one.probes.disposed, 0)
})

test('a making that failed, the last asked, is forgotten: the cache asks none; one outrun leaves the last asked', async () => {
  const hold: { making?: object } = {}
  const ends = { kept: () => assert.fail('nothing kept'), given: () => {}, failed: () => {} }
  settleMaking(hold, Promise.reject(new Error('last')), () => true, ends)
  await turn()
  assert.equal(hold.making, undefined, 'no making asked any more')
  settleMaking(hold, Promise.reject(new Error('outrun')), () => true, ends)
  const later = making('later')
  settleMaking(hold, later.promise, () => true, ends)
  const asked = hold.making
  await turn()
  assert.equal(hold.making, asked, 'the making asked after it stays asked')
})
