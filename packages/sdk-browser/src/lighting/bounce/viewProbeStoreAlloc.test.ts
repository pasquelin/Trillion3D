// An ask of the view's view probe store that stands creates nothing (`viewProbeStoreOf`): the
// reflections' meshes and the translucency's cache ask it at every image (`viewProbeStoreHeld`) —
// measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewProbeSettingsOf } from './screen/settingsOf.ts'
import { viewProbeStoreHeld, viewProbeStoreOf } from './screen/storeOf.ts'

test('an ask of a made store, by the store or where it stands, creates nothing', () => {
  const rt = {
    bounce: {},
    context: {},
    run: { gate: { resourcesChanged: () => {} } },
    diag: { engineDiagnostic: () => {} },
  } as unknown as WebgpuPagesRuntime
  viewProbeSettingsOf(rt)
  const store = viewProbeStoreOf(rt)
  const ask = () => {
    if (viewProbeStoreOf(rt) !== store || viewProbeStoreHeld(rt) !== store) throw new Error()
  }
  const bytes = grown(ask, [ask, viewProbeStoreOf, viewProbeStoreHeld]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an ask`)
})
