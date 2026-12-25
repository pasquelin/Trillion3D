// The bench says why a world failed: the engine's code, its message and the cause under it; and that
// its physics did, which ends no play.
import test from 'node:test'
import assert from 'node:assert/strict'
import { physicsFailure, worldFailure } from './sessionFailure.ts'

test('the failure names the code, the message and the cause of the world’s error', () => {
  const cause = new Error('manifest unreadable')
  const text = worldFailure({
    error: { code: 'SESSION_OPEN_FAILED', message: 'could not open', details: { cause } },
  })
  assert.match(text, /BENCH_WORLD: SESSION_OPEN_FAILED could not open/)
  assert.match(text, /cause: .*manifest unreadable/s)
  assert.match(worldFailure({ error: null }), /reports no error/)
})

test('a failed physics is said by its code and message, a sound one or an engine without one is not', () => {
  const error = { code: 'PHYSICS_FAILED', message: 'Physics worker: Cannot find module' }
  assert.equal(
    physicsFailure({ physics: { error } }),
    'physics failed: PHYSICS_FAILED Physics worker: Cannot find module',
  )
  assert.equal(physicsFailure({ physics: { error: null } }), null)
  assert.equal(physicsFailure({}), null)
})
