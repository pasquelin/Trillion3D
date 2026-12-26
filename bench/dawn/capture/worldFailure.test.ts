// The bench says why a world failed: the engine's code, its message and the cause under it; and that
// its physics did, which ends no play.
import test from 'node:test'
import assert from 'node:assert/strict'
import { watchPhysics, worldFailure } from './sessionFailure.ts'

test('the failure names the code, the message and the cause of the world’s error', () => {
  const cause = new Error('manifest unreadable')
  const text = worldFailure({
    error: { code: 'SESSION_OPEN_FAILED', message: 'could not open', details: { cause } },
  })
  assert.match(text, /BENCH_WORLD: SESSION_OPEN_FAILED could not open/)
  assert.match(text, /cause: .*manifest unreadable/s)
  assert.match(worldFailure({ error: null }), /reports no error/)
})

test('each failure of a physics is said by its code and message, and whether it still runs; a sound one or an engine without one says none', () => {
  const physics: { enabled: boolean; error: object | null } = { enabled: true, error: null }
  const watch = watchPhysics({ physics })
  assert.deepEqual(watch.said(), [])
  physics.error = { code: 'PHYSICS_BUDGET', message: 'a ragdoll left out' }
  watch.look()
  watch.look()
  assert.deepEqual(watch.said(), [
    'physics failed (it still runs): PHYSICS_BUDGET a ragdoll left out',
  ])
  physics.error = { code: 'PHYSICS_FAILED', message: 'Cannot find module' }
  physics.enabled = false
  assert.deepEqual(watch.said(), [
    'physics failed (it stopped): PHYSICS_BUDGET a ragdoll left out',
    'physics failed (it stopped): PHYSICS_FAILED Cannot find module',
  ])
  assert.deepEqual(watchPhysics({}).said(), [])
})
