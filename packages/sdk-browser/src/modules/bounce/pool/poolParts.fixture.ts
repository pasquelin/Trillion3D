// The parts a pool is made of on a fake device (`createBouncePool`), and its cascades: 64 probes.
import { createBounceCascades } from '../../../../../sdk-core/src/bounce/cascades.ts'

export function poolParts(device: GPUDevice, surfaceMarks: boolean) {
  const parts = {
    grid: device.createBuffer({
      size: 256,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.STORAGE,
    }),
    published: device
      .createTexture({
        size: [8, 8],
        format: 'rgba32float',
        usage: GPUTextureUsage.STORAGE_BINDING,
      })
      .createView(),
    queue: device.createBuffer({ size: 256, usage: GPUBufferUsage.STORAGE }),
    surfaceMarks,
    adaptive: false,
    ordered: false,
  }
  const cascades = { ...createBounceCascades([0, 0, 0, 10, 10, 10]), probes: 64 }
  return { parts, cascades }
}
