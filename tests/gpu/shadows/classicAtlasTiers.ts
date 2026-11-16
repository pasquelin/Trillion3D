// The casters' tiers a frame of the classic atlas proof bound (`classicAtlasPage.ts`), read from what the GPU was given,
// not from a list: each render pipeline is named by its tier as it is made — the atlas's (`pagedShadow.render.atlas.raster.<t>`)
// and the pool raster's (`pagedShadow.render.raster<t>`), known by their label without the session's tag —, and every render
// pass's pipeline is noted as it is bound.
import { untag } from '../../kit/fakeDevice/fakeWebgpuDevice.ts'

const TIER_LABEL = /^pagedShadow\.render\.(atlas\.raster\.|raster)(\d+)$/
const tierOf = new WeakMap<GPURenderPipeline, { atlas: boolean; tier: number }>()
const bound = { atlas: new Set<number>(), pool: new Set<number>() }

/** The tiers a frame bound: the atlas's and the pool raster's, in increasing order. */
export type Tiers = { atlas: number[]; pool: number[] }

/** `device`'s render pipelines named by their tier as they are made. */
export function namingTiers(device: GPUDevice) {
  const name = (descriptor: GPURenderPipelineDescriptor, made: GPURenderPipeline) => {
    const match = TIER_LABEL.exec(untag(descriptor.label) ?? '')
    if (match) tierOf.set(made, { atlas: match[1] !== 'raster', tier: Number(match[2]) })
    return made
  }
  const make = device.createRenderPipeline.bind(device)
  device.createRenderPipeline = (descriptor) => name(descriptor, make(descriptor))
  const makeAsync = device.createRenderPipelineAsync.bind(device)
  device.createRenderPipelineAsync = async (descriptor) =>
    name(descriptor, await makeAsync(descriptor))
}

/** Every render pass's pipeline noted until the returned call gives the prototype back. */
export function watchingPasses() {
  const pass = GPURenderPassEncoder.prototype
  const set = pass.setPipeline
  pass.setPipeline = function (this: GPURenderPassEncoder, pipeline: GPURenderPipeline) {
    const known = tierOf.get(pipeline)
    if (known) (known.atlas ? bound.atlas : bound.pool).add(known.tier)
    return set.call(this, pipeline)
  }
  return () => void (pass.setPipeline = set)
}

const byNumber = (p: number, q: number) => p - q

/** The tiers bound since the last take — none where no pass bound one —, the notes emptied for the next frame. */
export function takeTiers(): Tiers | undefined {
  const tiers =
    bound.atlas.size + bound.pool.size > 0
      ? { atlas: [...bound.atlas].sort(byNumber), pool: [...bound.pool].sort(byNumber) }
      : undefined
  bound.atlas.clear()
  bound.pool.clear()
  return tiers
}
