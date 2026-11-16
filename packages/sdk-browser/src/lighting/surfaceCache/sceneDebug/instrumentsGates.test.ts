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
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { eyeMarker } from './eyeMarker.ts'
import { eyeMarkAsked, sceneVisualizeTraced } from '../../../modules/instruments/engine.ts'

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

test('the surface cache draws again and keeps its atlases for its views only while the module runs', () => {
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

test("the eye's mark lets its group go once the view no longer asks it, and makes it again at the next ask", async () => {
  installGpuGlobals()
  const gpu = fakeDevice()
  const gate = createInstrumentsGate()
  const rt = runtime(gate, 'scene-visualization', { visualizeSceneTraceRadianceCache: true })
  ;(rt as { gpu: unknown }).gpu = { device: gpu.device }
  const marker = eyeMarker(rt)
  let dispatched = 0
  const pass = {
    setPipeline() {},
    setBindGroup() {},
    dispatchWorkgroups: () => void dispatched++,
  } as unknown as GPUComputePassEncoder
  const { device } = gpu
  const grid = device.createBuffer({ label: 'grid', size: 256, usage: GPUBufferUsage.UNIFORM }),
    marks = device.createBuffer({ label: 'marks', size: 256, usage: GPUBufferUsage.STORAGE })
  // The kernel compiles off the frame: the mark waits for it.
  for (let turn = 0; turn < 50 && !dispatched; turn++) {
    marker.mark(pass, grid, marks)
    await new Promise((resolve) => setImmediate(resolve))
  }
  assert.equal(dispatched, 1, 'marked once the kernel is compiled')
  const groups = () => gpu.bindGroups.length
  const made = groups()
  marker.mark(pass, grid, marks)
  assert.equal(groups(), made, 'the same buffers: the group kept')
  rt.run.diagnostic = 'beauty'
  marker.mark(pass, grid, marks)
  assert.equal(dispatched, 2, 'not asked: no mark')
  rt.run.diagnostic = 'scene-visualization'
  marker.mark(pass, grid, marks)
  assert.equal(groups(), made + 1, 'let go while not asked: made again')
})
