import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { wordViews } from '../../gpu/core/wordViews.ts'
import type { DenoiseGpu } from './denoiseGpu.ts'
import type { DenoiseKernel } from './denoisePipelines.ts'

/** The fields of the uniform every denoiser kernel reads (`DnParams`), the ones a pass leaves out being 0. */
export interface DenoiseParams {
  mip?: number
  patchId?: number
  patchCount?: number
  metric?: number
  flags?: number
  iteration?: number
  kappa?: number
  eta?: number
  alpha?: number
  cutoff?: number
}

/** A resource a pass binds, by the binding it takes. */
export interface DenoiseBinding {
  readonly binding: number
  readonly resource: GPUBindingResource
}

/**
 * THE DENOISER'S DISPATCHES of one image, in one compute pass: each (`run`) takes the next slot of the parameters' buffer, binds the slot and the kernel's resources, and dispatches over the
 * `width` by `height` (by `depth`) pixels in groups of 8 by 8. The parameters are written to the buffer once, at `finish`, before the commands run.
 */
export class DenoisePasses {
  private slot = 0
  private pass: GPUComputePassEncoder | undefined
  private readonly device: GPUDevice
  private readonly encoder: GPUCommandEncoder
  private readonly dgpu: DenoiseGpu
  private readonly exposure: number
  /** The parameters' words as integers and as floats, each slot written in place. */
  private readonly ints: Uint32Array
  private readonly floats: Float32Array

  constructor(device: GPUDevice, encoder: GPUCommandEncoder, dgpu: DenoiseGpu, exposure: number) {
    this.device = device
    this.encoder = encoder
    this.dgpu = dgpu
    this.exposure = exposure
    const { u, f } = wordViews(dgpu.words)
    this.ints = u
    this.floats = f
  }

  run(
    kernel: DenoiseKernel,
    params: DenoiseParams,
    entries: readonly DenoiseBinding[],
    width: number,
    height: number,
    depth = 1,
  ) {
    if (this.slot >= this.dgpu.slots)
      throw new RangeError('the denoiser ran out of parameter slots')
    const at = this.slot++ * this.dgpu.slotBytes
    // A slot's stride is a multiple of 256 bytes (`slotBytesOf`): its first word is a whole index.
    const word = at / 4
    const { ints, floats } = this
    ints[word] = this.dgpu.size[0]
    ints[word + 1] = this.dgpu.size[1]
    ints[word + 2] = params.mip ?? 0
    ints[word + 3] = params.patchId ?? 0
    ints[word + 4] = params.patchCount ?? 1
    ints[word + 5] = params.metric ?? 0
    ints[word + 6] = params.flags ?? 0
    ints[word + 7] = params.iteration ?? 0
    floats[word + 8] = this.exposure
    floats[word + 9] = params.kappa ?? 0
    floats[word + 10] = params.eta ?? 0
    floats[word + 11] = params.alpha ?? 0
    floats[word + 12] = params.cutoff ?? 0
    const pipeline = kernel.pipeline.get()
    if (!pipeline) return
    const pass = (this.pass ??= this.encoder.beginComputePass({
      label: 'Trillion3D path tracer denoiser',
    }))
    pass.setPipeline(pipeline)
    pass.setBindGroup(
      0,
      this.device.createBindGroup({
        layout: kernel.layout,
        entries: [
          { binding: 0, resource: { buffer: this.dgpu.params, offset: at, size: 64 } },
          ...entries,
        ],
      }),
    )
    pass.dispatchWorkgroups(ceilDiv(width, 8), ceilDiv(height, 8), depth)
  }

  /** Ends the pass and writes the parameters the dispatches read. */
  finish() {
    if (!this.pass) return
    this.pass.end()
    this.device.queue.writeBuffer(
      this.dgpu.params,
      0,
      this.dgpu.words,
      0,
      this.slot * this.dgpu.slotBytes,
    )
  }
}
