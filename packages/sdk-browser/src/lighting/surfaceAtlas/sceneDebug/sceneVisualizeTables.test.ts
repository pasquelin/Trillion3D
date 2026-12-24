// The scene view's draw names the cache's resources one by one (#1342): the record a hit's resources come in is written in place each image
// (`hitImprints.ts`), so a group held for the record alone went on binding the tables the cache made again — destroyed once the image that
// replaced them was submitted — and the next submit lost the device ("Buffer 'Trillion3D surface atlas tables' used in submit while destroyed",
// switching from `surface-atlas-imprints` to `scene-visualization`).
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

// Mutant: the draw's identity names the hit's record (`reads.hit`) in place of its resources.
test('the scene view’s draw is bound again over the cache’s tables once the cache made them again', async () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const size = [64, 32] as const
  const buffer = (label: string) =>
    device.createBuffer({ label, size: 256, usage: GPUBufferUsage.STORAGE })
  const view = (label: string) =>
    device.createTexture({ label, size: [4, 4], format: 'rgba16float', usage: 4 }).createView()
  // The cache's resources as `hitImprints.ts` hands them: one record, written in place each image.
  const hit = {
    tables: buffer('Trillion3D surface atlas tables'),
    depth: view('depth'),
    final: view('final'),
    direct: view('direct'),
    indirect: view('indirect'),
    frames: view('frames'),
    factors: buffer('factors'),
    feedback: buffer('feedback'),
    grid: buffer('grid'),
    instances: buffer('instances'),
  }
  const rt = {
    context: trackSettings({}),
    run: { frame: 1, diagnostic: 'scene-visualization' },
    gpu: {
      device,
      displaySize: size,
      deferred: {
        uniform: createDeferredView(device).buffer,
        toneLut: createToneLut(device),
        placeholders: createDeferredPlaceholders(device),
      },
      reflection: { settings: () => ({ heightFog: false, fogSkyDistance: 0 }) },
    },
    lights: { buffer: buffer('lights') },
    bounce: {},
    blendState: { waterItems: [] },
    surfaceAtlas: {
      atlases: { light: 'rgba16float', compressed: false },
      tables: {},
      hit: { resources: () => hit },
    },
    views: {},
  } as unknown as WebgpuPagesRuntime
  const shown = probeDebugOf(viewProbeSettingsOf(rt).values, 'scene-visualization')
  const target = device
    .createTexture({ size, format: DISPLAY_FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT })
    .createView()
  const bound: GPUBindGroupDescriptor[] = []
  let drawn = 0
  const pass = {
    setViewport() {},
    setScissorRect() {},
    setPipeline() {},
    setBindGroup: (_: number, group: GPUBindGroupDescriptor) => void bound.push(group),
    draw: () => void drawn++,
    end() {},
  }
  const encoder = { beginRenderPass: () => pass } as unknown as GPUCommandEncoder
  const scene = createSceneVisualize(device)
  /** The buffers the last draw's groups bind. */
  const buffersBound = () =>
    bound.flatMap(({ entries }) =>
      [...entries].map(({ resource }) => (resource as { buffer?: GPUBuffer }).buffer),
    )
  try {
    for (let turn = 0; turn < 100 && !drawn; turn++) {
      scene.encode(rt, encoder, target, size, shown)
      await turns(1)
    }
    assert.ok(drawn > 0, 'drawn')
    assert.ok(buffersBound().includes(hit.tables), 'the tables bound')
    // The cache grows its tables: the old ones retired, destroyed once this image is submitted.
    const old = hit.tables
    hit.tables = buffer('Trillion3D surface atlas tables')
    bound.length = 0
    scene.encode(rt, encoder, target, size, shown)
    assert.ok(buffersBound().includes(hit.tables), 'the new tables bound')
    assert.ok(!buffersBound().includes(old), 'the old ones no more')
  } finally {
    scene.dispose(undefined)
  }
})
