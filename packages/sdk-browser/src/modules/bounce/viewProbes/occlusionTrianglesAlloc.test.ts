// The near occlusion's pass through the scene's triangles, asked at each image, creates nothing
// (`occlusionTrianglesStageOf`): its reading of the settings made once, its stage and the overflow
// tiles' pass written over in records its binder keeps, the closures' binders listed once — measured
// as the optimiser compiles it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`,
// imported first).
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { VIEW_PROBE_RULES } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { resolveViewProbes } from '../../../../../sdk-core/src/bounce/viewProbeResolve.ts'
import { resolveSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { occlusionTrianglesStageOf } from './occlusionTriangles.ts'

test('an image of the occlusion through the triangles, the overflow tiles with it, creates nothing', () => {
  // The kernel hands its one pipeline, as a compiled kernel does (`startedTracedKernel`).
  const pipeline = {}
  const kernel = { ready: true, pipeline: () => pipeline, layouts: [] }
  const used = { kernel }
  const rt = {
    run: { frame: 3 },
    surfaceAtlas: {
      lighting: { rays: { frame: 3, sceneTrace: { maskHold: { use: () => used } } } },
    },
  } as unknown as WebgpuPagesRuntime
  const settings = resolveViewProbes(
    resolveSettings(VIEW_PROBE_RULES, { viewProbeNearOcclusionHardwareRayTracing: true }),
  )
  const pair = [{}, {}] as const
  const bind = (() => pair) as never
  const closures = [bind, undefined]
  const device = {} as GPUDevice
  const image = () => {
    const stage = occlusionTrianglesStageOf(rt, device, settings, bind, closures)
    if (!stage?.overflow) throw new Error('no stage')
  }
  image()
  const bytes = grown(image, [image, occlusionTrianglesStageOf]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an image`)
})
