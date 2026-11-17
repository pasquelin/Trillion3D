// The graph programs the any-hit test cuts by are held until every pass that casts rays has its kernels ready for the new set.

import test from 'node:test'
import assert from 'node:assert/strict'
import { createMaskHold } from './sceneMaskHold.ts'
import { NO_SCENE_MASKS, type SceneMaskPrograms } from './sceneMaskPrograms.ts'
import { isReady, newest, next, old, pass } from './sceneMaskHold.fixture.ts'
import { NO_GATE } from '../../deferred/gatedDevice.fixture.ts'
import { NO_GATE as LEDGER_NO_GATE, type LandingGate } from '../../deferred/compileLedger.ts'

/** A program maker that notes what it made; what it made is ready once `ready` holds it. */
const makerOf =
  (made: SceneMaskPrograms[], ready: Set<SceneMaskPrograms>) => (programs: SceneMaskPrograms) => {
    made.push(programs)
    return {
      get ready() {
        return ready.has(programs)
      },
      programs,
    }
  }

test('the first set is held at once, and the same set is held again', () => {
  const hold = createMaskHold()
  assert.equal(hold.settle(old, 1, undefined, NO_GATE), old)
  assert.equal(hold.settle(old, 2, undefined, NO_GATE), old)
})

test('the held set stands until every pass that ran has its kernels ready for the new one, then all swap together', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const a = { next: true },
    b = { next: false }
  assert.equal(hold.use('a', '', pass(a), isReady)?.programs, old)
  assert.equal(hold.use('b', '', pass(b), isReady)?.programs, old)
  assert.equal(
    hold.settle(next, 2, undefined, NO_GATE),
    old,
    'b is not ready: the held set stands for both',
  )
  hold.use('a', '', pass(a), isReady)
  hold.use('b', '', pass(b), isReady)
  assert.equal(hold.settle(next, 3, undefined, NO_GATE), old)
  b.next = true
  hold.use('a', '', pass(a), isReady)
  hold.use('b', '', pass(b), isReady)
  assert.equal(hold.settle(next, 4, undefined, NO_GATE), next, 'both ready: swapped')
  assert.equal(hold.use('a', '', pass(a), isReady)?.programs, next)
})

test('a pass that did not run since the last settling does not hold the swap back', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  hold.use('idle', '', pass({ next: false }), isReady)
  hold.settle(old, 2, undefined, NO_GATE)
  assert.equal(hold.settle(next, 3, undefined, NO_GATE), next)
})

test('settled again in the same image, the answer is the same', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  hold.use('b', '', pass({ next: false }), isReady)
  assert.equal(hold.settle(next, 2, undefined, NO_GATE), old)
  assert.equal(
    hold.settle(next, 2, undefined, NO_GATE),
    old,
    'a second ask in the image does not count the passes again',
  )
  assert.equal(hold.settle(NO_SCENE_MASKS, 2, undefined, NO_GATE), old)
})

test('while graphs keep joining, the newest ready set among those wanted is swapped to', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const ready = new Set<SceneMaskPrograms>([old])
  const made: SceneMaskPrograms[] = []
  const make = makerOf(made, ready)
  hold.use('a', '', make, isReady)
  assert.equal(hold.settle(next, 2, undefined, NO_GATE), old)
  ready.add(next)
  hold.use('a', '', make, isReady)
  assert.equal(
    hold.settle(newest, 3, undefined, NO_GATE),
    next,
    'the newest is not ready, the one before it is',
  )
})

test('a pass that is not ready for the held set keeps running on the last set it had ready', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const done = { next: false }
  assert.equal(hold.use('rare', '', pass(done), isReady)?.programs, old)
  hold.use('often', '', pass({ next: true }), isReady)
  hold.settle(next, 2, undefined, NO_GATE)
  assert.equal(hold.settle(next, 3, undefined, NO_GATE), next)
  assert.equal(
    hold.use('rare', '', pass(done), isReady)?.programs,
    old,
    'its new kernel is compiling',
  )
  done.next = true
  assert.equal(hold.use('rare', '', pass(done), isReady)?.programs, next)
})

test('only the newest wanted set is made: an older candidate is looked up among the kernels already made, never started', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const made: SceneMaskPrograms[] = []
  const ready = new Set<SceneMaskPrograms>([old])
  const make = makerOf(made, ready)
  hold.use('a', '', make, isReady)
  hold.settle(next, 2, undefined, NO_GATE)
  hold.use('a', '', make, isReady)
  made.length = 0
  // `newest` joins, `next` stays a candidate: only `newest` is made, `next` (made while it was the newest) is looked up.
  hold.settle(newest, 3, undefined, NO_GATE)
  assert.deepEqual(made, [newest])
  ready.add(next)
  made.length = 0
  hold.use('a', '', make, isReady)
  assert.equal(hold.settle(newest, 4, undefined, NO_GATE), next)
  assert.deepEqual(made.filter((set) => set === old || set === next).length, 1, 'held set only')
})

test('a pass that was not around when a candidate was the newest does not make it later', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  hold.use('first', '', pass({ next: false }), isReady)
  hold.settle(next, 2, undefined, NO_GATE)
  const made: SceneMaskPrograms[] = []
  hold.use(
    'late',
    '',
    (programs) => {
      made.push(programs)
      return { ready: true, programs }
    },
    isReady,
  )
  hold.settle(newest, 3, undefined, NO_GATE)
  assert.deepEqual(made, [old, newest], 'next was never made for the late pass')
})

test('a pass keyed by two kernel keys is two consumers: each falls back to its own last kernels', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const ready = new Set<string>(['plain|old'])
  const make = (key: string) => (programs: SceneMaskPrograms) => ({
    get ready() {
      return ready.has(`${key}|${programs === old ? 'old' : 'next'}`)
    },
    programs,
  })
  assert.equal(hold.use('p', 'plain', make('plain'), isReady)?.programs, old)
  hold.settle(next, 2, undefined, NO_GATE)
  hold.settle(next, 3, undefined, NO_GATE)
  ready.add('plain|next')
  hold.use('p', 'plain', make('plain'), isReady)
  assert.equal(hold.settle(next, 4, undefined, NO_GATE), next)
  const other = hold.use('p', 'clouds', make('clouds'), isReady)
  assert.equal(other?.programs, next, 'no earlier kernels under this key: the held set, not ready')
  assert.equal(other?.kernel.ready, false)
  assert.equal(hold.use('p', 'plain', make('plain'), isReady)?.programs, next)
})

test('a pass whose kernels failed to compile is settled as failed: said once, it stays on its last set and does not hold the swap back', () => {
  let compiling = true
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const failing = pass({ next: false }),
    fine = pass({ next: true })
  hold.use('broken', '', failing, isReady, () => compiling)
  hold.use('fine', '', fine, isReady)
  const said: string[] = []
  assert.equal(
    hold.settle(next, 2, (name) => said.push(name), NO_GATE),
    old,
    'still compiling: waited for',
  )
  compiling = false
  hold.use('broken', '', failing, isReady, () => compiling)
  hold.use('fine', '', fine, isReady)
  assert.equal(
    hold.settle(next, 3, (name) => said.push(name), NO_GATE),
    next,
    'refused: not waited for',
  )
  assert.deepEqual(said, ['broken|'])
  assert.equal(
    hold.use('broken', '', failing, isReady, () => compiling)?.programs,
    old,
    'it stays on its last ready set',
  )
  assert.equal(hold.use('fine', '', fine, isReady)?.programs, next, 'the others swap')
})

test('only the pass own compile is waited for: other work compiling on the device does not hide a refusal', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const refused = pass({ next: false })
  hold.use('refused', '', refused, isReady, () => false)
  const said: string[] = []
  assert.equal(
    hold.settle(next, 2, (name) => said.push(name), NO_GATE),
    next,
    'its kernels are neither ready nor compiling: refused, not waited for',
  )
  assert.deepEqual(said, ['refused|'])
})

test('a pass evicted while its refused set is still wanted is not told again when it comes back', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const said: string[] = []
  const report = (name: string) => said.push(name)
  const refused = pass({ next: false })
  const slow = pass({ next: false })
  hold.use('p', '', refused, isReady, () => false)
  hold.use('slow', '', slow, isReady)
  hold.settle(next, 2, report, NO_GATE)
  // Another pass keeps the swap waiting, so the set stays wanted while `p` is forgotten.
  for (let image = 3; image < 700; image++) {
    hold.use('slow', '', slow, isReady)
    hold.settle(next, image, report, NO_GATE)
  }
  hold.use('p', '', refused, isReady, () => false)
  hold.settle(next, 700, report, NO_GATE)
  assert.deepEqual(said, ['p|'], 'said once, the set being wanted all along')
})

test('a refusal is said once for the set, whatever the passes that come and go', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const said: string[] = []
  const report = (name: string) => said.push(name)
  const refused = pass({ next: false })
  hold.use('p', '', refused, isReady, () => false)
  hold.settle(next, 2, report, NO_GATE)
  // The pass stays away long enough for the hold to forget it, then comes back for the same set.
  for (let image = 3; image < 700; image++) hold.settle(old, image, undefined, NO_GATE)
  hold.use('p', '', refused, isReady, () => false)
  hold.settle(next, 700, report, NO_GATE)
  assert.deepEqual(said, ['p|'], 'said once, not again for the pass that came back')
})

// One inert gate, the ledger's: a hold not settled yet tells its passes' kernels that one, and the
// tests' gate is the same object. Before, the hold, the particles' view record and the tests each
// wrote their own.
test("a hold not settled tells its kernels the ledger's inert gate", () => {
  const hold = createMaskHold()
  const told: LandingGate[] = []
  const ready = (_kernel: unknown, gate: LandingGate) => (told.push(gate), true)
  hold.use('p', '', () => ({}), ready)
  assert.equal(told.length, 1)
  assert.equal(told[0], LEDGER_NO_GATE, 'the ledger’s gate, before any settling')
  assert.equal(NO_GATE, LEDGER_NO_GATE, 'the tests’ gate is the same object')
})
