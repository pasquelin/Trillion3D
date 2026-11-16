// A runtime the short-range occlusion alone and the irradiance field's gather of the pixels run on,
// with no session: a fake device that compiles their kernels, the frame's surfaces, depth, lighting
// and reflection as stand-ins, the sky light's stand-in (the first image shown), the temporal
// sequences frozen. For the allocation tests of those paths (`tileOcclusionAlloc.test.ts`,
// `../irradianceField/fieldPixelsAlloc.test.ts`): once their kernels landed, the device's queue
// writes nothing and an encoder records nothing, so a measure counts the engine's code alone.
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { trackSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import { noteFirstImage } from '../../../lighting/deferred/compileLedger.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'

/** One turn of the event loop, a compile's landing among what it lets run. */
export const turn = () => new Promise<void>((done) => setTimeout(done, 0))

/** An encoder whose passes record nothing. */
export function silentEncoder() {
  const pass = {
    setPipeline() {},
    setBindGroup() {},
    dispatchWorkgroups() {},
    dispatchWorkgroupsIndirect() {},
    end() {},
  }
  return { beginComputePass: () => pass } as unknown as GPUCommandEncoder
}

/** A runtime of `context` over a fake device, its frame's resources stand-ins, the view 64 × 64.
 *  As the session's: its context tracked (`trackSettings`), read once and held until a write; its
 *  depth pyramid answering the one depth it holds; its buffers both uniform and storage, as the
 *  passes bind the lights' (storage) and the tests lend them where either is read. */
export function tileRuntime(context: Record<string, unknown>) {
  const { device } = fakeDevice()
  noteFirstImage(device)
  const texture = (label: string) =>
    device
      .createTexture({
        label,
        size: [64, 64],
        format: 'rgba16float',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
      })
      .createView()
  const buffer = (label: string) =>
    device.createBuffer({
      label,
      size: 256,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.STORAGE,
    })
  const frames = [texture('base'), texture('normals'), texture('emissive'), texture('flags')]
  const identity: unknown[] = []
  const reflectionGroup = { label: 'reflection' } as unknown as GPUBindGroup
  const hizDepth = {}
  const lobes = { skylightLeakColor: [0, 0, 0], maxRoughnessEvaluateFoliage: 1, hit: {} }
  const viewProjection = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  const reflection = {
    device,
    lit: {
      image: { texture: {} },
      held: { valid: true, viewProjection, size: [64, 64] },
    },
    frame: { depthDrawn: true, viewProjection, historyCut: false },
    // The reflection group made: the same at every image.
    group: { identity: { next: identity, slot: 0, moved: () => false }, slots: [reflectionGroup] },
    settings: () => lobes,
  }
  const rt = {
    context: trackSettings({ freezeTemporalSequences: true, ...context }),
    bounce: {},
    run: {
      frame: 1,
      depthDrawn: true,
      diagnostic: 'beauty',
      gate: { resourcesChanged() {}, cam: { eye: new Float64Array(3) } },
    },
    diag: { engineDiagnostic() {}, diagnosticFailure() {} },
    gpu: {
      device,
      reflection,
      surfaces: { views: () => frames, closures: 1 },
      deferred: { uniform: buffer('lighting view'), setScreenProbes() {} },
      targetSize: [64, 64],
      allocatedSize: [64, 64],
    },
    vis: { gpuHiz: { depth: () => hizDepth } },
    lights: { buffer: buffer('lights') },
    blendState: { waterItems: [] },
    views: { active: { overrides: { lighting: true, skyLighting: true } } },
  } as unknown as WebgpuPagesRuntime
  /** The queue silenced: once the kernels landed, a measure counts no write of the fake device's. */
  const silence = () => {
    device.queue.writeBuffer = () => {}
  }
  return { rt, device, silence }
}
