// The scene seen from the camera (`createSceneVisualize`) is encoded at every image the view shows:
// what the image reads, the labels, the draw's rectangle and parameters are kept by the view and
// rewritten in place, the kernel found by a number, each draw's group kept while what it names
// stands — an image whose draws keep their size makes nothing, the triangle trace's door included
// (no scene trace this image: the march draws), measured as the optimiser compiles it, escape
// analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { trackSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { DISPLAY_FORMAT } from '../../../scene/targetFormats.ts'
import { createDeferredPlaceholders } from '../../deferred/setup.ts'
import { createDeferredView } from '../../deferred/view.ts'
import { createToneLut } from '../../toneLut.ts'
import { viewProbeSettingsOf } from '../../bounce/screen/settingsOf.ts'
import { probeDebugOf } from './probeTables.ts'
import { createSceneVisualize } from './sceneVisualize.ts'
import { turns } from '../../../../../../tests/kit/turns.ts'

test("the scene view's encode creates nothing at an image whose draws keep their size", async () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const fog = { heightFog: false, fogSkyDistance: 0 }
  const size = [64, 32] as const
  // A session with a composition and lights, no world's probes, no cache made: the stand-ins. Its
  // context tracked as the session's is (`trackSettings`): its settings read once, held until a write.
  const rt = {
    context: trackSettings({ visualizeHardwareRayTracing: true }),
    run: { frame: 1, diagnostic: 'scene-visualization' },
    gpu: {
      device,
      displaySize: size,
      deferred: {
        uniform: createDeferredView(device).buffer,
        toneLut: createToneLut(device),
        placeholders: createDeferredPlaceholders(device),
      },
      reflection: { settings: () => fog },
    },
    lights: {
      buffer: device.createBuffer({
        label: 'lights',
        size: 1 << 16,
        usage: GPUBufferUsage.STORAGE,
      }),
    },
    bounce: {},
    blendState: { waterItems: [] },
    surfaceAtlas: { atlases: { light: 'rgba16float', compressed: false }, tables: {} },
    views: {},
  } as unknown as WebgpuPagesRuntime
  const view = probeDebugOf(viewProbeSettingsOf(rt).values, 'scene-visualization')
  assert.ok(view.sceneVisualization && view.sceneHardware, 'asked through the triangles')
  const target = device
    .createTexture({ size, format: DISPLAY_FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT })
    .createView()
  let drawn = 0
  const pass = {
    setViewport() {},
    setScissorRect() {},
    setPipeline() {},
    setBindGroup() {},
    draw: () => void drawn++,
    end() {},
  }
  const encoder = { beginRenderPass: () => pass } as unknown as GPUCommandEncoder
  const scene = createSceneVisualize(device)
  try {
    // The view's kernel compiles off the frame: it draws once it is.
    for (let turn = 0; turn < 100 && !drawn; turn++) {
      scene.encode(rt, encoder, target, size, view)
      await turns(1)
    }
    assert.ok(drawn > 0, 'drawn by the march, no scene trace this image')
    // The tests' device keeps every write it is given: past the first images, the view's own work
    // alone is measured.
    device.queue.writeBuffer = () => {}
    let labels = 0
    const image = () => void (labels += scene.encode(rt, encoder, target, size, view).length)
    const bytes = grown(image, [image]) / SAMPLES
    assert.ok(bytes < 1, `${bytes} bytes an image`)
    assert.equal(labels, 0, 'the scene mode writes no label')
  } finally {
    scene.dispose(undefined)
  }
})
