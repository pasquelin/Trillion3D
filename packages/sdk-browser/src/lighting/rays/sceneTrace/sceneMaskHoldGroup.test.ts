// The graph programs held by the any-hit test: the passes of one group swap together, and a refusal over a set is said once.

import test from 'node:test'
import assert from 'node:assert/strict'
import { createMaskHold } from './sceneMaskHold.ts'
import type { SceneMaskPrograms } from './sceneMaskPrograms.ts'
import { isReady, next, old, pass } from './sceneMaskHold.fixture.ts'
import { NO_GATE } from '../../deferred/gatedDevice.fixture.ts'

test('a refused pass whose kernels get ready later is swapped to as any other', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const done = { next: false }
  hold.use('p', '', pass(done), isReady, () => false)
  assert.equal(hold.settle(next, 2, undefined, NO_GATE), next, 'refused: not held back')
  assert.equal(hold.use('p', '', pass(done), isReady, () => false)?.programs, old)
  done.next = true
  assert.equal(
    hold.use('p', '', pass(done), isReady, () => false)?.programs,
    next,
    'its retry landed',
  )
})

test('the passes of one group stay on the kernels they last had ready until every one is ready for the held set', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const a = { next: true },
    b = { next: false }
  const use = (name: string, done: { next: boolean }) =>
    hold.use(name, '', pass(done), isReady, undefined, 'together')
  use('a', a)
  use('b', b)
  assert.equal(hold.settle(next, 2, undefined, NO_GATE), old, 'b is not ready: the swap waits')
  // b refuses (its compile is over) while a is ready: the swap is made, and the group does not split.
  hold.use('a', '', pass(a), isReady, undefined, 'together')
  hold.use('b', '', pass(b), isReady, () => false, 'together')
  assert.equal(
    hold.settle(next, 3, undefined, NO_GATE),
    next,
    'a refused pass does not hold the swap back',
  )
  assert.equal(
    hold.use('a', '', pass(a), isReady, undefined, 'together')?.programs,
    old,
    'a peer refused for the held set keeps the whole group on the set every member had ready',
  )
  assert.equal(
    hold.use('b', '', pass(b), isReady, () => false, 'together')?.programs,
    old,
    'the refused pass stays on its last set',
  )
  b.next = true
  use('a', a)
  use('b', b)
  hold.settle(next, 4, undefined, NO_GATE)
  assert.equal(
    use('b', b)?.programs,
    next,
    'its retry landed: the group is decided again at the next image',
  )
  assert.equal(use('a', a)?.programs, next)
  assert.equal(
    hold.use('alone', '', pass({ next: true }), isReady)?.programs,
    next,
    'a pass of no group is not held by it',
  )
})

test('a refusal over the new set is said only where the pass had its kernels ready over the set held', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const said: string[] = []
  const report = (name: string) => said.push(name)
  const never = () => ({ ready: false })
  hold.use('shared', '', never, isReady, () => false)
  hold.use('masked', '', pass({ next: false }), isReady, () => false)
  hold.settle(next, 2, report, NO_GATE)
  assert.deepEqual(said, ['masked|'], 'a refusal over the set held as well is not the mask')
})

test('a group peer refused for the held set keeps the whole group on its common set, never two sets', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const a = { next: true },
    b = { next: false }
  const use = (name: string, done: { next: boolean }, pending: boolean) =>
    hold.use(name, '', pass(done), isReady, () => pending, 'together')
  use('a', a, false)
  use('b', b, true)
  assert.equal(hold.settle(next, 2, undefined, NO_GATE), old, 'b compiles: waited for')
  use('a', a, false)
  use('b', b, false)
  assert.equal(hold.settle(next, 3, undefined, NO_GATE), next, 'b is refused: not held back')
  assert.equal(use('a', a, false)?.programs, old, 'a stays with the refused b on the common set')
  assert.equal(use('b', b, false)?.programs, old)
})

test('a pass of a group with no kernels ready yet gets none while a peer runs an older set', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const a = { next: true }
  const use = (name: string, done: { next: boolean }) =>
    hold.use(name, '', pass(done), isReady, undefined, 'together')
  use('a', a)
  assert.equal(hold.settle(next, 2, undefined, NO_GATE), next)
  a.next = false
  hold.settle(next, 3, undefined, NO_GATE)
  // a had its kernels ready over the old set only; next, held now, is not ready for it (it was made after the swap).
  const late = (programs: SceneMaskPrograms) => ({ ready: true, programs })
  assert.equal(use('a', a)?.programs, old, 'a stays on its last ready set')
  assert.equal(
    hold.use('b', '', late, isReady, undefined, 'together'),
    undefined,
    'b has no kernels it can run on without splitting the group',
  )
  a.next = true
  hold.settle(next, 4, undefined, NO_GATE)
  assert.equal(use('a', a)?.programs, next)
  assert.equal(hold.use('b', '', late, isReady, undefined, 'together')?.programs, next)
})

test('a refusal not said because the set before was not ready is said once that set is, if the refused one still is not', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const said: string[] = []
  const report = (name: string) => said.push(name)
  const ready = { old: false }
  const make = (programs: SceneMaskPrograms) => ({
    get ready() {
      return programs === old && ready.old
    },
    programs,
  })
  hold.use('p', '', make, isReady, () => false)
  hold.settle(next, 2, report, NO_GATE)
  assert.deepEqual(said, [], 'the set before was not ready either')
  ready.old = true
  hold.use('p', '', make, isReady, () => false)
  hold.settle(next, 3, report, NO_GATE)
  assert.deepEqual(said, ['p|'], 'said now')
  hold.settle(next, 4, report, NO_GATE)
  assert.deepEqual(said, ['p|'], 'once')
})

test('a pass new to a group with nothing ready never vetoes the others: it does not run, they keep their set', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const a = { next: false }
  const use = (name: string) => hold.use(name, '', pass(a), isReady, undefined, 'together')
  assert.equal(use('a')?.programs, old)
  hold.settle(next, 2, undefined, NO_GATE)
  const never = () => ({ ready: false })
  assert.equal(
    hold.use('b', '', never, isReady, undefined, 'together'),
    undefined,
    'b never had a set ready',
  )
  assert.equal(use('a')?.programs, old, 'a does not wait for b')
  hold.settle(next, 3, undefined, NO_GATE)
  assert.equal(use('a')?.programs, old, 'b used: still no veto')
})

test('a group answers the whole image from the decision of its settling, whatever the order of its passes', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const a = { next: true },
    b = { next: true }
  const use = (name: string, done: { next: boolean }) =>
    hold.use(name, '', pass(done), isReady, undefined, 'together')
  use('a', a)
  use('b', b)
  assert.equal(hold.settle(next, 2, undefined, NO_GATE), next)
  use('a', a)
  use('b', b)
  // b loses its kernels mid-image: the group was decided at the settling, and a is not told another set by the order of the calls.
  b.next = false
  assert.equal(use('a', a)?.programs, next)
  assert.equal(
    use('b', b),
    undefined,
    'b answers from the same decision: not ready on it, it does not run',
  )
  assert.equal(use('a', a)?.programs, next, 'the order of the calls changes nothing')
})

test('a refusal owed is said only when the refused kernels are not compiling, and not for a set no longer wanted', () => {
  const hold = createMaskHold()
  const third = [{ key: 'third' }] as unknown as SceneMaskPrograms
  hold.settle(old, 1, undefined, NO_GATE)
  const said: string[] = []
  const report = (name: string) => said.push(name)
  const state = { old: false, pending: true }
  const make = (programs: SceneMaskPrograms) => ({
    get ready() {
      return programs === old && state.old
    },
    get pending() {
      return programs === next && state.pending
    },
  })
  const use = () => hold.use('p', '', make, isReady, (kernel) => kernel.pending)
  use()
  hold.settle(next, 2, report, NO_GATE)
  state.old = true
  use()
  hold.settle(next, 3, report, NO_GATE)
  assert.deepEqual(
    said,
    [],
    'the first set held before is ready, but the refused kernels still compile',
  )
  state.pending = false
  use()
  hold.settle(next, 4, report, NO_GATE)
  assert.deepEqual(said, ['p|'], 'compile over, refused: said')
  // A refusal over a set that is dropped before the earlier kernels are ready is never said.
  const lost = createMaskHold()
  const closed: string[] = []
  lost.settle(old, 1, undefined, NO_GATE)
  state.old = false
  const useLost = () => lost.use('q', '', make, isReady, () => false)
  useLost()
  lost.settle(next, 2, (name) => closed.push(name), NO_GATE)
  useLost()
  lost.settle(third, 3, (name) => closed.push(name), NO_GATE)
  state.old = true
  useLost()
  lost.settle(third, 4, (name) => closed.push(name), NO_GATE)
  assert.deepEqual(
    closed,
    [],
    'the set dropped is not said, the held one waits for the kernels before it',
  )
})
