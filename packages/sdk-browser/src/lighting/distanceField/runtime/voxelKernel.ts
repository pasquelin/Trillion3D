import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import {
  VoxelKernelRefused,
  type VoxelJob,
  type VoxelKernel,
} from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import {
  DISTANCE_FIELD_KERNEL_BATCH,
  DISTANCE_FIELD_KERNEL_WGSL,
  DISTANCE_FIELD_KERNEL_WORKGROUP,
} from '../../../../../sdk-core/src/lighting/distanceFieldKernel.ts'
import { checkShaderModule } from '../../../gpu/core/shaderModule.ts'

/**
 * THE COMPILER'S DISTANCE-FIELD KERNEL ON THE PAGE'S DEVICE (`asset-compiler-rust/src/distance_field/gpu.rs`, whose batches this follows):
 * the program is the compiler's own text (`distanceFieldKernel.ts`), one voxel an invocation, its value written at its own rank. A job's
 * scene is uploaded once; its voxels go in chunks, one an image the page draws (`VoxelPace.turn`), each after that image's own work on the
 * device ended, the first small, each next sized from the time the last took to the share of an image it is given (`VoxelPace.shareMs`,
 * `pacedChunk`): the page draws on this device, and a build takes no more of an image than that share, spread over as many images as it
 * needs. A chunk's time runs from its submission to its results, the image's work done before it: its own, the latency of the read
 * aside, which only makes the next chunk smaller. Each chunk's results start all ones, which no voxel the kernel measures holds: a voxel
 * a device dropped is told from one it wrote, and measured again on the CPU (`landVoxels`).
 */

const WORKGROUP = DISTANCE_FIELD_KERNEL_WORKGROUP
/** A voxel's point, four floats, and its value, two words. */
const ITEM_BYTES = 16
const VALUE_BYTES = 8
/** The uniform a chunk's first invocation and count go through, padded to a `vec4`. */
const PARAMS_BYTES = 16

const LABEL = 'distance field kernel'

/** The kernel's pipeline on `device`, asked at once, its module's compilation checked beside it: an error carries the kernel's name
 *  (`checkShaderModule`). */
async function pipelineOf(device: GPUDevice) {
  const module = device.createShaderModule({ label: LABEL, code: DISTANCE_FIELD_KERNEL_WGSL })
  const asked = device.createComputePipelineAsync({
    label: LABEL,
    layout: 'auto',
    compute: { module, entryPoint: 'field' },
  })
  const [pipeline] = await Promise.all([asked, checkShaderModule(module, LABEL)])
  return pipeline
}

/** The pipelines asked, one a device, compiled once: a refusal is the device's answer, never asked again at each image that starts
 *  what no frame waits for. */
const pipelines = new WeakMap<GPUDevice, Promise<GPUComputePipeline>>()

/** The kernel's pipeline on `device`, asked the first time: ahead, with what no frame waits for where meshes made at run time get
 *  fields (`startVoxelKernel`), else by the first build. A refusal asked ahead is no unhandled rejection: each build that awaits it
 *  says it (`runtimeFields.ts`). */
function programOf(device: GPUDevice) {
  let pipeline = pipelines.get(device)
  if (!pipeline) {
    pipelines.set(device, (pipeline = pipelineOf(device)))
    pipeline.catch(() => undefined)
  }
  return pipeline
}

/** The kernel's pipeline on `device` asked ahead, no frame waiting for it: the first build finds it made
 *  (`../frame.ts` `startDistanceFieldPrograms`). */
export const startVoxelKernel = (device: GPUDevice) => void programOf(device)

/** When a chunk of a build goes and what it may take of the device: `turn` resolves once the page's next image is submitted — one
 *  waiter at a time, as builds go one at a time; it rejects with `signal`'s reason once that aborts —, and `shareMs` is the
 *  milliseconds of the device a chunk may take of that image. */
export interface VoxelPace {
  turn(signal?: AbortSignal): Promise<void>
  shareMs(): number
}

/** What `asked` answers while a build waits for its turn: shared, no promise is made for it. */
const WAITING: Promise<void> = Promise.resolve()

/** The pace of the page's images: `submitted()`, which the frame calls once an image's encoder went, lets the chunk waiting go; a
 *  chunk takes `shareMs()` of an image; `asked()` is held once a build waits for its turn — at once while one does —, one wait
 *  shared by all who ask, told by the next `turn`. Nothing is made by `submitted`, called every image. */
export function createImagePace(shareMs: () => number) {
  let release: (() => void) | undefined
  let asking: { told: Promise<void>; tell: () => void } | undefined
  return {
    shareMs,
    turn(signal?: AbortSignal) {
      signal?.throwIfAborted()
      const turn = new Promise<void>((resolve, reject) => {
        const abort = () => reject(signal!.reason)
        release = () => {
          signal?.removeEventListener('abort', abort)
          resolve()
        }
        signal?.addEventListener('abort', abort, { once: true })
      })
      asking?.tell()
      asking = undefined
      return turn
    },
    submitted() {
      const go = release
      release = undefined
      go?.()
    },
    asked() {
      if (release) return WAITING
      if (!asking) {
        let tell!: () => void
        const told = new Promise<void>((done) => (tell = done))
        asking = { told, tell }
      }
      return asking.told
    },
  } satisfies VoxelPace & { submitted(): void; asked(): Promise<void> }
}

/** The share of an image a build may take of the device, ms: what the render scale leaves free of the display's frame, `headroomPercent`
 *  (`dynamicResolutionHeadroomPercent`, 10 by default) of its `refreshMs` — 1.7 ms at 60 Hz, 0.8 at 120 —, the frame's own budget
 *  the build spends and no number of its own; none while the refresh is not measured (the least chunk then). A session whose image
 *  clock is the world's (`standing`: a fixed time step, a reference; `EngineContext.worldImageClock`) has no clock decide its chunks,
 *  neither the refresh nor the time a chunk took: its share stands unbounded, every chunk after the first the most a batch holds
 *  (`pacedChunk`), so two runs of one sequence of images build a field in the same images, as its frame budget stands
 *  (`sessionFrameBudget`, #1598). */
export const imageShareMs = (
  refreshMs: number | null,
  headroomPercent: number,
  standing: boolean,
) => (standing ? Infinity : ((refreshMs ?? 0) * headroomPercent) / 100)

/** @internal The next chunk's size, in invocations: what the `count` the last held, which took `took` milliseconds, would hold in
 *  `shareMs`, whole workgroups, from sixteen of them to `most` — `most` whatever it took where the share is unbounded
 *  (`imageShareMs`). Read by name by `voxelKernel.test.ts`. */
export const pacedChunk = (count: number, took: number, shareMs: number, most: number) =>
  clamp(
    Math.floor(((count / Math.max(took, 0.1)) * shareMs) / WORKGROUP) * WORKGROUP,
    WORKGROUP * 16,
    most,
  )

/** The kernel of `device`: measures a job's voxels and hands the results back in order, a chunk an image as `pace` lets it. A
 *  `VoxelKernelRefused` for a scene past one binding of the device; rejects when the device fails, or with the reason of `signal` once
 *  it is aborted. */
export function createVoxelKernel(
  device: GPUDevice,
  pace: VoxelPace,
  signal?: AbortSignal,
): VoxelKernel {
  return async (job: VoxelJob, land) => {
    const sceneBytes = job.words.byteLength
    if (sceneBytes > device.limits.maxStorageBufferBindingSize)
      throw new VoxelKernelRefused(
        `a mesh's distance-field tree takes ${sceneBytes >> 20} MB, past one binding, ${device.limits.maxStorageBufferBindingSize >> 20} MB`,
      )
    const program = await programOf(device)
    const most = Math.min(
      job.count,
      DISTANCE_FIELD_KERNEL_BATCH,
      Math.floor(device.limits.maxStorageBufferBindingSize / ITEM_BYTES),
    )
    const buffer = (label: string, size: number, usage: number) =>
      device.createBuffer({ label: `distance field ${label}`, size, usage })
    const scene = buffer('scene', sceneBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST)
    const params = buffer('chunk', PARAMS_BYTES, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)
    const points = buffer(
      'points',
      most * ITEM_BYTES,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    )
    const values = buffer(
      'values',
      most * VALUE_BYTES,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    )
    const read = buffer(
      'read-back',
      most * VALUE_BYTES,
      GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    )
    const owned = [scene, params, points, values, read]
    try {
      device.queue.writeBuffer(scene, 0, job.words)
      const group = device.createBindGroup({
        layout: program.getBindGroupLayout(0),
        entries: [params, scene, points, values].map((resource, binding) => ({
          binding,
          resource: { buffer: resource },
        })),
      })
      const items = new Float32Array(most * 4)
      const unwritten = new Uint32Array(most * 2).fill(0xffffffff)
      let chunk = Math.min(most, WORKGROUP * 64)
      for (let first = 0; first < job.count;) {
        await pace.turn(signal)
        // The image's own work ends first: the chunk's time is its own, spent in what the image left free.
        await device.queue.onSubmittedWorkDone()
        signal?.throwIfAborted()
        const count = Math.min(chunk, job.count - first)
        job.fill(first, count, items)
        device.queue.writeBuffer(points, 0, items, 0, count * 4)
        device.queue.writeBuffer(params, 0, Uint32Array.of(0, count, 0, 0))
        device.queue.writeBuffer(values, 0, unwritten, 0, count * 2)
        const encoder = device.createCommandEncoder({ label: 'distance field chunk' })
        const pass = encoder.beginComputePass()
        pass.setPipeline(program)
        pass.setBindGroup(0, group)
        pass.dispatchWorkgroups(ceilDiv(count, WORKGROUP))
        pass.end()
        encoder.copyBufferToBuffer(values, 0, read, 0, count * VALUE_BYTES)
        const sent = performance.now()
        device.queue.submit([encoder.finish()])
        try {
          await read.mapAsync(GPUMapMode.READ, 0, count * VALUE_BYTES)
        } catch (error) {
          // The signal's abort destroys the buffer under the mapping: that is the abort, not a device failure.
          signal?.throwIfAborted()
          throw error
        }
        const results = new Uint32Array(read.getMappedRange(0, count * VALUE_BYTES).slice(0))
        read.unmap()
        chunk = pacedChunk(count, performance.now() - sent, pace.shareMs(), most)
        land(first, results)
        first += count
      }
    } finally {
      owned.forEach((resource) => resource.destroy())
    }
  }
}
