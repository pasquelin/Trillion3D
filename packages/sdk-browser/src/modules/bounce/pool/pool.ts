import { createPoolChanges } from './poolChanges.ts'
import { createPoolWaits, type PoolReading } from './poolWaits.ts'
import { ceilDiv, workgroupCount } from '../../../../../math/src/scalar/integers.ts'
import type { BounceCascades } from '../../../../../sdk-core/src/bounce/cascades.ts'
import type { TranslucentMarkSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import {
  computeBufferEntry,
  computeTextureEntry,
  namedEntries,
} from '../../../gpu/core/computeBindings.ts'
import { buildComputeStages } from '../../../gpu/core/computeStages.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { putVec4 } from '../../../gpu/core/fieldLayout.ts'
import { createReadbackRing } from '../../../gpu/core/readbackRing.ts'
import { commitOnSubmit, isSubmittedEncoder, onSettled } from '../../../gpu/core/frameRetire.ts'
import { createCheckedShaderModule } from '../../../gpu/core/shaderModule.ts'
import { wordViews } from '../../../gpu/core/wordViews.ts'
import { writeChanged } from '../../../gpu/core/writeChanged.ts'
import { WORKGROUP_THREADS } from '../../../gpu/dispatch/grid.ts'
import { atlasEntry } from '../../../lighting/bounce/atlas.ts'
import {
  FINISH_BINDINGS as F,
  MARK_IMAGE_BINDINGS as MI,
  MARK_PROBES_BINDINGS as MP,
  POOL_ARGS,
  POOL_BINDINGS as B,
  POOL_PARAMS,
  POOL_PARAMS_BYTES,
  POOL_ADAPTIVE,
  POOL_SLOT,
  POOL_WORK,
  freshWork,
  poolLimits,
  poolShapeOf,
  poolWorkWords,
  type PoolShape,
} from '../../../lighting/bounce/pool/poolLayout.ts'
import {
  MARK_IMAGE_SHADER,
  MARK_PROBES_SHADER,
  markImageGroups,
} from '../../../lighting/bounce/pool/poolMarkWgsl.ts'
import { POOL_FINISH_SHADER, POOL_SHADER } from './poolWgsl.ts'
import { POOL_ORDERED_SHADER, runsInOrder } from './poolOrderedWgsl.ts'
import type { MarkProbes, MarkSurface, PoolStats } from '../../../lighting/bounce/pool/marks.ts'
import { uniformBuffer } from '../../../gpu/core/uniformBlock.ts'

/** Statistics in flight at once: one an image at most, never a wait. */
const IN_FLIGHT = 3

/** The mark pass over the image's depth: its layout and pipeline, compiled off the thread, and its group, made again only when the
 *  depth or the view's uniform moved. */
async function createImageMarks(
  device: GPUDevice,
  grid: GPUBuffer,
  marks: GPUBuffer,
  params: GPUBuffer,
) {
  const module = await createCheckedShaderModule(device, MARK_IMAGE_SHADER, 'BOUNCE_MARK_IMAGE')
  const layout = device.createBindGroupLayout({
    entries: [
      computeBufferEntry(MI.grid, 'uniform'),
      computeBufferEntry(MI.view, 'uniform'),
      computeTextureEntry(MI.depth, 'depth', '2d'),
      computeBufferEntry(MI.params, 'uniform'),
      computeBufferEntry(MI.marks, 'storage'),
    ],
  })
  const { markImage } = await buildComputeStages(device, [layout], module, ['markImage'])
  const bound = createWebgpuBindIdentity()
  let group: GPUBindGroup | undefined
  return (pass: GPUComputePassEncoder, surface: MarkSurface, work: PoolWork) => {
    bound.next[0] = surface.depth
    bound.next[1] = surface.view
    if (bound.moved())
      group = device.createBindGroup({
        layout,
        entries: namedEntries(MI, {
          grid: { buffer: grid },
          marks: { buffer: marks },
          params: { buffer: params },
          view: { buffer: surface.view! },
          depth: surface.depth!,
        }),
      })
    pass.setPipeline(markImage)
    pass.setBindGroup(0, group!)
    const [x, y] = markImageGroups(surface.size, work.markDownsample, work.interpolateDownsample)
    pass.dispatchWorkgroups(x, y, 1)
  }
}

/** The mark pass over the view probes the last image cast: its layout and pipeline, compiled off the thread, its uniform (the counts
 *  it bounds the atlas by) and its group, made again only when the records or the count's buffer moved. */
async function createProbeMarks(device: GPUDevice, grid: GPUBuffer, marks: GPUBuffer) {
  const module = await createCheckedShaderModule(device, MARK_PROBES_SHADER, 'BOUNCE_MARK_PROBES')
  const layout = device.createBindGroupLayout({
    entries: [
      computeBufferEntry(MP.grid, 'uniform'),
      computeBufferEntry(MP.source, 'uniform'),
      computeTextureEntry(MP.info, 'unfilterable-float', '2d'),
      computeBufferEntry(MP.counts, 'read-only-storage'),
      computeBufferEntry(MP.marks, 'storage'),
    ],
  })
  const { markProbes } = await buildComputeStages(device, [layout], module, ['markProbes'])
  const source = uniformBuffer(device, 'Trillion3D bounce marks view probes v1', 16)
  const { u: words } = wordViews(new ArrayBuffer(16))
  const bound = createWebgpuBindIdentity()
  let group: GPUBindGroup | undefined
  return {
    dispatch(pass: GPUComputePassEncoder, probes: MarkProbes) {
      putVec4(words, 0, probes.uniform, probes.maxAdaptive, probes.tilesX, probes.rows)
      writeChanged(device, source, words, 0, 4)
      bound.next[0] = probes.info
      bound.next[1] = probes.counts
      if (bound.moved())
        group = device.createBindGroup({
          layout,
          entries: namedEntries(MP, {
            grid: { buffer: grid },
            source: { buffer: source },
            info: probes.info,
            counts: { buffer: probes.counts },
            marks: { buffer: marks },
          }),
        })
      pass.setPipeline(markProbes)
      pass.setBindGroup(0, group!)
      pass.dispatchWorkgroups(ceilDiv(probes.tilesX, 8), ceilDiv(probes.rows, 8), 1)
    },
    destroy: () => source.destroy(),
  }
}

/** The buffers the pool keeps and the passes bind, for `slots` probes and a table of `shape`. */
function createPoolBuffers(device: GPUDevice, slots: number, shape: PoolShape, adaptive: boolean) {
  const storage = (label: string, words: number, extra = 0) =>
    device.createBuffer({
      label: `Trillion3D bounce pool ${label} v1`,
      size: words * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | extra,
    })
  const work = storage('work', poolWorkWords(slots), GPUBufferUsage.COPY_SRC)
  device.queue.writeBuffer(work, 0, freshWork(slots))
  return {
    slots: storage('slots', slots * POOL_SLOT.words),
    table: storage('table', Math.max(1, shape.tableTexels * 4)),
    work,
    marks: storage('marks', shape.markWords),
    // The adaptive probes of each entry and the interpolation misses (`POOL_BINDINGS.adaptive`): a word each where the pool is not adaptive, which nothing reads.
    adaptive: storage('adaptive', adaptive ? shape.entries * POOL_ADAPTIVE.probes : 1),
    misses: storage('misses', adaptive ? shape.entries * 4 : 1),
    args: storage('arguments', POOL_ARGS.words, GPUBufferUsage.INDIRECT),
    params: uniformBuffer(device, 'Trillion3D bounce pool parameters v1', POOL_PARAMS_BYTES),
  }
}

/** The finish pass's kernels (`compilePool`): its module, its layout and its pipelines by entry
 *  point — made once for a device, kept when the pool's own are refused. */
const compileFinish = oncePerDevice(async (device: GPUDevice) => {
  const finishModule = await createCheckedShaderModule(
    device,
    POOL_FINISH_SHADER,
    'BOUNCE_POOL_FINISH',
  )
  const finishLayout = device.createBindGroupLayout({
    entries: [
      computeBufferEntry(F.work, 'storage'),
      computeBufferEntry(F.args, 'storage'),
      computeBufferEntry(F.grid, 'storage'),
    ],
  })
  const finish = await buildComputeStages(device, [finishLayout], finishModule, [
    'sizeSlots',
    'finishQueue',
  ] as const)
  return { finishLayout, ...finish }
})

/** The pool's own kernels (`compilePool`), the program `shader`'s: its module, its layout and its pipelines by entry point. */
async function buildKernels(device: GPUDevice, shader: string) {
  const module = await createCheckedShaderModule(device, shader, 'BOUNCE_POOL')
  const layout = device.createBindGroupLayout({
    entries: [
      computeBufferEntry(B.grid, 'uniform'),
      computeBufferEntry(B.params, 'uniform'),
      computeBufferEntry(B.slots, 'storage'),
      computeBufferEntry(B.table, 'storage'),
      computeBufferEntry(B.work, 'storage'),
      computeBufferEntry(B.marks, 'storage'),
      computeBufferEntry(B.queue, 'storage'),
      atlasEntry(B.published, true),
      computeBufferEntry(B.adaptive, 'storage'),
      computeBufferEntry(B.misses, 'storage'),
    ],
  })
  const pipelines = await buildComputeStages(device, [layout], module, [
    'clearWork',
    'stampChange',
    'clearIndirection',
    'updateProbes',
    'updateAdaptive',
    'allocateProbes',
    'allocateAdaptive',
    'countProbes',
    'cutProbes',
    'emitProbes',
    'tallyProbes',
    'publishTable',
  ] as const)
  return { layout, pipelines }
}

/** The pool's own kernels, made once for a device, kept when the finish pass's are refused: a play's, and a reference's, which take
 *  their slots and their budget in order (`POOL_ORDERED_SHADER`). */
const compileKernels = oncePerDevice((device: GPUDevice) => buildKernels(device, POOL_SHADER))
const compileOrdered = oncePerDevice((device: GPUDevice) =>
  buildKernels(device, POOL_ORDERED_SHADER),
)

/** The pool's kernels, `ordered` or not, and the finish pass's, compiled side by side, never one waiting for the other's
 *  answer: made once for a device, whatever the pool they run over; one refused is asked again by
 *  the next pool, the other kept (`oncePerDevice`), never compiled twice. */
async function compilePool(device: GPUDevice, ordered: boolean) {
  const own = ordered ? compileOrdered(device) : compileKernels(device)
  const [kernels, finish] = await Promise.all([own, compileFinish(device)])
  return { ...kernels, ...finish, ordered }
}

/** What one image asks of the pool's pass: the budget in probes, the probes its queue may hold (`queueProbes`, the block of the queue the probe cache's
 *  atlases follow), the frames a probe nothing reads is kept, the factors the image is
 *  downsampled by to mark the cells it reads (the mark's, then the interpolation's), the squares of the distances the cost of a probe
 *  changes at. */
export interface PoolWork {
  probesPerFrame: number
  queueProbes: number
  keepFrames: number
  markDownsample: number
  interpolateDownsample: number
  downsampleSq: number
  supersampleSq: number
  /** How the translucent surfaces mark the cells they read; none where they do not. */
  translucent: TranslucentMarkSettings | undefined
}

/** The bind groups of the pool's kernels: those over the slots, the table and the work buffer, and the finish pass's. */
function createPoolGroups(
  device: GPUDevice,
  compiled: Awaited<ReturnType<typeof compilePool>>,
  buffers: ReturnType<typeof createPoolBuffers>,
  parts: PoolParts,
) {
  return {
    kernels: device.createBindGroup({
      layout: compiled.layout,
      entries: namedEntries(B, {
        grid: { buffer: parts.grid },
        params: { buffer: buffers.params },
        slots: { buffer: buffers.slots },
        table: { buffer: buffers.table },
        work: { buffer: buffers.work },
        marks: { buffer: buffers.marks },
        queue: { buffer: parts.queue },
        published: parts.published,
        adaptive: { buffer: buffers.adaptive },
        misses: { buffer: buffers.misses },
      }),
    }),
    finish: device.createBindGroup({
      layout: compiled.finishLayout,
      entries: namedEntries(F, {
        work: { buffer: buffers.work },
        args: { buffer: buffers.args },
        grid: { buffer: parts.grid },
      }),
    }),
  }
}

/** The statistics that came back (`PoolStats`), the ring they come through: no read waits, a few images late. `read` is told the frame
 *  of the pass they are of, the tag of its staging buffer. */
function createPoolStats(device: GPUDevice, read: (frame: number, reading: PoolReading) => void) {
  const stats: PoolStats = {
    reads: 0,
    live: 0,
    unfilled: 0,
    refreshing: 0,
    refused: 0,
    queued: 0,
    marked: 0,
  }
  const reading: PoolReading = { oldest: Infinity, unfilled: 0, given: 0 }
  const ring = createReadbackRing<number>(
    device,
    {
      label: 'Trillion3D bounce pool statistics readback',
      bytes: POOL_WORK.stats * 4,
      count: IN_FLIGHT,
    },
    (mapped, _, frame) => {
      const words = new Uint32Array(mapped, 0, POOL_WORK.stats)
      stats.live = words[POOL_WORK.live]
      stats.unfilled = words[POOL_WORK.unfilled]
      stats.refreshing = words[POOL_WORK.refreshing]
      stats.refused = words[POOL_WORK.refused]
      stats.queued = words[POOL_WORK.queued]
      stats.marked = words[POOL_WORK.marked]
      stats.reads++
      const behind = words[POOL_WORK.behind]
      reading.oldest = behind === 0 ? Infinity : ~behind >>> 0
      reading.unfilled = stats.unfilled
      reading.given = words[POOL_WORK.given]
      read(frame, reading)
    },
  )
  return { stats, ring }
}

/** The writer of the pool's parameters (`POOL_PARAMS`) for the work of an image, which is a full update where `full`: no budget, every probe
 *  given back; where `giveBack`, they are given back at the image's budget. The probes it may queue are the work's. */
function createPoolParams(device: GPUDevice, buffer: GPUBuffer, adaptive: boolean) {
  const { u: words, f: floats } = wordViews(new ArrayBuffer(POOL_PARAMS_BYTES))
  const P = POOL_PARAMS.at
  return (work: PoolWork, change: ReturnType<ReturnType<typeof createPoolChanges>['take']>) => {
    const full = change.discard && !change.budgeted
    const limits = poolLimits(work.probesPerFrame, full, work.queueProbes, change.discard)
    words[P.room] = limits.room
    words[P.keep] = work.keepFrames
    words[P.cap] = limits.cap
    words[P.fullUpdate] = limits.fullUpdate
    words[P.markDownsample] = work.markDownsample
    words[P.markDownsample + 1] = work.interpolateDownsample
    words[P.adaptive] = adaptive ? 1 : 0
    words[P.inputsMoved] = change.inputs || change.settling || change.moved ? 1 : 0
    words[P.viewTurned] = change.turned ? 1 : 0
    floats[P.distances] = work.downsampleSq
    floats[P.distances + 1] = work.supersampleSq
    writeChanged(device, buffer, words, 0, POOL_PARAMS.words)
  }
}

/**
 * The pool's kernels over the slots, the table and the work buffer, in order, from the clear of the indirection to the table's publication:
 * the indirection is cleared, the cells the image reads marked (`mark`), and the probes of the last pass put back in it from them, then
 * the counters cleared and the moves judged (`judgeMoves`: a view or inputs that moved, a second round begun; where the lights changed
 * (`restart`) the frame is kept as that of the change), the cells marked that hold no
 * probe take one, the probes are chosen and the arguments of the dispatches over those chosen written, then the table is counted and published.
 */
function encodePoolKernels(
  pass: GPUComputePassEncoder,
  compiled: Awaited<ReturnType<typeof compilePool>>,
  groups: ReturnType<typeof createPoolGroups>,
  args: GPUBuffer,
  shape: PoolShape,
  adaptive: boolean,
  restart: boolean,
  mark: () => void,
) {
  const { pipelines } = compiled
  pass.setBindGroup(0, groups.kernels)
  const inOrder = (name: string) => compiled.ordered && runsInOrder(name)
  const over = (name: keyof typeof pipelines, threads: number) => {
    pass.setPipeline(pipelines[name])
    const groups = inOrder(name) ? 1 : workgroupCount(threads, WORKGROUP_THREADS)
    pass.dispatchWorkgroups(groups, 1, 1)
  }
  const alone = (name: keyof typeof pipelines) => over(name, 1)
  /** A kernel of the finish pass (the arguments over the slots ever given, written from `high`; the arguments over the queue), the kernels' group set back after it. */
  const finish = (pipeline: GPUComputePipeline) => {
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, groups.finish)
    pass.dispatchWorkgroups(1, 1, 1)
    pass.setBindGroup(0, groups.kernels)
  }
  /** A kernel a slot, over the slots ever given (`high`), none while none was. */
  const slots = (name: keyof typeof pipelines) => {
    if (inOrder(name)) return alone(name)
    pass.setPipeline(pipelines[name])
    pass.dispatchWorkgroupsIndirect(args, POOL_ARGS.slots * 4)
  }
  over('clearIndirection', shape.entries)
  mark()
  finish(compiled.sizeSlots)
  slots('updateProbes')
  if (adaptive) slots('updateAdaptive')
  over('clearWork', POOL_WORK.stack)
  if (restart) alone('stampChange')
  over('allocateProbes', shape.markWords)
  if (adaptive) over('allocateAdaptive', shape.entries)
  finish(compiled.sizeSlots)
  slots('countProbes')
  alone('cutProbes')
  slots('emitProbes')
  finish(compiled.finishQueue)
  slots('tallyProbes')
  over('publishTable', shape.tableTexels)
}

/** What the pool is made over: the levels' uniform, the published table, the probe queue the pool writes, and whether the surfaces the image
 *  draws mark cells (the world's probes: the image's depth, the view probes it cast) — else only the marks the engine's other passes add
 *  (`MarkSurface.markers`) do. */
interface PoolParts {
  grid: GPUBuffer
  published: GPUTextureView
  queue: GPUBuffer
  surfaceMarks: boolean
  /** Whether the cells take adaptive probes where the pixels miss the interpolation (the diffuse grid's: `diffuseGridAdaptivePlacement`); the others' results are the same without. */
  adaptive: boolean
  /** Whether the slots and the budget are taken in order, never by the race of the device's threads: a reference's (`POOL_ORDERED_SHADER`). */
  ordered: boolean
}

/** What the pool keeps between two images. */
interface PoolKit {
  readonly device: GPUDevice
  readonly grid: GPUBuffer
  readonly buffers: ReturnType<typeof createPoolBuffers>
  readonly compiled: Awaited<ReturnType<typeof compilePool>>
  readonly shape: PoolShape
  /** Whether the pool takes adaptive probes (`PoolParts.adaptive`): only then its two adaptive kernels run. */
  readonly adaptive: boolean
  /** The marks of the image's surfaces, none in a pool that only the engine's other passes mark. */
  readonly surfaceMarks:
    | {
        imageMarks: Awaited<ReturnType<typeof createImageMarks>>
        probeMarks: Awaited<ReturnType<typeof createProbeMarks>>
      }
    | undefined
  readonly groups: ReturnType<typeof createPoolGroups>
  readonly stats: PoolStats
  readonly ring: ReturnType<typeof createPoolStats>['ring']
  readonly writeParams: ReturnType<typeof createPoolParams>
  staging: GPUBuffer | undefined
  /** What the next pass is told (`createPoolChanges`): the lights changed — it keeps its frame as that of the change —, a full update —
   *  every probe given back, those the image reads traced all, at no budget —, what the traces read moved with no restart said — every
   *  probe traced again —; asked again where the encoder that took them is dropped. */
  readonly changes: ReturnType<typeof createPoolChanges>
  /** The views that wait for the pool's light (`createPoolWaits`). */
  readonly waits: ReturnType<typeof createPoolWaits>
  /** The frame of the pass in hand (`clear`). */
  frame: number
  /** The frame of the last pass submitted where no buffer was free to carry its statistics, 0 where one was (`tellLast`). */
  untold: number
  /** Whether the cache is frozen (`viewProbeCacheUpdate` off): no pass takes what is asked. */
  frozen: boolean
  /** Whether the image in hand works the probes again after a rest (`BouncePool.resume`). */
  resuming: boolean
}

/** Whether the series is open (`BouncePool.working`), whoever waits for it: a restart or inputs that moved not yet encoded — an image
 *  dropped, or one that could not decide its hits' shading —, or not settled yet; or what a view that wants the light waits for, its move, its turn, the cells its images opened. Probes that owe
 *  a trace no view waits for leave it closed: every view holds, and no pass will trace them. Never while the cache is frozen: no pass will take what is asked, nor trace. */
const poolWorking = ({ changes: { asked }, frozen, waits }: PoolKit) =>
  !frozen && (asked.restart || asked.inputs || asked.forced || waits.open())

/** The pool's work in the bounce pass (`BouncePool.dispatch`). */
function dispatchPool(
  kit: PoolKit,
  pass: GPUComputePassEncoder,
  work: PoolWork,
  surface: MarkSurface | undefined,
) {
  const change = kit.changes.take(kit.waits.drawn)
  kit.writeParams(work, change)
  kit.waits.encoded(kit.frame, change)
  const mark = () => {
    if (!surface) return
    const { surfaceMarks } = kit
    if (surfaceMarks && surface.probes) surfaceMarks.probeMarks.dispatch(pass, surface.probes)
    else if (surfaceMarks && surface.depth) surfaceMarks.imageMarks(pass, surface, work)
    for (const marker of surface.markers) marker.mark(pass, kit.grid, kit.buffers.marks)
  }
  encodePoolKernels(
    pass,
    kit.compiled,
    kit.groups,
    kit.buffers.args,
    kit.shape,
    kit.adaptive,
    change.restart || change.forced,
    mark,
  )
}

/** The pool's buffers, kernels and marks, made: the kernels and the two mark passes compiled side by
 *  side, never one waiting for another's answer. One refused, what the others made is let go — the
 *  buffers and the probes' marks' uniform — and the refusal thrown. */
async function createPoolKit(
  device: GPUDevice,
  cascades: BounceCascades,
  parts: PoolParts,
): Promise<PoolKit> {
  const shape = poolShapeOf(cascades)
  const buffers = createPoolBuffers(device, cascades.probes, shape, parts.adaptive)
  const [made, image, probe] = await Promise.allSettled([
    compilePool(device, parts.ordered),
    parts.surfaceMarks && createImageMarks(device, parts.grid, buffers.marks, buffers.params),
    parts.surfaceMarks && createProbeMarks(device, parts.grid, buffers.marks),
  ])
  if (made.status === 'rejected' || image.status === 'rejected' || probe.status === 'rejected') {
    if (probe.status === 'fulfilled' && probe.value) probe.value.destroy()
    for (const buffer of Object.values(buffers)) buffer.destroy()
    throw [made, image, probe].find((settled) => settled.status === 'rejected')!.reason
  }
  const compiled = made.value,
    imageMarks = image.value,
    probeMarks = probe.value
  // The first pass has no history: it is a full update.
  const changes = createPoolChanges(),
    waits = createPoolWaits(changes.asked)
  const tell = () => tellLast(kit)
  const { stats, ring } = createPoolStats(device, (frame, reading) => {
    waits.read(frame, reading)
    // Its buffer is free once this read is over.
    if (kit.untold) queueMicrotask(tell)
  })
  const kit: PoolKit = {
    device,
    grid: parts.grid,
    buffers,
    compiled,
    shape,
    adaptive: parts.adaptive,
    surfaceMarks: imageMarks && probeMarks ? { imageMarks, probeMarks } : undefined,
    groups: createPoolGroups(device, compiled, buffers, parts),
    stats,
    ring,
    writeParams: createPoolParams(device, buffers.params, parts.adaptive),
    staging: undefined,
    changes,
    waits,
    frame: 0,
    untold: 0,
    frozen: false,
    resuming: false,
  }
  return kit
}

/** The statistics of the last pass submitted, copied to `staging`. */
const copyStats = (encoder: GPUCommandEncoder, { work }: PoolKit['buffers'], staging: GPUBuffer) =>
  encoder.copyBufferToBuffer(work, 0, staging, 0, POOL_WORK.stats * 4)

/** Copies the statistics of the last pass on their own, where no buffer was free to carry them (`PoolKit.untold`): once every one is
 *  back, so a buffer read before is left to the images that follow, which tell at no submit more. */
function tellLast(kit: PoolKit) {
  const { device, buffers, ring, untold } = kit
  if (!untold || ring.held() > 0) return
  const staging = ring.take(untold)
  if (!staging) return
  const encoder = device.createCommandEncoder({ label: 'Trillion3D bounce pool late statistics' })
  copyStats(encoder, buffers, staging)
  device.queue.submit([encoder.finish()])
  ring.submitted(staging)
  kit.untold = 0
}

/** The methods of the pool the bounce pass calls, in the order it calls them: the marks cleared, the pool's work, the translucent surfaces' mark, the statistics copied,
 *  the copy mapped once submitted. */
function poolPasses(kit: PoolKit) {
  const { buffers, ring } = kit
  return {
    /** The marks' bitmap cleared and a staging buffer taken for the statistics, before the pass; what the pass is told (`dispatch`)
     *  stays told once `encoder` is submitted, and is asked again of the next where it is dropped (`createPoolChanges`). `frame`, the
     *  frame number the kernels stamp the pass by. */
    clear(encoder: GPUCommandEncoder, frame: number) {
      kit.frame = frame
      const staging = (kit.staging = ring.take(frame))
      encoder.clearBuffer(buffers.marks)
      const flight = kit.changes.flight()
      commitOnSubmit(encoder, flight.submitted)
      onSettled(encoder, () => {
        flight.settled()
        if (isSubmittedEncoder(encoder)) kit.untold = staging ? 0 : frame
        // Dropped: nothing was copied to its buffer, which the last pass submitted may have wanted.
        else if (staging) ring.dropped(staging)
        // An image held before its submit may come after the last read.
        tellLast(kit)
      })
    },
    /**
     * The pool's work in the bounce pass: the indirection cleared, the cells the image reads marked (from the view probes' points where `surface`
     * holds them, else from the image's surface), and the pool's kernels. The arguments of the dispatches over the queue are written as soon as it is chosen.
     */
    dispatch(pass: GPUComputePassEncoder, work: PoolWork, surface: MarkSurface | undefined) {
      return dispatchPool(kit, pass, work, surface)
    },
    /** The translucent surfaces' mark (`MarkSurface.translucent`), encoded after `clear` and before the pass: only in a pool the image's surfaces mark. */
    markTranslucent(
      encoder: GPUCommandEncoder,
      settings: TranslucentMarkSettings | undefined,
      surface: MarkSurface | undefined,
    ) {
      if (settings && kit.surfaceMarks && surface?.translucent)
        surface.translucent.mark(encoder, kit.grid, buffers.marks, settings)
    },
    /** The statistics copied to the staging buffer `clear` took, after the pass. */
    copy(encoder: GPUCommandEncoder) {
      const { staging } = kit
      if (staging) copyStats(encoder, buffers, staging)
    },
    /** After the image's submit: its copy maps. */
    submitted: () => ring.submitted(),
    /** The statistics' copies in flight, landed: what a flush waits for, so that the image after it reads those of the last one submitted
     *  (`working`) — two worlds of one scene drawn image for image read them at the same images, whatever the mappings took. */
    async settled() {
      await ring.settled()
      // The last read came home had the last pass's own copy made (`tellLast`), which flies in turn.
      await ring.settled()
    },
    dispose() {
      ring.destroy()
      kit.surfaceMarks?.probeMarks.destroy()
      for (const buffer of Object.values(buffers)) buffer.destroy()
    },
  }
}

/** What tells the pool of what its probes' traces read (`BouncePool.inputsMoved`, `BouncePool.inputsSettling`). */
function poolInputs(kit: PoolKit) {
  return {
    /** What the probes' traces read moved, with no restart said — the surface atlas following what landed, a field built, a page of
     *  geometry, a material, the world's time —: the next pass traces every probe again, twice (`judgeMoves`). */
    inputsMoved() {
      kit.changes.asked.inputs = true
    },
    /** What the traces read settles by itself in this image, the surface atlas at work: the next pass traces every probe again, so the atlas,
     *  which reads the probes' light back, settles on theirs; no image is asked for it, the atlas settling faster on a still view. */
    inputsSettling() {
      kit.changes.asked.settling = true
    },
  }
}

/** What has the pool give its probes back (`BouncePool.discard`, `BouncePool.resume`). */
function poolDiscards(kit: PoolKit) {
  return {
    /** The cache the probes hold is discarded (the maps were made again, or the lighting changed by a great deal): the next pass is a full
     *  update, which also restarts the series, held to the budget in the image that called `resume`; `forced`, by the setting that asks one of
     *  every image: at no budget, and no change of the light a view would wait for. */
    discard(forced = false) {
      const { asked } = kit.changes
      asked.discard = true
      asked[forced ? 'forced' : 'restart'] = true
      if (forced || !kit.resuming) asked.budgeted = false
    },
    /** The probes are worked again after images that left them (`stale`: what they hold no longer stands, each is given back): a full
     *  update the next pass owes, asked before this or after it by the maps it makes, keeps to the image's budget (`poolLimits`). */
    resume(stale: boolean) {
      const { asked } = kit.changes
      kit.resuming = true
      if (stale) asked.restart = asked.discard = true
      asked.budgeted = true
    },
  }
}

/**
 * THE POOL OF PROBES, on the GPU (`poolWgsl.ts`): a fixed count of probes, given to the cells the image reads and given back, and
 * the choice of those traced each image, none of it read back to be decided. Every image marks the points of the view probes the last
 * image cast — the image's own surface where it cast none —, the indirection is made again from the probes it kept and the cells round
 * the points take a probe from the pool or are refused one; every probe is then in the one histogram the budget chooses the probes traced
 * from, and the queue and the arguments of the dispatches over it, which the passes that read it are dispatched by (`args`), are written.
 * The CPU is told, a few images late, how many probes are alive, hold nothing yet or have not been traced since the lights last changed
 * (`stats`): the series is open while a view waits for one (`working`).
 */
export async function createBouncePool(
  device: GPUDevice,
  cascades: BounceCascades,
  parts: PoolParts,
) {
  const kit = await createPoolKit(device, cascades, parts)
  const { buffers, stats } = kit
  return {
    /** The statistics the last read brought back (`PoolStats`): a few images late. */
    stats,
    /** The arguments of the dispatches over the probes the image traces (`POOL_ARGS`): what the probe cache is dispatched by. */
    args: buffers.args,
    /** The buffers the pixels' gather of an adaptive pool reads and writes: the slots (their offsets, the frame each was last read), the adaptive probes of each entry and the interpolation misses. */
    adaptive: { slots: buffers.slots, probes: buffers.adaptive, misses: buffers.misses },
    /** Whether the series is open (`poolWorking`). */
    get working() {
      return poolWorking(kit)
    },
    /** Whether `view` (`viewKey`) is to be drawn again for the light of this pool (`createPoolWaits`): never while the cache is frozen. */
    workingFor: (view: object) => !kit.frozen && kit.waits.waits(view),
    /** The lights changed: the next pass keeps its frame as the frame of the change; the series is open till every probe is traced since. */
    restart() {
      kit.changes.asked.restart = true
    },
    ...poolInputs(kit),
    /** The view `view` (`viewKey`) is drawn, told at each image, before what moved: `moved`, its eye since its own last image — the
     *  traces are cut for it, so the next pass traces every probe again, for that view alone to wait for —; `turned`, what it frames,
     *  about its eye: nothing is traced again, and the probes it read before are kept as any probe nothing reads (`readAtRest`). */
    viewDrawn(view: object, moved: boolean, turned: boolean) {
      // The budget of a rest that ended is its image's: kept after it for the full update it asked, alone.
      const { asked } = kit.changes
      kit.resuming = false
      asked.budgeted &&= asked.discard
      kit.waits.viewDrawn(view, moved, turned)
    },
    /** The view `view` is let go (`frame/loop/flightsLeft.ts`): what it did keeps no other view's light waiting. */
    viewLeft: kit.waits.viewLeft,
    /** Whether `view` waits for a light it wants of this pool (`PoolWaits.awaited`): none comes of a frozen cache. */
    viewAwaited: (view: object) => !kit.frozen && kit.waits.awaited(view),
    /** The image in hand wants the pool's light, the cache `frozen` or running: said by each image that would encode a pass. */
    freeze(frozen: boolean) {
      kit.frozen = frozen
      kit.waits.wanted()
    },
    ...poolDiscards(kit),
    /** Whether the next pass is a full update at no budget (`discard`, not `resume`): known before it, as the block of its queue (`work.queueProbes`) follows it. */
    get full() {
      return kit.changes.asked.discard && !kit.changes.asked.budgeted
    },
    ...poolPasses(kit),
  }
}

/** The pool, made. */
export type BouncePool = Awaited<ReturnType<typeof createBouncePool>>
