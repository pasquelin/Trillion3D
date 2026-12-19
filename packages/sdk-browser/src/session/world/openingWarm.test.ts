// What every opening loads whatever the scene — the session's code, the renderer's and its page
// install passes, the SDK module — is asked as the world asks to open, beside its scene's resolve
// (`runtimeParts.ts`, `worldOpening`): asked after it, a clockwork's code was read and parsed only
// once its gears were cut, its first image 0.7 s later; the install passes were asked only as the
// renderer's page cache was made, a round trip after the renderer's code (#1677).
// Mutant: `warmOpening()` dropped from `worldOpening`, red: no family asked.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { families } from '../host/families.ts'
import { heldOpening, regrantedDevice, turns, worldOn } from './worldOpening.fixture.ts'

/** The families a world's opening asks, in the order asked: every one it may ask heard, none
 *  fetched. */
function heardAsks(t: TestContext) {
  const asked: string[] = []
  for (const name of ['session', 'webgpu', 'pageInstall'] as const)
    t.mock.method(families[name], 'get', () => void asked.push(name))
  return asked
}

test('a world asking to open asks the code every opening needs at once, beside its scene’s resolve', async (t) => {
  const asked = heardAsks(t)
  const world = heldOpening(t, {} as never, () => {})
  world.runtime.ask()
  assert.deepEqual(asked, ['session', 'webgpu', 'pageInstall'], 'asked in the ask itself')
  await turns()
  assert.deepEqual(asked, ['session', 'webgpu', 'pageInstall'], 'each once')
})

test('a world whose sessions are handed their engine asks no renderer family as it asks to open', async (t) => {
  const asked = heardAsks(t)
  // The session's code held: the opening goes no further than its ask.
  t.mock.method(families.session, 'load', () => new Promise(() => {}))
  const options = { engine: () => assert.fail('no session opens here') }
  const world = worldOn(regrantedDevice().device, () => undefined, { options })
  t.after(() => world.runtime.dispose())
  world.runtime.ask()
  await turns()
  assert.deepEqual(asked, ['session'])
})
