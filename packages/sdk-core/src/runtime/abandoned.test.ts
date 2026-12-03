// A signal aborted when its owner lets it go, and kept by anything, holds nothing of the call that let
// it go: its reason was made as its module loaded (`abandoned.ts`), where an `abort()` given none
// makes an error that holds the frames it was made on — a world's dispose, and what it closed over.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ABANDONED, SESSION_CLOSED_REASON } from './abandoned.ts'
import { collectUntil } from './collect.fixture.ts'

/** A signal aborted by a closing call over `world`, kept; and `world`, held weakly. */
function closedOver(abort: (controller: AbortController) => void) {
  const world = { name: 'a disposed world' }
  const controller = new AbortController()
  const dispose = function (this: typeof world) {
    abort(controller)
  }
  dispose.call(world)
  return { kept: controller.signal, world: new WeakRef(world) }
}

test('a signal its owner let go, kept, holds nothing of the call that let it go', async () => {
  const { kept, world } = closedOver((controller) => controller.abort(ABANDONED))
  assert.equal(kept.reason, ABANDONED)
  assert.ok(await collectUntil(() => !world.deref()), 'the disposed world is let go')
  assert.ok(kept.aborted)
})

test('the reasons are one each, an AbortError the callers read as an abort', () => {
  for (const reason of [ABANDONED, SESSION_CLOSED_REASON]) assert.equal(reason.name, 'AbortError')
  assert.equal(SESSION_CLOSED_REASON.message, 'The session closed')
})
