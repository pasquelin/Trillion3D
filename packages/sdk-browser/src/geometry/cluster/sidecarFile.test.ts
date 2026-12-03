// A read its module lets go of at its stop (`forgettingRead`) makes its signals at its first call: a
// sidecar never read, forgotten at every stop of its module, makes none, where each was made at the
// reader's creation and again at every `forget`. A read made is kept until forgotten, which aborts it.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { ClusterManifest } from '../../../../sdk-core/src/contracts/geometry.ts'
import { RENAMED_SIDECARS } from '../../../../sdk-core/src/contracts/renamedNames.ts'
import { forgettingRead, sidecarAnnounced, sidecarSection } from './sidecarFile.ts'

/** Counts the abort controllers made while `run` runs. */
function controllersMade(run: () => void) {
  const Native = globalThis.AbortController
  let made = 0
  globalThis.AbortController = class extends Native {
    constructor() {
      super()
      made++
    }
  }
  try {
    run()
  } finally {
    globalThis.AbortController = Native
  }
  return made
}

test('a reader never read makes no signal, created or forgotten', () => {
  let reads = 0
  const made = controllersMade(() => {
    const reader = forgettingRead(async () => ++reads, new AbortController().signal)
    reader.forget()
    reader.forget()
  })
  assert.deepEqual([made, reads], [1, 0], 'only the test’s own outer signal')
})

test('a read is made at the first call, kept, and aborted then made again once forgotten', async () => {
  const signals: AbortSignal[] = []
  const reader = forgettingRead(async (signal) => (signals.push(signal), signals.length), undefined)
  assert.equal(await reader(), 1)
  assert.equal(await reader(), 1, 'kept')
  reader.forget()
  assert.equal(signals[0].aborted, true, 'the read let go is aborted')
  assert.equal(await reader(), 2, 'read again')
  assert.equal(signals[1].aborted, false)
})

test('a section of the earlier cache formats is found under the name it had, the new name holding', () => {
  const manifest = (sections: object) => sections as unknown as ClusterManifest
  const section = { version: 1, file: 'a.bin' }
  const newer = { version: 1, file: 'b.bin' }
  for (const [earlier, name] of Object.entries(RENAMED_SIDECARS)) {
    assert.equal(sidecarSection(manifest({ [name]: section }), name), section)
    assert.equal(sidecarSection(manifest({ [earlier]: section }), name), section)
    assert.equal(sidecarSection(manifest({ [earlier]: section, [name]: newer }), name), newer)
    assert.equal(sidecarAnnounced(manifest({ [earlier]: section }), name), true)
    assert.equal(sidecarAnnounced(manifest({}), name), false)
  }
  assert.equal(sidecarSection(manifest({}), 'distanceFields'), undefined)
})
