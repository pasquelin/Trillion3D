import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createShapeMemo } from '../../post/taa/historyShape.ts'
import { createFrameRing } from '../../post/taa/historyFrames.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { makeTargets } from './targets.ts'
import { frameTargetAllocation } from './targetAllocation.ts'
import { createResidentSurfaces } from '../../geometry/cluster/surfaces.ts'
import { surfaceOf } from '../../geometry/pages/surface.ts'
import { standardSurface } from '../../scene/host/graph/graph.fixture.ts'

/** An engine reduced to its targets, with a dummy temporal pass that notes its resizes. */
export function runtime() {
  const resized: number[][] = [],
    failures: string[] = []
  const device = fakeDevice({ limits: { maxTextureDimension2D: 8192 } }).device
  const temporal = {
    frame: { hasHistory: true, ring: createFrameRing() },
    packed: true,
    wanted: createShapeMemo(device),
    shading: { grid: [0, 0], step: 2 as const },
    /** Notes the render size the targets are made at. */
    resize(_shape: unknown, w: number, h: number) {
      resized.push([w, h])
      return true
    },
    release() {},
    dispose() {},
  }
  const rt = {
    // A display of one render pixel per CSS pixel (`renderPixelRatio`).
    setup: { pixelRatio: () => 1 },
    // A textured scene's: its pipelines write the feedback (`feedbackVariant.ts`).
    vis: { gpuHiz: {}, writesFeedback: true, writesEmissiveAo: true },
    run: { diagnostic: 'beauty' },
    layout: { clusters: { surfaces: createResidentSurfaces() } },
    blendState: { blendGpu: [], refracts: false, refractGranted: false },
    context: {},
    // The pass's level, as the engine's state holds it from its creation (`createWebgpuGpuState`):
    // the level's knobs shape the history `wanted` returns.
    gpu: { device, temporal, temporalLevel: 'max' },
    capture: { capturing: false },
    capabilities: { unsupported: [] as string[] },
    diag: { diagnosticFailure: (phase: string) => failures.push(phase) },
  } as unknown as WebgpuPagesRuntime
  return { rt, temporal, resized, failures }
}

/** Both sizes of a frame drawn at the display's. */
export const native = (width: number, height: number) => ({
  width,
  height,
  renderWidth: width,
  renderHeight: height,
  scale: 1,
  apart: false,
})

/** Both sizes of a frame drawn at `renderWidth` × 16 on a display `width` × 32, apart from it. */
export const scaledAt = (renderWidth: number, width = 64) => ({
  width,
  height: 32,
  renderWidth,
  renderHeight: 16,
  scale: renderWidth / width,
  apart: true,
})

/** `rt`'s targets made at `at`, of the bytes it asks (`frameTargetAllocation`). */
export function madeAt(rt: WebgpuPagesRuntime, at: ReturnType<typeof scaledAt>) {
  makeTargets(rt, rt.gpu.device!, at, frameTargetAllocation(rt, at))
}

/** `rt`'s scene as one blended glass of `roughness` and no debug view shown. */
export function glassScene(rt: WebgpuPagesRuntime, roughness: number) {
  const glass = { surface: surfaceOf(standardSurface({ roughness })) }
  Object.assign(rt, {
    blendState: { blendGpu: [glass], retiredItems: 0 },
    vis: { ...rt.vis, asIsShown: false },
  })
}

/** `rt`'s scene as one blended glass of roughness 1 carrying no responsiveness, no debug view shown, no capture,
 *  the temporal pass at its `max` level: the scene whose frame targets the tests count. */
export function glassTargetsScene(rt: WebgpuPagesRuntime) {
  const glass = { surface: surfaceOf(standardSurface({ roughness: 1 })) }
  Object.assign(rt, {
    blendState: { blendGpu: [glass], retiredItems: 0, responsive: false },
    vis: { asIsShown: false },
    capture: { capturing: false },
  })
  rt.gpu.temporalLevel = 'max'
}
