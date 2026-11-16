// The view probes' settings read apart from the store of their kernels (`screen/settingsOf.ts`,
// `screen/storeOf.ts`): a read of the settings makes no store, the store reads through the view's
// one reader, and the view's release drops both.
import test from 'node:test'
import assert from 'node:assert/strict'
import { releaseViewProbes, viewProbeSettingsOf } from './screen/settingsOf.ts'
import { viewProbeStoreHeld, viewProbeStoreOf } from './screen/storeOf.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** A view with no view probes yet: what the settings, the store and its hearers read of it. */
function freshView() {
  return {
    bounce: {} as WebgpuPagesRuntime['bounce'],
    context: {},
    run: { gate: { resourcesChanged: () => {} } },
    diag: { engineDiagnostic: () => {} },
  } as unknown as WebgpuPagesRuntime
}

test('a read of the settings makes the view’s reader and no store', () => {
  const rt = freshView()
  const settings = viewProbeSettingsOf(rt)
  assert.equal(rt.bounce.screen, undefined, 'no store')
  assert.equal(typeof rt.bounce.screenSettings, 'function', 'the reader')
  assert.equal(viewProbeSettingsOf(rt), settings, 'nothing moved: the same settings')
})

test('the store reads through the view’s one reader, made before it or with it', () => {
  const read = freshView()
  const settings = viewProbeSettingsOf(read)
  const reader = read.bounce.screenSettings
  const store = viewProbeStoreOf(read)
  assert.equal(store.read, reader, 'the store took the reader the settings were read through')
  assert.equal(store.read(read.context), settings)
  const made = freshView()
  const first = viewProbeStoreOf(made)
  assert.equal(made.bounce.screenSettings, first.read, 'a store made first made the view’s reader')
  assert.equal(viewProbeSettingsOf(made), first.read(made.context))
})

test('a reader of the store where it stands makes none before the settings are read, and takes it after', () => {
  const rt = freshView()
  assert.equal(viewProbeStoreHeld(rt), undefined)
  assert.equal(rt.bounce.screen, undefined, 'nothing made by the ask')
  viewProbeSettingsOf(rt)
  const store = viewProbeStoreHeld(rt)
  assert.ok(store, 'the store stands once the settings were read')
  assert.equal(rt.bounce.screen, store)
  assert.equal(store.read, rt.bounce.screenSettings)
})

test('the view’s release disposes the store and drops it and the reader', () => {
  const rt = freshView()
  const store = viewProbeStoreOf(rt)
  const reader = rt.bounce.screenSettings
  let disposed = 0
  const dispose = store.dispose.bind(store)
  store.dispose = () => (disposed++, dispose())
  releaseViewProbes(rt.bounce)
  assert.equal(disposed, 1)
  assert.equal(rt.bounce.screen, undefined)
  assert.equal(rt.bounce.screenSettings, undefined)
  viewProbeSettingsOf(rt)
  assert.notEqual(rt.bounce.screenSettings, reader, 'a read after the release makes a new reader')
  assert.equal(rt.bounce.screen, undefined, 'and no store')
})
