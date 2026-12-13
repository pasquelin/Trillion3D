// The blend items the pipeline tests build their programs over, as prepare leaves them, and the programs built for them.
import assert from 'node:assert/strict'
import * as G from '../scene/host/graph/graph.fixture.ts'
import { surfaceOf } from '../geometry/pages/surface.ts'
import { FULL_CONTRACT } from '../lighting/deferred/contractCuts.ts'
import { createWebgpuBlendPipelines } from './pipelines.ts'
import type { BlendGpuItem } from './state.ts'
import { BLEND_MODES } from '../materials/surface/materialBlending.ts'
import { quadScene } from '../frame/backend/testScenes.fixture.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { limitOf, stageBindingCounts } from '../../../../tests/kit/fakeDevice/limitRules.ts'

/** A blend item as prepare leaves it: a basic surface with `fields`, transmissive where `transmissive`. */
export function blendItem(fields: object, transmissive = false) {
  const surface = G.basicSurface()
  Object.assign(surface, fields)
  return { surface: surfaceOf(surface), transmissive } as unknown as BlendGpuItem
}

/** Stages that note in `started`, in order, their name when started and `<name> asked` when asked. */
export const loggedStages = (started: string[]) => (name: string) => ({
  start: () => void started.push(name),
  ask: () => void started.push(`${name} asked`),
})

/** An encoder no call may touch: any of its members throws. */
export const unusedEncoder = () =>
  new Proxy(
    {},
    {
      get: () => {
        throw new Error('the encoder is used')
      },
    },
  ) as GPUCommandEncoder

/** The blend-only quad: one translucent layer, which the sorting collects. */
export function paneScene() {
  const scene = quadScene()
  scene.metadata.primitives[0].pass = 'clustered-blend'
  scene.material.transparent = true
  scene.material.opacity = 0.5
  return scene
}

/** One item per blending mode and one that transmits, last, each surface with `fields` besides:
 *  every blend set, the routed ones and the transmissive stages. */
export const everyBlending = (fields: object = {}) =>
  [...BLEND_MODES, 'normal' as const].map((blending, index, all) =>
    blendItem({ blending, ...fields }, index === all.length - 1),
  )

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

/** The blends of every mode with contact shadows, each surface with `fields` besides, built on a
 *  fake device of `limits` with `options`: every stage of every pipeline layout within the device's
 *  limits, and each fragment stage's count handed to `fragment` with its limit and its layout's
 *  count of groups. What was built. */
export async function blendsWithin(
  limits: Record<string, number>,
  fields: object,
  options: Parameters<typeof builtBlends>[2],
  fragment: (limit: string, count: number, groups: number) => void,
) {
  const { device, pipelineLayouts: layouts } = fakeDevice({ limits })
  const items = [...BLEND_MODES, 'normal' as const].map((blending) =>
    blendItem({ blending, contactShadows: true, ...fields }),
  )
  const built = await builtBlends(device, items, options)
  for (const layout of layouts) {
    const groups = (layout as unknown as { bindGroupLayouts: unknown[] }).bindGroupLayouts.length
    for (const { limit, kind, count } of stageBindingCounts(layout)) {
      assert.ok(count <= limitOf(limit, device.limits as never), `${kind}: ${count}`)
      if (kind.endsWith('Fragment')) fragment(limit, count, groups)
    }
  }
  return built
}
