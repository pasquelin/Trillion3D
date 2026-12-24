// A session the scene seen from the camera (`createSceneVisualize`) draws over a counted pass: a composition and lights, no
// world's probes; its context tracked as the session's is (`trackSettings`), its settings read once, held until a write.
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

/** The scene view of a session of the settings `context`, over the surface atlas's parts `atlas` beside its formats, each
 *  group its draws bind told to `setBindGroup`. */
export function sceneViewSession(
  context: Record<string, unknown>,
  atlas: Record<string, unknown> = {},
  setBindGroup: (index: number, group: GPUBindGroupDescriptor) => void = () => {},
) {
  installGpuGlobals()
  const { device } = fakeDevice()
  const size = [64, 32] as const
  const fog = { heightFog: false, fogSkyDistance: 0 }
  const rt = {
    context: trackSettings(context),
    layout: { selectionRoots: [], ranksEpoch: 0 },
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
    surfaceAtlas: { atlases: { light: 'rgba16float', compressed: false }, tables: {}, ...atlas },
    views: {},
  } as unknown as WebgpuPagesRuntime
  const view = probeDebugOf(viewProbeSettingsOf(rt).values, 'scene-visualization')
  const target = device
    .createTexture({ size, format: DISPLAY_FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT })
    .createView()
  let drawn = 0
  const pass = {
    setViewport() {},
    setScissorRect() {},
    setPipeline() {},
    setBindGroup,
    draw: () => void drawn++,
    end() {},
  }
  const encoder = { beginRenderPass: () => pass } as unknown as GPUCommandEncoder
  const scene = createSceneVisualize(device)
  const encode = () => scene.encode(rt, encoder, target, size, view)
  return {
    device,
    view,
    /** One image of the view; the labels it writes. */
    encode,
    /** Images until the view draws: its kernel compiles off the frame. */
    async untilDrawn(message: string) {
      for (let turn = 0; turn < 100 && !drawn; turn++) {
        encode()
        await turns(1)
      }
      assert.ok(drawn > 0, message)
    },
    dispose: () => scene.dispose(undefined),
  }
}
