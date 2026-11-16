// The shadow maps a frame that projects some hands its readers (`pagedShadowConsumerResources`), made on a kit's device: a
// buffer every binding of theirs takes, the blue noise's stand-in, and the pool's edge bounds, a buffer of their own
// that a test finds by identity in the groups made.
import type { DeferredPlaceholders } from '../../../deferred/setup.ts'

/** The maps of a frame that projects some, on `device`: what `pagedShadowConsumerResources` returns, the bounds included. */
export function projectedMaps(device: GPUDevice, placeholders: DeferredPlaceholders) {
  const buffer = () =>
    device.createBuffer({ size: 256, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.UNIFORM })
  return {
    pageTable: buffer(),
    projectionData: buffer(),
    uniforms: buffer(),
    pool: buffer(),
    view: buffer(),
    noise: placeholders.pagedShadowBlueNoise,
    edges: buffer(),
  }
}
