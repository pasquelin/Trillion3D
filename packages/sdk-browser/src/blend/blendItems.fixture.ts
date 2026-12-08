// The blend items the pipeline tests build their programs over, as prepare leaves them, and the programs built for them.
import assert from 'node:assert/strict'
import * as G from '../scene/host/graph/graph.fixture.ts'
import { surfaceOf } from '../geometry/pages/surface.ts'
import { FULL_CONTRACT } from '../lighting/deferred/contractCuts.ts'
import { createWebgpuBlendPipelines } from './pipelines.ts'
import type { BlendGpuItem } from './state.ts'

/** A blend item as prepare leaves it: a basic surface with `fields`, transmissive where `transmissive`. */
export function blendItem(fields: object, transmissive = false) {
  const surface = G.basicSurface()
  Object.assign(surface, fields)
  return { surface: surfaceOf(surface), transmissive } as unknown as BlendGpuItem
}

/** The blend programs of `items` built on `device`, precompiled over the full contract, `options` beside the lighting's. */
export const builtBlends = (
  device: GPUDevice,
  items: readonly BlendGpuItem[],
  options: Omit<Parameters<typeof createWebgpuBlendPipelines>[6], 'lit'> = {},
) =>
  createWebgpuBlendPipelines(device, items, undefined, true, undefined, false, {
    lit: { precompile: true, key: FULL_CONTRACT, onFailure: assert.ifError },
    ...options,
  })
