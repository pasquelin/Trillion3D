// Page of what the caustics' own passes cost (`caustics.gpu.ts`): the engine's passes planned and encoded over a depth of the
// proof's floor at a large display's size, with no other pass on the device. In an image the device runs them beside others: a
// share of the image leaves out what the others cover, a span counts the wait among them, and neither is their cost. Here
// `REPEATS` images' worth are encoded in one submission, awaited, and their cost is the time from the first pass's beginning to
// the last one's end over that number: the wait of one
// image's passes for another's is in it, never the work of another pass.
import { DEG2RAD } from '../../../packages/math/src/constants.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import { length3 } from '../../../packages/math/src/vector/vector.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { commitSubmitted } from '../../../packages/sdk-browser/src/gpu/core/frameRetire.ts'
import type { PagedShadowProjectionLight } from '../../../packages/sdk-browser/src/modules/shadows/engine.ts'
import {
  CAUSTIC_DRAW_WORDS,
  CAUSTIC_REACH_KEPT,
  CAUSTIC_WINDOWS,
  causticKit,
  encodeCaustics,
  imageCaustics,
  imageRipples,
  loadWaterCode,
  lookDown,
  planImageCaustics,
  sheet,
} from '../../../packages/sdk-browser/src/modules/water/kit.fixture.ts'
import { nanosecondsToMs } from '../../../packages/sdk-browser/src/diagnostic/time/gpu/types.ts'
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'
import { poolWaves } from './causticsPage.ts'

const SIZE = [4112, 2288] as const
/** The eye over the water and the water over the floor, metres: the proof's view. */
const EYE = 7,
  WATER_DEPTH = 2
const NEAR = 0.1,
  /** The cotangent of half the proof's field of view. */
  COTANGENT = 1 / Math.tan(25 * DEG2RAD)
/** The images of a submission: enough for the device to run at the clock a loaded one does. */
const REPEATS = 8
const SUBMISSIONS = 96
/** The passes of an image: the search, a draw a window, the levels. */
const PASSES = 2 + CAUSTIC_WINDOWS

/** Metres of water over the top and the bottom row of a floor that crosses every depth the map is drawn at. */
const SLOPE = [1, 11.5] as const
const SLOPE_SHADER = `@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
 return vec4f(f32(i&1u)*4.0-1.0,f32(i>>1u)*4.0-1.0,0.0,1.0);
}
@fragment fn fs(@builtin(position) at:vec4f)->@builtin(frag_depth) f32{
 return ${NEAR}/(${EYE}.0+mix(f32(${SLOPE[0]}),f32(${SLOPE[1]}),at.y/${SIZE[1]}.0));
}`

/** The floor as the depth of an image, reversed: the proof's, or with `sloped` one of every depth. */
function floorDepth(device: GPUDevice, sloped: boolean) {
  const view = device
      .createTexture({
        size: [...SIZE],
        format: 'depth32float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      })
      .createView(),
    encoder = device.createCommandEncoder(),
    pass = encoder.beginRenderPass({
      colorAttachments: [],
      depthStencilAttachment: {
        view,
        depthClearValue: NEAR / (EYE + WATER_DEPTH),
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    })
  if (sloped) {
    const module = device.createShaderModule({ code: SLOPE_SHADER })
    pass.setPipeline(
      device.createRenderPipeline({
        layout: 'auto',
        vertex: { module },
        fragment: { module, targets: [] },
        depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'always' },
      }),
    )
    pass.draw(3)
  }
  pass.end()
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

/** The triangles the last image's draws were given (`CAUSTIC_REACH_AT`): how many slices of the map it drew. */
async function trianglesOf(device: GPUDevice, reach: GPUBuffer) {
  const size = CAUSTIC_WINDOWS * CAUSTIC_DRAW_WORDS * 4,
    read = device.createBuffer({
      size,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    }),
    encoder = device.createCommandEncoder()
  encoder.copyBufferToBuffer(reach, 0, read, 0, size)
  device.queue.submit([encoder.finish()])
  await read.mapAsync(GPUMapMode.READ)
  const words = new Uint32Array(read.getMappedRange())
  let triangles = 0
  for (let window = 0; window < CAUSTIC_WINDOWS; window++)
    // A strip has two triangles fewer than vertices.
    triangles += (words[window * CAUSTIC_DRAW_WORDS]! - 2) * words[window * CAUSTIC_DRAW_WORDS + 1]!
  return triangles
}

/** From now on a buffer of draw arguments made on `device` can be read back. */
function readableDraws(device: GPUDevice) {
  const create = device.createBuffer.bind(device)
  device.createBuffer = (made) =>
    create(
      made.usage & GPUBufferUsage.INDIRECT
        ? { ...made, usage: made.usage | GPUBufferUsage.COPY_SRC }
        : made,
    )
}

/** What an image's caustics take: the milliseconds over each submission, the least first, and the triangles drawn. */
async function costOf(device: GPUDevice, { ripples = false, sloped = false }) {
  const waves = poolWaves(1, 0),
    { cam, projection, items } = lookDown([sheet([-12, 0, -12, 12, 0, 12], waves)], [0, EYE, 0], {
      projection: Float64Array.from(
        // prettier-ignore
        [(COTANGENT * SIZE[1]) / SIZE[0], 0, 0, 0, 0, COTANGENT, 0, 0, 0, 0, 0, -1, 0, 0, NEAR, 0],
      ),
    })
  const gpu = { device, depthView: floorDepth(device, sloped), targetSize: [...SIZE] },
    main = { gpu }
  const rt = {
    context: { thinWaterCaustics: true, thinWaterRipples: ripples },
    views: { main, active: main, persistent: [] },
    vis: { blendPipelines: { world: { ripples } } },
    gpu,
    run: { gate: { resourcesChanged() {} }, frame: 0 },
    blendState: { waterItems: items },
  } as unknown as WebgpuPagesRuntime
  const length = length3(2, 8, 1),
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
    warmup = ceilDiv(2 * CAUSTIC_REACH_KEPT, REPEATS)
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
  times.sort((a, b) => a - b)
  return {
    least: times[0]!,
    median: times[times.length >> 1]!,
    most: times.at(-1)!,
    triangles: await trianglesOf(device, imageCaustics(rt)!.reach),
  }
}

/** What the caustics cost alone, milliseconds an image: of the waves, with the fine ripples, then over a floor of every depth. */
export async function run() {
  // The water's code lends its ripples as it loads.
  await loadWaterCode()
  const gpu = await openGpuDevice(['timestamp-query'])
  if (!gpu) return { unavailable: 'no WebGPU adapter' }
  readableDraws(gpu.device)
  return {
    waves: await costOf(gpu.device, {}),
    rippled: await costOf(gpu.device, { ripples: true }),
    everyDepth: await costOf(gpu.device, { ripples: true, sloped: true }),
    errors: gpu.errors,
  }
}
