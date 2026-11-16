// An ask of the view's screen probe store that stands creates nothing (`screenProbeStoreOf`): the
// reflections' meshes and the translucency's cache ask it at every image (`screenProbeStoreHeld`) —
// measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { screenProbeSettingsOf } from './screen/settingsOf.ts'
import { screenProbeStoreHeld, screenProbeStoreOf } from './screen/storeOf.ts'

test('an ask of a made store, by the store or where it stands, creates nothing', () => {
  const rt = {
    bounce: {},
    context: {},
    run: { gate: { resourcesChanged: () => {} } },
    diag: { engineDiagnostic: () => {} },
  } as unknown as WebgpuPagesRuntime
  screenProbeSettingsOf(rt)
  const store = screenProbeStoreOf(rt)
  const ask = () => {
    if (screenProbeStoreOf(rt) !== store || screenProbeStoreHeld(rt) !== store) throw new Error()
  }
  const bytes = grown(ask, [ask, screenProbeStoreOf, screenProbeStoreHeld]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an ask`)
})
