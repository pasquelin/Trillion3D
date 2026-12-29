// The transparents' pass on the stand-in device (`drawBlendPass`): blend items whose plan is built
// as prepare builds it, and the runtime the pass draws them on — the program's pipelines stood in
// for by cull, every group the pass binds a stand-in —, which a test sets more of where it reads it.
import { buildBlendStatics } from './statics.ts'
import { blendLightResources } from './lighting.ts'
import { refreshBlendPlan } from './plan/plan.ts'
import { cullOf } from './plan/planCull.ts'
import { orderBlendPasses } from './order/order.ts'
import { createWebgpuBlendState } from './state.ts'
import { uniformStride } from '../session/memory/pools.ts'
import { reflectionFront } from '../lighting/reflections/frontDepth.fixture.ts'
import { NO_OVERRIDES } from '../frame/backend/state/viewOverrides.ts'
import { createGraphFrame } from '../frame/render/graphFrame.ts'
import { createRootOffsets } from '../frame/render/rootOffsets.ts'
import { appendAll } from '../../../math/src/sequence/lists.ts'
import type { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import type { surfaceOf } from '../geometry/pages/surface.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'

/** The pipelines a rank's cull stands for: none culled, its front, its back. */
export const TEXTURED = 'textured' as unknown as GPURenderPipeline,
  FRONT = 'front' as unknown as GPURenderPipeline,
  BACK = 'back' as unknown as GPURenderPipeline

/** A blend item as the plan reads it: its surface and its placement. */
export type BlendItemOf = { surface: ReturnType<typeof surfaceOf>; matrix: Matrix4 }

/**
 * The blend state of `items` on `device`. Pipeline order is not decided in the encode loop: it is
 * baked in the static plan, one entry per face, built with the scene, so it is built here the way
 * prepare does; then the frame's ranking sets the frustum verdict and slices the plan into runs —
 * what decides how many draws the pass encodes —, every item at one place, source order breaking
 * them.
 */
export function plannedBlend(device: GPUDevice, items: readonly BlendItemOf[]) {
  const blendState = Object.assign(createWebgpuBlendState(), {
    argsBuffer: device.createBuffer({
      size: 4096,
      usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    }),
    itemBuffer: {} as GPUBuffer,
    viewBuffer: {} as GPUBuffer,
  })
  appendAll(blendState.blendGpu, items as unknown as (typeof blendState.blendGpu)[number][])
  buildBlendStatics(blendState, uniformStride())
  refreshBlendPlan(blendState)
  orderBlendPasses(blendState, [0, 0, 0])
  return blendState
}

/** What a test sets over the runtime's stand-ins, group by group: the programs' pipelines, the GPU
 *  group, the run, the drawn view, and the setup and capture groups whole. */
export interface BlendPassParts {
  setup?: object
  capture?: object
  pipelines?: object
  gpu?: object
  run?: object
  view?: object
}

/** The runtime the pass draws `blendState` with on `device`, `parts` over its stand-ins; the image's
 *  lighting resolved once, as `encodeBlend` does before any pass (a `lit` view with no light: the
 *  contract lights, so the pass binds its default resources). */
export function blendPassRuntime(
  device: GPUDevice,
  blendState: ReturnType<typeof plannedBlend>,
  parts: BlendPassParts = {},
) {
  const rt = {
    // The project switches the groups read (`translucentObjectShadows`): none set.
    setup: parts.setup ?? {},
    capture: parts.capture,
    vis: {
      blendPipelines: {
        // The pipeline of a rank by its cull, whatever its mode and lighting program.
        at: (rank: number) => [TEXTURED, FRONT, BACK][cullOf(rank)],
        lit() {
          return this
        },
        // A ready program serves every key: nothing swapped in.
        litSwapped: () => ({ ready: true }),
        reach: () => undefined,
        ...parts.pipelines,
      },
      blendBindGroupLayout: {},
      textures: {
        color: { views: [{}, {}, {}], pages: { buffer: {} } },
        data: { views: [{}, {}, {}], pages: { buffer: {} } },
        feedback: { buffer: {} },
      },
      mapsSampler: {},
      materialTable: { view: {}, viewFor: () => ({}) },
      graphFrame: createGraphFrame(),
      rootOffsets: createRootOffsets(),
    },
    gpu: {
      device,
      // The transparents' front layer and the proxy's store, a texel each.
      reflection: reflectionFront(),
      hdrView: {},
      colorView: {},
      depthView: {},
      responsive: { view: {} },
      targetSize: [8, 8],
      backdrop: { colorView: {}, depthView: {}, active: false },
      translucency: { colorView: {}, modulationView: {}, group: {}, active: true, phase: 'idle' },
      cache: { buffer: {} },
      zeroUv: {},
      deferred: { placeholders: { slices: {}, atlasView: {}, sampler: {}, fog: {} } },
      ...parts.gpu,
    },
    lights: {
      buffer: {},
      shadows: undefined,
      store: { count: 0, epoch: 0, unlit: false, simple: { capacity: 0 } },
    },
    bounce: { probes: undefined },
    // No selected object: none casts a body shadow (`capsuleIndirectPlanned`).
    layout: { selectionRoots: [], rootIndex: { revision: 0 } },
    views: { active: { overrides: NO_OVERRIDES, ...parts.view } },
    context: {},
    blendState,
    run: {
      gpuDrawCalls: 0,
      blendDrawCalls: 0,
      blendPagedTriangles: 0,
      blendSubmittedTriangles: 0,
      ...parts.run,
    },
  } as unknown as WebgpuPagesRuntime
  blendState.lighting = blendLightResources(rt)
  return rt
}
