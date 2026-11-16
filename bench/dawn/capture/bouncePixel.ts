// A road pixel's bounce light through the images (#1598, `--instrument bounce-pixel:x,y`): at each image
// of the segments `--instrument-at` names, at the display pixel (x, y), what the screen probes'
// integration read — the four probes it reads with their weights (uniform, or a tile's adaptive one),
// their share of moving rays and their light toward its normal, and the weights' sums the hand-over reads
// (`bouncePick`, the integration's own program run again over the image's own groups, as `vanPick.ts`
// does) — and what the temporal pass kept: the frames word this image and the last, the fresh light with
// its moving share and estimate mark, the light kept, the occlusion — this image's search, the history's
// own and what the lighting reads — and the direction words of the four probes' history (`bounceHistory`,
// over the view's textures; both programs in `bouncePixelWgsl.ts`). `bouncePixelReport.ts` says them.
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import type { BenchGpu } from '../machine/device.ts'
import { BOUNCE_WORDS, bounceLines, type BounceRead } from './bouncePixelReport.ts'
import { PICK_WGSL, historyWgsl } from './bouncePixelWgsl.ts'
import { imageNumber } from './imageNumbers.ts'
import { segmentsOf } from './instrumentSegments.ts'
import { imageGroupsOf, integrationOf, pickLayouts } from './vanPick.ts'
import { watched } from './vanPose.ts'
import type { InstrumentRig } from './vanLock.ts'
import { loadEngine, type Engine } from './vanPoseProbe.ts'
import type { InstrumentAsk } from './vanPoseReport.ts'
import { imagePixel } from './vanProbesReport.ts'
import { readStaging } from './stagingRead.ts'

const LABEL = 'bench bounce-pixel'

/** The two pipelines over the view's integration as it stands (`of`, its group 0's layout): made again where the view's kernels were. */
type Made = {
  of: GPUBindGroupLayout
  pick: GPUComputePipeline
  own: GPUBindGroupLayout
  history: GPUComputePipeline
}
let made: Made | undefined

function pipelines(engine: Engine, device: GPUDevice, rt: WebgpuPagesRuntime): Made | string {
  const integration = integrationOf(engine, rt)
  if (typeof integration === 'string') return integration
  if (made?.of === integration.layout) return made
  const { code } = integration
  const { own, layouts } = pickLayouts(engine, device, integration.layout, LABEL)
  // The occlusion the integration reads with the bent normal is a word (`spOcclusionLoad`).
  const bent = code.includes('var occlusionIn:texture_2d<u32>')
  const module = (wgsl: string) => device.createShaderModule({ label: LABEL, code: wgsl })
  const pick = device.createComputePipeline({
    label: LABEL,
    layout: device.createPipelineLayout({ bindGroupLayouts: layouts }),
    compute: { module: module(`${code}\n${PICK_WGSL}`), entryPoint: 'bouncePick' },
  })
  const history = device.createComputePipeline({
    label: LABEL,
    layout: 'auto',
    compute: { module: module(historyWgsl(bent)), entryPoint: 'bounceHistory' },
  })
  return (made = { of: integration.layout, pick, own, history })
}

/** Reads the pixel of display pixel `display` (of a canvas `canvas`) from what the image left, in one submit after its work, uncounted:
 *  the pick in a pass, the history in the next (the integrated texel is the pick's group's storage), or why it read none. */
function readBounce(
  io: { gpu: BenchGpu; device: GPUDevice },
  engine: Engine,
  rt: WebgpuPagesRuntime,
  display: readonly number[],
  canvas: readonly number[],
): Promise<BounceRead> | string {
  const view = rt.gpu.screenProbes
  const g = view?.image
  const groups = imageGroupsOf(engine, rt)
  if (!view || !g || !groups) return 'the view integrates no probes this image'
  const { device } = io
  device.pushErrorScope('validation')
  const made = pipelines(engine, device, rt)
  if (typeof made === 'string') {
    void device.popErrorScope()
    return made
  }
  const integrate = view.kernels?.features.integrate ?? 1
  const pixel = imagePixel(display, canvas, [g.width, g.height])
  const cell = pixel.map((v) => Math.floor(v / integrate))
  // This image's turn is the one the hand-over turned from (`imageGroupsOf`).
  const r = view.resources
  const now = (1 - view.turn) as 0 | 1,
    last = view.turn
  const usage = GPUBufferUsage
  const bytes = BOUNCE_WORDS * 4
  const buffers = [
    device.createBuffer({ size: 16, usage: usage.UNIFORM | usage.COPY_DST }),
    device.createBuffer({ size: 32, usage: usage.UNIFORM | usage.COPY_DST }),
    device.createBuffer({ size: bytes, usage: usage.STORAGE | usage.COPY_SRC }),
    device.createBuffer({ size: bytes, usage: usage.COPY_DST | usage.MAP_READ }),
  ]
  const [pickAsk, historyAsk, out, staging] = buffers as [
    GPUBuffer,
    GPUBuffer,
    GPUBuffer,
    GPUBuffer,
  ]
  let scope!: Promise<GPUError | null>
  io.gpu.quiet(() => {
    device.queue.writeBuffer(pickAsk, 0, new Uint32Array([cell[0]!, cell[1]!, 0, 0]))
    device.queue.writeBuffer(
      historyAsk,
      0,
      new Uint32Array([pixel[0]!, pixel[1]!, g.gather, 0, cell[0]!, cell[1]!, 0, 0]),
    )
    const own = device.createBindGroup({
      label: LABEL,
      layout: made.own,
      entries: [
        { binding: 0, resource: { buffer: pickAsk } },
        { binding: 1, resource: { buffer: out } },
      ],
    })
    const textures = [
      r.shading[now],
      r.shading[last],
      r.integrated,
      r.history[now],
      r.probeHistory[now],
      r.occlusion,
      r.history[last],
    ]
    const history = device.createBindGroup({
      label: LABEL,
      layout: made.history.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: historyAsk } },
        { binding: 1, resource: { buffer: out } },
        ...textures.map((resource, k) => ({ binding: 2 + k, resource })),
      ],
    })
    const encoder = device.createCommandEncoder({ label: LABEL })
    const picking = encoder.beginComputePass({ label: LABEL })
    picking.setPipeline(made.pick)
    for (const [at, group] of [...groups, own].entries()) picking.setBindGroup(at, group)
    picking.dispatchWorkgroups(1)
    picking.end()
    const reading = encoder.beginComputePass({ label: LABEL })
    reading.setPipeline(made.history)
    reading.setBindGroup(0, history)
    reading.dispatchWorkgroups(1)
    reading.end()
    encoder.copyBufferToBuffer(out, 0, staging, 0, bytes)
    device.queue.submit([encoder.finish()])
    scope = device.popErrorScope()
  })
  return (async () => {
    const read = await readStaging(scope, staging)
    for (const buffer of buffers) buffer.destroy()
    return { ...read, pixel, cell, canvas }
  })()
}

/** The bounce pixel read at each image of the segments `ask` names (`armInstrument` before the page opened): `segment` says the segment
 *  that plays, `null` between two; `done` waits for the reads still landing and stops. */
export async function openBouncePixel(ask: InstrumentAsk, root: string, rig: InstrumentRig) {
  const rt = watched.runtime
  if (!rt) throw new Error('BENCH_INSTRUMENT: no runtime of the engine was seen; armed too late?')
  const engine = await loadEngine(root)
  const io = { gpu: rig.gpu, device: rig.device }
  const pending: Promise<void>[] = []
  const segments = segmentsOf(ask.at)
  const { playing } = segments
  const stop = rig.world.onFrame(({ metrics }) => {
    if (playing.label === null) return
    const frame = imageNumber(metrics)
    const head = `[bench] bounce-pixel ${playing.label} image ${++playing.index} (frame ${frame ?? 'held'})`
    // An error of the instrument is said, never thrown into the engine's frame.
    try {
      if (frame === null) return void console.error(`${head}: held, nothing read`)
      const canvas = rig.canvas()
      if (!canvas) return void console.error(`${head}: no image drawn yet`)
      engine.slot.releaseHeld(rt)
      const read = readBounce(io, engine, rt, ask.pixel, [canvas.width, canvas.height])
      if (typeof read === 'string') return void console.error(`${head}: ${read}`)
      pending.push(
        read.then(
          (words) => console.error(bounceLines(head, ask.pixel, words).join('\n')),
          (error) => console.error(`${head}: the read failed: ${error}`),
        ),
      )
    } catch (error) {
      console.error(`${head}: the instrument failed: ${(error as Error).stack ?? error}`)
    }
  })
  return segments.handle(stop, pending)
}
