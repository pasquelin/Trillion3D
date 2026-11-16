// Whether the scene view keeps the scene trace for the image (`sceneVisualizeTraced`) is asked at
// every lit image (`lighting/surfaceCache/lighting/frame.ts`, `tracesTriangles`), in a world that
// asks no view as in one that shows it: read through the probes' views without a record
// (`probeSceneTraced`), it creates nothing — measured as the optimiser compiles it, escape analysis
// off, on a process of its own (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createInstrumentsGate } from './world/engine.ts'
import { sceneVisualizeTraced } from './wanted.ts'

/** The main view of a session under the mode `diagnostic`, its screen probes' options `values` in
 *  its context, its instruments running. */
function runtime(diagnostic: string, values: Record<string, unknown> = {}) {
  const view = {}
  return {
    context: { instrumentsGate: createInstrumentsGate(), ...values },
    run: { diagnostic },
    views: { active: view, main: view },
    bounce: {},
  } as unknown as WebgpuPagesRuntime
}

test('the scene trace is weighed at every lit image without creating anything, asked or not', () => {
  const idle = runtime('beauty')
  const shown = runtime('scene-visualization', { visualizeHardwareRayTracing: true })
  assert.equal(sceneVisualizeTraced(idle), false)
  assert.equal(sceneVisualizeTraced(shown), true)
  let traced = 0
  const image = () => {
    if (sceneVisualizeTraced(idle)) traced++
    if (sceneVisualizeTraced(shown)) traced++
  }
  const bytes = grown(image, [image, sceneVisualizeTraced]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an image`)
  assert.ok(traced > 0)
})
