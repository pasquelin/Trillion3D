// A view drawn aside that the main view composites (a mirror) breaks the main view's hold when it drew an image
// for a reason of its own (`breakMainHeld`), never when it held its image, waited for an answer, or drew again only
// because a measurement forces the session's draws: a reference's hold then waits for the mirror's own hold, not
// for the images the stand forces it to draw.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../runtime.ts'
import { breakMainHeld } from './view.ts'

/** The runtime as the main view finds it after a view aside rendered: `run`'s words that view left, and the causes
 *  the main view's hold was broken for. */
function afterAside(run: { frameHeld: boolean; heldEmpty: boolean }) {
  const broken: number[] = []
  const main = {}
  const rt = {
    run: { ...run, gate: { breakView: (cause: number) => void broken.push(cause) } },
    views: { main, active: main },
  } as unknown as Pick<WebgpuPagesRuntime, 'run' | 'views'>
  return { rt, broken }
}

test('a mirror drawn for a reason of its own breaks the main view’s hold', () => {
  const { rt, broken } = afterAside({ frameHeld: false, heldEmpty: false })
  assert.equal(breakMainHeld(rt, CAUSE.reflectionDrawn, 'screenProbes'), true)
  assert.deepEqual(broken, [CAUSE.reflectionDrawn])
})

test('a mirror drawn again only because the draws are forced leaves the main view held', () => {
  const { rt, broken } = afterAside({ frameHeld: false, heldEmpty: false })
  assert.equal(breakMainHeld(rt, CAUSE.reflectionDrawn, 'forced'), false)
  assert.deepEqual(broken, [])
})

test('a mirror that held its image, or held on an answer, leaves the main view held', () => {
  for (const run of [
    { frameHeld: true, heldEmpty: false },
    { frameHeld: false, heldEmpty: true },
  ]) {
    const { rt, broken } = afterAside(run)
    assert.equal(breakMainHeld(rt, CAUSE.reflectionDrawn, null), false)
    assert.deepEqual(broken, [])
  }
})
