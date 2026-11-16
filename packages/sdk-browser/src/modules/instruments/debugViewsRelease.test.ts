// The debug views' release (`releaseEach`, `./debugViewsCode.ts`) gives back every view's share as
// a session's close runs its steps: one view's disposal that throws keeps none of the others from
// running, the first error thrown once all ran, the views' answers folded into one.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { releaseEach } from './debugViewsCode.ts'

test('a disposal that throws keeps none of the others from running, its error thrown once all ran', () => {
  const rt = {} as WebgpuPagesRuntime
  const ran: string[] = []
  const releases = [
    () => {
      ran.push('first')
      throw new Error('refused')
    },
    () => {
      ran.push('second')
      return true
    },
    () => {
      ran.push('third')
      return false
    },
  ]
  assert.throws(() => releaseEach(rt, releases), /refused/)
  assert.deepEqual(ran, ['first', 'second', 'third'])
})

test("the views' answers are folded: held where any held", () => {
  const rt = {} as WebgpuPagesRuntime
  assert.equal(releaseEach(rt, [() => false, () => true, () => false]), true)
  assert.equal(releaseEach(rt, [() => false, () => false]), false)
})
