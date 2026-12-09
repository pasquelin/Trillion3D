import {
  GPU_BENCHMARK_ITERATIONS,
  GPU_BENCHMARK_PRIMITIVES,
  GPU_BENCHMARK_RESOLUTION,
  GPU_BENCHMARK_VERTICES,
  GPU_METHODS,
  iterationWorkScale,
  measuresOf,
  type BenchmarkMeasure,
} from '../../../../../sdk-core/src/modules/benchmark/hardwareBenchmark.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { captureRead } from '../../../gpu/core/heldReadback.ts'
import { createBenchmarkPipelines } from './benchmarkPipelines.ts'
import {
  createBenchmarkTargets,
  STAMPS,
  UNIFORM_STRIDE,
  type BenchmarkTargets,
} from './benchmarkTargets.ts'
import { loadedView } from '../../../lighting/deferred/fullscreen.ts'

/** Strips the long pass's length is measured over, the milliseconds it is then sized to — one
 *  pass, which the frames drawn beside it wait for —, and the most strips it draws. */
const LONG_MEASURED_DRAWS = 5
const LONG_MILLISECONDS = 100
const LONG_MAX_DRAWS = 2000
/** The test that reads the vertex buffer. */
const ATTRIBUTES_METHOD = GPU_METHODS.findIndex((method) => method.name === 'vertexAttributes')

const f = Math.fround
type Pipelines = Awaited<ReturnType<typeof createBenchmarkPipelines>>
type Queries = BenchmarkTargets['timed']

/** The long pass: `draws` strips of the long program over the long target, closed by `stamps`. */
function longPass(
  encoder: GPUCommandEncoder,
  { long }: Pipelines,
  targets: BenchmarkTargets,
  draws: number,
  stamps: GPURenderPassTimestampWrites,
) {
  const pass = encoder.beginRenderPass({
    label: 'Trillion3D benchmark long pass',
    colorAttachments: [{ view: targets.longView, loadOp: 'clear', storeOp: 'store' }],
    timestampWrites: stamps,
  })
  pass.setPipeline(long)
  pass.setVertexBuffer(0, targets.strip)
  for (let draw = 0; draw < draws; draw++) pass.draw(4)
  pass.end()
}

/** Draws test `method` of iteration `iteration` at `scale` into target `write`, reading the other. */
function drawMethod(
  pass: GPURenderPassEncoder,
  targets: BenchmarkTargets,
  method: number,
  scale: number,
  iteration: number,
  write: number,
) {
  if (GPU_METHODS[method].kind === 'vertex') {
    if (method === ATTRIBUTES_METHOD) pass.setVertexBuffer(0, targets.vertices)
    let left = Math.ceil(f(GPU_BENCHMARK_PRIMITIVES * scale)) * 3
    while (left !== 0) {
      const count = Math.min(left, GPU_BENCHMARK_VERTICES)
      pass.draw(Math.floor(count / 3) * 3)
      left -= count
    }
    return
  }
  const side = GPU_BENCHMARK_RESOLUTION
  const rectangles = Math.ceil(f(f(side * scale) / side))
  for (let i = 0; i < rectangles; i++) {
    const last = i === rectangles - 1
    pass.setBindGroup(0, targets.reads[1 - write], [last ? (iteration + 1) * UNIFORM_STRIDE : 0])
    pass.draw(6)
  }
}

/** Each iteration's work at `workScale`, its last rectangle's height written into the heights (the
 *  first entry the full 512 rows). */
function writeHeights(device: GPUDevice, targets: BenchmarkTargets, workScale: number) {
  const side = GPU_BENCHMARK_RESOLUTION
  const scales: number[] = []
  const rows = new Float32Array(((GPU_BENCHMARK_ITERATIONS + 1) * UNIFORM_STRIDE) / 4)
  rows[0] = side
  for (let iteration = 0; iteration < GPU_BENCHMARK_ITERATIONS; iteration++) {
    const scale = iterationWorkScale(iteration, workScale)
    scales.push(scale)
    const height = f(side * scale)
    const top = (Math.ceil(f(height / side)) - 1) * side
    rows[((iteration + 1) * UNIFORM_STRIDE) / 4] = f(Math.min(top + side, height) - top)
  }
  device.queue.writeBuffer(targets.heights, 0, rows)
  return scales
}

/** Submits the long pass, `draws` strips closed by timestamp 0, and waits for it. */
async function warmUp(
  device: GPUDevice,
  pipelines: Pipelines,
  targets: BenchmarkTargets,
  draws: number,
) {
  const encoder = device.createCommandEncoder({ label: 'Trillion3D benchmark' })
  longPass(encoder, pipelines, targets, draws, {
    querySet: targets.timed.sets[0],
    beginningOfPassWriteIndex: STAMPS,
    endOfPassWriteIndex: 0,
  })
  device.queue.submit([encoder.finish()])
  await device.queue.onSubmittedWorkDone()
}

/** Submits iteration `iteration` at `scale`, each test in its own pass closed by its timestamps,
 *  one submission a pass, each waited for before the next: the frames of a world drawing on the
 *  device are submitted between them, waiting for one pass at most. */
async function submitIteration(
  device: GPUDevice,
  pipelines: Pipelines,
  targets: BenchmarkTargets,
  scale: number,
  iteration: number,
) {
  const querySet = targets.timed.sets[0]
  for (let method = 0; method < GPU_METHODS.length; method++) {
    // The tests alternate the two targets, each pass reading the one the pass before it wrote.
    const write = (iteration * GPU_METHODS.length + method) % 2
    const encoder = device.createCommandEncoder({ label: 'Trillion3D benchmark' })
    const pass = encoder.beginRenderPass({
      label: `Trillion3D benchmark ${GPU_METHODS[method].name}`,
      colorAttachments: [loadedView(targets.writes[write])],
      timestampWrites: {
        querySet,
        beginningOfPassWriteIndex: 1 + 2 * (iteration * GPU_METHODS.length + method),
        endOfPassWriteIndex: 2 + 2 * (iteration * GPU_METHODS.length + method),
      },
    })
    pass.setPipeline(pipelines.methods[method])
    drawMethod(pass, targets, method, scale, iteration, write)
    pass.end()
    device.queue.submit([encoder.finish()])
    await device.queue.onSubmittedWorkDone()
  }
}

/** The first `count` timestamps of `queries`, resolved and read back. */
const readStamps = (device: GPUDevice, queries: Queries, count: number) =>
  captureRead(
    device,
    count * 8,
    'Trillion3D benchmark timestamps',
    (encoder, staging) => {
      encoder.resolveQuerySet(queries.sets[0], 0, count, queries.resolve, 0)
      encoder.copyBufferToBuffer(queries.resolve, 0, staging, 0, count * 8)
    },
    (mapped) => new BigUint64Array(mapped.slice(0, count * 8)),
  )

/** The strips the long pass draws to last `LONG_MILLISECONDS`: five timed, then scaled. */
async function longDraws(device: GPUDevice, pipelines: Pipelines, targets: BenchmarkTargets) {
  const encoder = device.createCommandEncoder({ label: 'Trillion3D benchmark long measure' })
  longPass(encoder, pipelines, targets, LONG_MEASURED_DRAWS, {
    querySet: targets.measured.sets[0],
    beginningOfPassWriteIndex: 0,
    endOfPassWriteIndex: 1,
  })
  device.queue.submit([encoder.finish()])
  const stamps = await readStamps(device, targets.measured, 2)
  const microseconds = Number(BigInt.asUintN(64, stamps[1] / 1000n - stamps[0] / 1000n))
  const perDraw = f(f(microseconds / 1000) / LONG_MEASURED_DRAWS)
  return clamp(Math.floor(LONG_MILLISECONDS / perDraw), 1, LONG_MAX_DRAWS)
}

/**
 * The graphics test on `device`, which must have GPU timestamps (`benchmarkPipelines.ts`,
 * `benchmarkTargets.ts`). `run` measures each test at a work scale — up to 70 iterations of every
 * test, each asked of `more` before it runs, timed between the timestamps that
 * close their passes, normalized by their work and made robust (`measuresOf`) — after the long pass
 * where it `warms` (timestamp 0 then closes it; a run that does not warm leaves it as the last one
 * wrote it), and answers the timestamps and the iterations run too; `destroy` gives everything
 * back.
 */
export async function createGpuBenchmark(device: GPUDevice) {
  const pipelines = await createBenchmarkPipelines(device)
  const targets = createBenchmarkTargets(device, pipelines.layout)
  return {
    async run(
      workScale: number,
      warms: boolean,
      more: (iteration: number) => boolean,
    ): Promise<{ measures: BenchmarkMeasure[]; stamps: BigUint64Array; iterations: number }> {
      if (warms) {
        const draws = await longDraws(device, pipelines, targets)
        await warmUp(device, pipelines, targets, draws)
      }
      const scales = writeHeights(device, targets, workScale)
      let iterations = 0
      while (iterations < GPU_BENCHMARK_ITERATIONS && more(iterations))
        await submitIteration(device, pipelines, targets, scales[iterations], iterations++)
      const count = 1 + 2 * iterations * GPU_METHODS.length
      const stamps = await readStamps(device, targets.timed, count)
      return { measures: measuresOf(stamps, scales.slice(0, iterations)), stamps, iterations }
    },
    destroy: () => targets.destroy(),
  }
}
