// Page of what the caustics' own passes cost (`caustics.gpu.ts`): the engine's passes planned and encoded over a depth of the
// proof's floor at a large display's size, with no other pass on the device. In an image the device runs them beside others: a
// share of the image leaves out what the others cover, a span counts the wait among them, and neither is their cost. Here
// `REPEATS` images' worth are encoded in one submission, awaited, and their cost is the time from the first pass's beginning to
// the last one's end over that number: each draws the map the one before it read, so none runs beside the next.
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { commitSubmitted } from '../../../packages/sdk-browser/src/gpu/core/frameRetire.ts'
import type { PagedShadowProjectionLight } from '../../../packages/sdk-browser/src/modules/shadows/engine.ts'
import { causticKit } from '../../../packages/sdk-browser/src/modules/water/caustics/causticKit.ts'
import {
  encodeCaustics,
  imageCaustics,
  planImageCaustics,
} from '../../../packages/sdk-browser/src/modules/water/caustics/causticsPass.ts'
import {
  CAUSTIC_REACH_KEPT,
  CAUSTIC_WINDOWS,
} from '../../../packages/sdk-browser/src/modules/water/caustics/layout.ts'
import {
  lookDown,
  sheet,
} from '../../../packages/sdk-browser/src/modules/water/caustics/plan.fixture.ts'
// The water's code lends its ripples as it loads.
import '../../../packages/sdk-browser/src/modules/water/passes/waterCode.ts'
import { imageRipples } from '../../../packages/sdk-browser/src/modules/water/ripples/ripples.ts'
import { nanosecondsToMs } from '../../../packages/sdk-browser/src/diagnostic/time/gpu/types.ts'
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'
import { poolWaves } from './causticsPage.ts'

const SIZE = [4112, 2288] as const
/** The eye over the water and the water over the floor, metres: the proof's view. */
const EYE = 7,
  WATER_DEPTH = 2
const NEAR = 0.1,
  /** The cotangent of half the proof's field of view. */
  COTANGENT = 1 / Math.tan((25 * Math.PI) / 180)
/** The images of a submission: enough for the device to run at the clock a loaded one does. */
const REPEATS = 16
const SUBMISSIONS = 24
/** The passes of an image: the search, a draw a window, the levels. */
const PASSES = 2 + CAUSTIC_WINDOWS

/** The proof's floor as the depth of an image, reversed. */
function floorDepth(device: GPUDevice) {
  const view = device
      .createTexture({
        size: [...SIZE],
        format: 'depth32float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      })
      .createView(),
    encoder = device.createCommandEncoder()
  encoder
    .beginRenderPass({
      colorAttachments: [],
      depthStencilAttachment: {
        view,
        depthClearValue: NEAR / (EYE + WATER_DEPTH),
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    })
    .end()
  device.queue.submit([encoder.finish()])
  return view
}

/** Every pass of `encoder` from now on timed, a pair of `set` each. */
function timePasses(encoder: GPUCommandEncoder, querySet: GPUQuerySet) {
  let at = 0
  const next = () => ({
    querySet,
    beginningOfPassWriteIndex: at++,
    endOfPassWriteIndex: at++,
  })
  const compute = encoder.beginComputePass.bind(encoder),
    render = encoder.beginRenderPass.bind(encoder)
  encoder.beginComputePass = (pass) => compute({ ...pass, timestampWrites: next() })
  encoder.beginRenderPass = (pass) => render({ ...pass, timestampWrites: next() })
  return () => at
}

/** The milliseconds an image's caustics take, over each submission, the least first. */
async function costOf(device: GPUDevice, ripples: boolean) {
  const waves = poolWaves(1, 0),
    { cam, projection, items } = lookDown([sheet([-12, 0, -12, 12, 0, 12], waves)], [0, EYE, 0], {
      projection: Float64Array.of(
        ...[(COTANGENT * SIZE[1]) / SIZE[0], 0, 0, 0, 0, COTANGENT, 0, 0],
        ...[0, 0, 0, -1, 0, 0, NEAR, 0],
      ),
    })
  const gpu = { device, depthView: floorDepth(device), targetSize: [...SIZE] },
    main = { gpu }
  const rt = {
    context: { thinWaterCaustics: true, thinWaterRipples: ripples },
    views: { main, active: main, persistent: [] },
    vis: { blendPipelines: { world: { ripples } } },
    gpu,
    run: { gate: { resourcesChanged() {} }, frame: 0 },
    blendState: { waterItems: items },
  } as unknown as WebgpuPagesRuntime
  const length = Math.hypot(2, 8, 1),
    sun = { type: 'directional', direction: [-2 / length, -8 / length, -1 / length] },
    lights = [sun] as unknown as PagedShadowProjectionLight[]
  /** The next image's caustics, its waves moved on. */
  const plan = () => {
    const { phase, count } = waves.waveModel
    for (let w = 0; w < count; w++) phase[w]! += 0.05
    waves.time += 1 / 60
    rt.run.frame++
    planImageCaustics(rt, device, cam, projection, lights)
    return !!imageCaustics(rt)
  }
  const ready = () =>
    plan() && causticKit(device, ripples).programs.ready && (!ripples || !!imageRipples(rt, device))
  for (let tries = 0; !ready(); tries++) {
    if (tries > 1000) throw new Error('the programs never landed')
    await new Promise((done) => setTimeout(done, 5))
  }
  const count = 2 * PASSES * REPEATS,
    querySet = device.createQuerySet({ type: 'timestamp', count }),
    resolved = device.createBuffer({
      size: count * 8,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    }),
    read = device.createBuffer({
      size: count * 8,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    })
  const times: number[] = [],
    // Every depth is drawn until those the floor does not show are let go.
    warmup = Math.ceil((2 * CAUSTIC_REACH_KEPT) / REPEATS)
  for (let submission = 0; submission < warmup + SUBMISSIONS; submission++) {
    const encoder = device.createCommandEncoder(),
      timed = timePasses(encoder, querySet)
    for (let image = 0; image < REPEATS; image++) {
      if (!plan()) throw new Error('an image planned no caustics')
      encodeCaustics(rt, encoder)
    }
    if (timed() !== count) throw new Error(`${timed() / 2} passes, not ${count / 2}`)
    encoder.resolveQuerySet(querySet, 0, count, resolved, 0)
    encoder.copyBufferToBuffer(resolved, 0, read, 0, count * 8)
    device.queue.submit([encoder.finish()])
    commitSubmitted(encoder)
    await read.mapAsync(GPUMapMode.READ)
    const stamps = [...new BigUint64Array(read.getMappedRange())]
    read.unmap()
    if (submission < warmup) continue
    const first = stamps.reduce((a, b) => (b < a ? b : a)),
      last = stamps.reduce((a, b) => (b > a ? b : a))
    times.push(nanosecondsToMs(Number(last - first)) / REPEATS)
  }
  return times.sort((a, b) => a - b)
}

/** What the caustics cost alone, milliseconds an image: of the waves, then with the fine ripples. */
export async function run() {
  const gpu = await openGpuDevice(['timestamp-query'])
  if (!gpu) return { unavailable: 'no WebGPU adapter' }
  const reading = (times: number[]) => ({
    median: times[times.length >> 1]!,
    least: times[0]!,
    most: times.at(-1)!,
  })
  return {
    waves: reading(await costOf(gpu.device, false)),
    rippled: reading(await costOf(gpu.device, true)),
    errors: gpu.errors,
  }
}
