// What every opening loads whatever the scene — the session's code, the renderer's, the SDK
// module — is asked as the world asks to open, beside its scene's resolve (`runtimeParts.ts`,
// `worldOpening`): asked after it, a clockwork's code was read and parsed only once its gears
// were cut, its first image 0.7 s later.
// Mutant: `warmOpening()` dropped from `worldOpening`, red: neither family asked.
import test from 'node:test'
import assert from 'node:assert/strict'
import { families } from '../host/families.ts'
import { heldOpening, turns } from './worldOpening.fixture.ts'

test('a world asking to open asks the code every opening needs at once, beside its scene’s resolve', async (t) => {
  const asked: string[] = []
  t.mock.method(families.session, 'get', () => void asked.push('session'))
  t.mock.method(families.webgpu, 'get', () => void asked.push('webgpu'))
  const world = heldOpening(t, {} as never, () => {})
  world.runtime.ask()
  await turns()
  assert.deepEqual(asked, ['session', 'webgpu'])
})
