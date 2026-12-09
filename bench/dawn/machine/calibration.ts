// The bench's unit: a fixed copy kernel timed alone on the engine's device, whose duration says how
// fast the GPU runs right now. A frame's cost divided by it compares across days and clock states.
import { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import type { BenchGpu } from './device.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import { validationScope } from '../../../packages/sdk-browser/src/gpu/core/errorScope.ts'

/** The calibration's work: one display of 4112 × 2294 pixels, 16 bytes read and 16 written each. */
export const CALIBRATION_BYTES = 4112 * 2294 * 16
/** Copied in two halves, each in buffers of its own: a binding of the whole display (151 MB) passes
 *  the 128 MiB of storage binding every device grants, which the `mobile` profile keeps to. */
const HALF_BYTES = CALIBRATION_BYTES / 2
const CALIBRATION_WGSL = /* wgsl */ `
@group(0) @binding(0) var<storage, read> inputs: array<vec4f>;
@group(0) @binding(1) var<storage, read_write> outputs: array<vec4f>;
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i < arrayLength(&inputs)) { outputs[i] = inputs[i] * 1.0001 + vec4f(1.0); }
}`

/** Runs `encode` on a fresh encoder `label` on `device`'s idle queue, its commands uncounted, the two timestamps of `set` resolved
 *  into `resolved` after it: the ms between them. */
export async function stampedMs(
  gpu: Pick<BenchGpu, 'quiet'>,
  device: GPUDevice,
  set: GPUQuerySet,
  resolved: GPUBuffer,
  label: string,
  encode: (encoder: GPUCommandEncoder) => void,
) {
  await device.queue.onSubmittedWorkDone()
  const out = await gpu.quiet(() => {
    const encoder = device.createCommandEncoder({ label })
    encode(encoder)
    encoder.resolveQuerySet(set, 0, 2, resolved, 0)
    device.queue.submit([encoder.finish()])
    return readGpuBuffer(device, resolved, 16)
  })
  const [begin, end] = new BigInt64Array(out!.buffer)
  return Number(end - begin) / 1e6
}

/** The calibration on the engine's device, its commands uncounted; throws if the device refuses it. */
export async function createCalibration(gpu: BenchGpu, device: GPUDevice) {
  const { value: made, error: refused } = await validationScope(device, () =>
    gpu.quiet(() => {
      const usage = GPUBufferUsage
      const set = device.createQuerySet({ type: 'timestamp', count: 2 })
      const resolved = device.createBuffer({
        size: 16,
        usage: usage.QUERY_RESOLVE | usage.COPY_SRC,
      })
      const pipeline = device.createComputePipeline({
        layout: 'auto',
        compute: {
          module: device.createShaderModule({ code: CALIBRATION_WGSL }),
          entryPoint: 'main',
        },
      })
      const halves = [0, 1].map(() => {
        const inputs = device.createBuffer({ size: HALF_BYTES, usage: usage.STORAGE })
        const outputs = device.createBuffer({ size: HALF_BYTES, usage: usage.STORAGE })
        const bind = device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: inputs } },
            { binding: 1, resource: { buffer: outputs } },
          ],
        })
        return { inputs, outputs, bind }
      })
      return { set, resolved, pipeline, halves }
    }),
  )
  if (refused) throw new Error(`BENCH_CALIBRATION: ${refused.message}`)
  const { set, resolved, pipeline, halves } = made
  const workgroups = ceilDiv(HALF_BYTES / 16, 256)
  /** Encodes one copy of the calibration's bytes into `pass`. */
  const encode = (pass: GPUComputePassEncoder) => {
    pass.setPipeline(pipeline)
    for (const { bind } of halves) {
      pass.setBindGroup(0, bind)
      pass.dispatchWorkgroups(workgroups)
    }
  }
  return {
    encode,
    /** One copy of the calibration's bytes, timed alone on an idle queue: ms. */
    time: () =>
      stampedMs(gpu, device, set, resolved, 'bench calibration', (encoder) => {
        const pass = encoder.beginComputePass({
          timestampWrites: { querySet: set, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 },
        })
        encode(pass)
        pass.end()
      }),
    destroy() {
      for (const held of [set, resolved, ...halves.flatMap((h) => [h.inputs, h.outputs])])
        held.destroy()
    },
  }
}
