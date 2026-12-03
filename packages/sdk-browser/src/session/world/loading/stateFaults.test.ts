// A world's loading (`state.ts`) when its opening fails: the fault said by its code and words, taken
// away by a new opening or a frame drawn — before the first image or after it, a session opening
// again then a wait of its own —, and a device refused said until it is granted. Each test names the
// mutant that turns it red.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawing } from './state.fixture.ts'

test('a fault that stops the opening is said by its code and words, and a new opening takes it away', () => {
  // Mutant: `failed` keeps nothing — the fault never reaches `world.loading`.
  const { loading } = drawing()
  loading.granted()
  loading.failed({ code: 'WEBGPU_LOST', message: 'The device was lost' })
  assert.deepEqual(loading.read().fault, { code: 'WEBGPU_LOST', message: 'The device was lost' })
  assert.equal(loading.read().waiting, false)
  loading.noted('preparation', 'Reading the cache', { phase: 'manifest' })
  assert.deepEqual([loading.read().fault, loading.read().step], [null, 'cache'])
})

test('a fault after the first image goes once a session opens again, its reopening a wait said with its steps; a frame drawn takes a later fault away; frames heard only meanwhile', () => {
  // Mutants: `noted` past the first image returns early (the fault stays over a working image, the
  // reopening silent); `failed` hears no frame (a fault while the session draws stays for good).
  const { loading, frame, hooks } = drawing()
  loading.granted()
  frame('drawn')
  assert.equal(hooks.size, 0)
  // A device lost, its session's reopening failed.
  loading.failed({ code: 'WEBGPU_LOST', message: 'The device was lost' })
  assert.equal(loading.read().fault?.code, 'WEBGPU_LOST')
  // The next reopening, in progress: a wait said with its step, the image left (no veil).
  loading.noted('opening', 'Opening the view')
  const reopening = loading.read()
  assert.deepEqual(
    [reopening.fault, reopening.step, reopening.waiting, reopening.opening],
    [null, 'opening', true, false],
  )
  loading.noted('engine-preparation-step', 'shadow pipelines')
  assert.equal(loading.read().step, 'shadowPipelines')
  assert.equal(hooks.size, 1, 'its frames heard while its image is awaited')
  frame('withheld', 2)
  assert.deepEqual([loading.read().step, loading.read().waiting], ['pages', true])
  frame('drawn')
  assert.deepEqual([loading.read().waiting, loading.read().fault, hooks.size], [false, null, 0])
  // A fault while a session draws (a resolution that threw): the next frame drawn takes it away.
  loading.failed({ code: 'SESSION_OPEN_FAILED', message: 'World scene resolution failed' })
  assert.equal(loading.read().fault?.code, 'SESSION_OPEN_FAILED')
  frame('drawn')
  assert.deepEqual([loading.read().fault, loading.read().waiting, hooks.size], [null, false, 0])
  // Notes of no new opening after the image move nothing.
  loading.noted('contents', 'Preparing the meshes', { completed: 1, total: 2 })
  assert.equal(loading.read().waiting, false)
})

test('a device fault stands until the device is granted: a note of the meshes takes it not away', () => {
  // Mutant: `noted` takes any fault away — "No graphics device was granted" goes back to asking.
  const { loading } = drawing()
  loading.failed({ code: 'SESSION_OPEN_FAILED', message: 'No graphics device was granted' })
  loading.noted('contents', 'Preparing the meshes', { completed: 0, total: 3 })
  assert.equal(loading.read().fault?.message, 'No graphics device was granted')
})
