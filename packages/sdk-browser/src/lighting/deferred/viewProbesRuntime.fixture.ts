// A runtime reduced to what the view probes read of a frame, over the kit's device: the view probes' tests and the occlusion's drive it.

import { FRAMES_NOT_DRAWN } from '../../frame/loop/imageCount.fixture.ts'
import { VIEW_LAYOUT } from './worldAtWgsl.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createWebgpuViews } from '../../frame/backend/state/view.ts'
import { createWebgpuTimingState } from '../../frame/backend/state/timing.ts'
import { createWebgpuBounceState } from '../../frame/backend/state/bounce.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { createWebgpuBlendState } from '../../blend/state.ts'
import { createWebgpuDiagnostics } from '../../diagnostic/events/frameEvents.ts'
import { createScaleControl } from '../../frame/scale/scaleControl.ts'
import { createGpuHiz } from '../../visibility/hiz/gpu/factory.ts'
import { createScreenReflection } from '../reflections/gpu.ts'
import { placeViewProbes, traceViewProbes } from '../../modules/bounce/kit.fixture.ts'
import { createDeferredLighting } from './deferred.ts'
import { gpuHarness } from './contractLighting.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** A whole image of the view probes, the pool's pass between the placement and the trace left out: placed, then traced. */
export function encodeProbeImage(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder) {
  traceViewProbes(rt, encoder, placeViewProbes(rt, encoder))
}

/** A runtime reduced to what the view probes read of a frame, over the kit's device: real lighting, depth
 *  pyramid and reflection, a G-buffer of stand-in views. */
export async function probesRuntime(options: Record<string, unknown> = {}) {
  const h = gpuHarness()
  const reflection = createScreenReflection(h.device, 64, 64, false)
  reflection.frame.depthDrawn = true
  const views = [h.view(), h.view(), h.view(), h.view()]
  const rt = {
    gpu: {
      device: h.device,
      reflection,
      deferred: await createDeferredLighting(h.device),
      surfaces: { views: () => views, closures: 1, closureNormals: [] },
      targetSize: [64, 64],
      allocatedSize: [64, 64],
      viewProbes: undefined,
    },
    vis: { gpuHiz: await createGpuHiz(h.device, 64, 64) },
    lights: { buffer: {} as GPUBuffer, store: { unlit: false, count: 1, simple: { count: 0 } } },
    blendState: createWebgpuBlendState(),
    run: {
      depthDrawn: true,
      diagnostic: 'beauty',
      // A loading's frames not drawn before the first image: the frame ahead of the images.
      ...{ frame: FRAMES_NOT_DRAWN, images: 0 },
      gate: { temporalRevision: 0, cam: { eye: [0, 0, 0], viewProjection: new Float64Array(16) } },
    },
    // The session's own bounce state: the host's word (`asked`) a test writes is read through the image's (`wanted`).
    bounce: createWebgpuBounceState(true, options as Pick<EngineContext, 'bounceGate'>),
    setup: { viewport: [64, 64] },
    // A cut with no root: the surface atlas finds neither compiled nor run-time imprints.
    layout: { selectionRoots: [] },
    timing: createWebgpuTimingState(),
    context: options,
    // The backend's channel, heard by no one: what the probes say (a young history refused) is said nowhere.
    diag: createWebgpuDiagnostics(undefined, false),
  } as unknown as WebgpuPagesRuntime
  // The views the cameras of the images before are kept by.
  rt.views = createWebgpuViews(rt, createScaleControl(1))
  // The kernels compile off the frame: the first image casts none, a later one does.
  const encode = async () => {
    for (let waited = 0; waited < 100; waited++) {
      const before = h.dispatches.length
      encodeProbeImage(rt, h.encoder)
      if (h.dispatches.length > before) return h
      await turns(1)
    }
    throw new Error(rt.bounce.screen?.reason ?? 'the view probes never cast')
  }
  return { h, rt, encode }
}

/** The words the lighting was last told of how to read the view probes (`writeViewProbes`). */
export const viewProbeWords = (h: Written) => lastWordsAt(h, VIEW_LAYOUT.at.viewProbes)

type Written = { writes: { offset: number; data: unknown }[] }

/** The floats last written from word `word` of a buffer among `h`'s writes, none if none was. */
export const lastWordsAt = (h: Written, word: number) => {
  const last = h.writes.filter((w) => w.offset === word * 4).at(-1)
  return last ? [...new Float32Array(last.data as ArrayLike<number>)] : []
}
