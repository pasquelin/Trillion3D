// The read sides that work for the debug views alone follow the instruments module's word: the
// surface cache's redraw and keep for its tables and boxes (`surfaceCacheBusy`), the eye's mark
// (`eyeMarkAsked`) and the scene view's keep of the scene trace (`sceneVisualizeTraced`) — each on
// while the module runs and the view is asked, off while it is off whatever the mode and the
// settings say.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { createInstrumentsGate } from '../../../modules/instruments/world/engine.ts'
import { surfaceCacheBusy } from '../frame.ts'
import { eyeMarkAsked } from './eyeMarker.ts'
import { sceneVisualizeTraced } from './hardware/wants.ts'

/** A runtime of the main view under the mode `diagnostic`, its world's gate `gate`, its screen
 *  probes' options `values` (in its context, which the view's settings reader reads,
 *  `screenProbeSettingsOf`), its surface cache's settings `cache`. */
function runtime(
  gate: ReturnType<typeof createInstrumentsGate>,
  diagnostic: string,
  values: Record<string, unknown> = {},
  cache: Record<string, unknown> = {},
) {
  const view = {}
  return {
    context: { instrumentsGate: gate, ...values },
    run: { diagnostic },
    views: { active: view, main: view },
    bounce: {},
    surfaceCache: { busy: false, settings: cache },
  } as unknown as WebgpuPagesRuntime
}

test("the surface cache draws again and keeps its atlases for its views only while the module runs", () => {
  const gate = createInstrumentsGate()
  const rt = runtime(gate, 'beauty', {}, { surfaceCacheViewCards: true })
  assert.equal(surfaceCacheBusy(rt), true, 'its cards view asked')
  gate.drawn = false
  assert.equal(surfaceCacheBusy(rt), false, 'off: no view, no redraw')
})

test("the eye's mark is asked for the scene view only while the module runs", () => {
  const gate = createInstrumentsGate()
  const rt = runtime(gate, 'scene-visualization', { visualizeSceneTraceRadianceCache: true })
  assert.equal(eyeMarkAsked(rt), true)
  gate.drawn = false
  assert.equal(eyeMarkAsked(rt), false)
})

test('the scene trace is kept for the scene view only while the module runs', () => {
  const gate = createInstrumentsGate()
  const rt = runtime(gate, 'scene-visualization', { visualizeHardwareRayTracing: true })
  assert.equal(sceneVisualizeTraced(rt), true)
  gate.drawn = false
  assert.equal(sceneVisualizeTraced(rt), false)
})
