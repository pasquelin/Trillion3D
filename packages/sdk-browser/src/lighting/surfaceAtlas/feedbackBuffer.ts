import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import {
  feedbackAllocated,
  feedbackBufferSize,
  feedbackTileJitter,
  feedbackTileSize,
  feedbackUniqueElements,
  type Feedback,
} from '../../../../sdk-core/src/lighting/surfaceAtlas/feedback.ts'
import type { SurfaceAtlas } from '../../../../sdk-core/src/lighting/surfaceAtlas/state.ts'
import { advanceFeedbackFrame } from '../../../../sdk-core/src/lighting/surfaceAtlas/update.ts'
import { bufferEntries, computeBufferEntry, wholeBuffer } from '../../gpu/core/computeBindings.ts'
import { allSwapped, startedComputeStages } from '../../gpu/core/computeStages.ts'
import type { LandingGate } from '../deferred/compileLedger.ts'
import {
  dispatchRows,
  groupWidth,
  groupWidthConstants,
  WORKGROUP_THREADS,
} from '../../gpu/dispatch/grid.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { pairsInOrder } from '../../gpu/core/listInOrder.ts'
import { createReadbackRing } from '../../gpu/core/readbackRing.ts'
import { FEEDBACK_AT, FEEDBACK_HEADER_WORDS, feedbackWords } from './feedbackLayout.ts'
import {
  FEEDBACK_ARGS_BINDING,
  FEEDBACK_ARGS_ENTRY,
  FEEDBACK_COMPACTION_ENTRIES,
  FEEDBACK_COMPACTION_SHADER,
} from './feedbackWgsl.ts'

/**
 * THE FEEDBACK OF THE RAYS THAT READ THE IMPRINTS, on the GPU and back (`sampleWgsl.ts` writes it, `feedback.ts`
 * of the core takes it): one buffer the rays of an image write into, the compaction of what they wrote, and
 * the read-back of the list.
 *
 * `begin` makes ready the image's buffer — one element for each tile of the image (`feedbackBufferSize`),
 * the last-read part one word a page of the page table —, its header written: the count at zero,
 * the parts' places, the tile's size and place in it (`feedbackTileJitter`, which the feedback clock moves
 * on from image to image), the cache's clock and the level bias. The last-read part persists between
 * images: the buffer is made again, and they begin again, only when the image's size or the page table's
 * room changes. `end` then compacts it (`feedbackWgsl.ts`: the table of keys, its counts and the list cleared, the
 * three kernels — the building's dispatch arguments, the table's building over them, the table's compaction —,
 * the list copied to a staging buffer of the ring) and moves the feedback clock on, the
 * way the clock of the pages' last reads moves with the images that wrote feedback. No image waits for the list:
 * its staging buffers (`IN_FLIGHT`) map when the copy's image is submitted — the next image's `begin` says it
 * is —, and `take` gives the newest list that came back, once, for the cache's update to read.
 * Where all the staging buffers are in flight, the image's feedback is dropped.
 */

/** Lists in flight at once. */
const IN_FLIGHT = 4

/** What the buffer was made for. */
interface Held {
  readonly buffer: GPUBuffer
  readonly elements: number
  readonly words: ReturnType<typeof feedbackWords>
}

/** What the compaction holds for a list of `unique` elements: the keys, the first element's rank of each place, its
 *  count, and the list, each twice as many words as the list holds elements — a table of twice the room —, and the
 *  arguments of the table's building. */
interface Table {
  readonly unique: number
  readonly buffers: readonly GPUBuffer[]
  readonly listed: GPUBuffer
  readonly args: GPUBuffer
}

const storage = (device: GPUDevice, label: string, words: number, extra = 0) =>
  device.createBuffer({
    label: `Trillion3D surface atlas feedback ${label}`,
    size: words * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | extra,
  })

/** The table and the list for `unique` elements. */
function createTable(device: GPUDevice, unique: number): Table {
  const [keys, firsts, counts] = ['keys', 'firsts', 'counts'].map((name) =>
    storage(device, name, 2 * unique),
  )
  const listed = storage(device, 'list', 2 * unique, GPUBufferUsage.COPY_SRC)
  // Three words, x y z, the workgroups of the table's building.
  const args = storage(device, 'args', 3, GPUBufferUsage.INDIRECT)
  return { unique, buffers: [keys, firsts, counts, listed], listed, args }
}

/** The compaction's kernels, started, and the layouts of their groups: the building's arguments (the feedback buffer
 *  read, the arguments written) and the table's (the feedback buffer read, the four others written). */
function createKernels(device: GPUDevice) {
  const module = device.createShaderModule({
    label: 'Trillion3D surface atlas feedback compaction',
    code: FEEDBACK_COMPACTION_SHADER,
  })
  const argsLayout = device.createBindGroupLayout({
    entries: [
      computeBufferEntry(0, 'read-only-storage'),
      computeBufferEntry(FEEDBACK_ARGS_BINDING, 'storage'),
    ],
  })
  const tableLayout = device.createBindGroupLayout({
    entries: [
      computeBufferEntry(0, 'read-only-storage'),
      ...[1, 2, 3, 4].map((binding) => computeBufferEntry(binding, 'storage')),
    ],
  })
  const started = (
    layout: GPUBindGroupLayout,
    entries: readonly string[],
    constants?: Record<string, number>,
  ) =>
    startedComputeStages(
      device,
      'Trillion3D surface atlas feedback',
      device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      module,
      entries,
      constants,
    )
  const args = started(
    argsLayout,
    [FEEDBACK_ARGS_ENTRY],
    groupWidthConstants(groupWidth(device.limits)),
  )
  const table = started(tableLayout, FEEDBACK_COMPACTION_ENTRIES)
  const both = [args, table]
  return joined({
    argsLayout,
    tableLayout,
    args,
    table,
    get ready() {
      return args.ready && table.ready
    },
    /** Whether both sets are compiled, each swapped in while it is not (`allSwapped`):
     *  their landing tells `gate`, a page's read waits for them. */
    swapped: (gate: LandingGate) => allSwapped(both, gate),
  })
}

/** The groups of the compaction over `buffer` and `table`. */
function compactionGroups(
  device: GPUDevice,
  kernels: ReturnType<typeof createKernels>,
  buffer: GPUBuffer,
  table: Table,
) {
  const label = 'Trillion3D surface atlas feedback compaction'
  return {
    args: device.createBindGroup({
      label,
      layout: kernels.argsLayout,
      entries: [
        { binding: 0, resource: wholeBuffer(buffer) },
        { binding: FEEDBACK_ARGS_BINDING, resource: wholeBuffer(table.args) },
      ],
    }),
    table: device.createBindGroup({
      label,
      layout: kernels.tableLayout,
      entries: bufferEntries([buffer, ...table.buffers]),
    }),
  }
}

/** The table cleared, the three kernels — each its own pass — and the list copied to `staging`. */
function encodeCompaction(
  encoder: GPUCommandEncoder,
  staging: GPUBuffer,
  kernels: ReturnType<typeof createKernels>,
  table: Table,
  groups: ReturnType<typeof compactionGroups>,
) {
  const [keys, , counts, listed] = table.buffers
  for (const buffer of [keys, counts, listed]) encoder.clearBuffer(buffer)
  const pass = (label: string) =>
    encoder.beginComputePass({ label: `Trillion3D surface atlas feedback ${label}` })
  let compute = pass('table arguments')
  compute.setPipeline(kernels.args.pipelineOf(FEEDBACK_ARGS_ENTRY))
  compute.setBindGroup(0, groups.args)
  compute.dispatchWorkgroups(1)
  compute.end()
  compute = pass('table')
  compute.setPipeline(kernels.table.pipelineOf('buildFeedbackTable'))
  compute.setBindGroup(0, groups.table)
  compute.dispatchWorkgroupsIndirect(table.args, 0)
  compute.end()
  compute = pass('compaction')
  compute.setPipeline(kernels.table.pipelineOf('compactFeedbackTable'))
  compute.setBindGroup(0, groups.table)
  dispatchRows(compute, ceilDiv(2 * table.unique, WORKGROUP_THREADS))
  compute.end()
  encoder.copyBufferToBuffer(listed, 0, staging, 0, listed.size)
}

/** The compaction (`feedbackWgsl.ts`) on `device`: its kernels, its table and its groups over the buffer it reads. */
function createCompaction(device: GPUDevice) {
  const kernels = createKernels(device)
  let table: Table | undefined
  let groups: { readonly args: GPUBindGroup; readonly table: GPUBindGroup } | undefined
  let bound: GPUBuffer | undefined
  return joined({
    /** Whether its kernels are compiled, swapped in while they are not (`ComputeStages.swapped`). */
    swapped: (gate: LandingGate) => kernels.swapped(gate),
    /** The table of `unique` elements, its groups over `buffer`: kept while they are what is asked. */
    ensure(buffer: GPUBuffer, unique: number) {
      if (!table || table.unique !== unique) {
        if (table) for (const old of [...table.buffers, table.args]) retire(device, old)
        table = createTable(device, unique)
        groups = undefined
      }
      if (bound !== buffer) groups = undefined
      bound = buffer
      groups ??= compactionGroups(device, kernels, buffer, table)
    },
    /** The bytes of the list. */
    get bytes() {
      return table?.listed.size ?? 0
    },
    /** The table cleared, the three kernels — each its own pass — and the list copied to `staging`. */
    encode(encoder: GPUCommandEncoder, staging: GPUBuffer) {
      if (!table || !groups || !kernels.ready) return
      encodeCompaction(encoder, staging, kernels, table, groups)
    },
    reset() {
      for (const buffer of [...(table?.buffers ?? []), table?.args]) buffer?.destroy()
      table = groups = bound = undefined
    },
  })
}

/** The buffer the rays write (`feedbackLayout.ts`) on `device`, and the header it is written for each image. */
function createFeedbackBuffer(device: GPUDevice) {
  const header = new Uint32Array(FEEDBACK_HEADER_WORDS)
  const headerFloats = new Float32Array(header.buffer)
  let held: Held | undefined
  return joined({
    get held() {
      return held
    },
    /** The buffer for an image of `elements` tiles and a page table of `pages` records: kept while it is what the image
     *  asks, else made again (the last-read part begins again), and its header written: the count at zero, the parts' places,
     *  the tile and where in it the rays write, the cache's clock. */
    begin(elements: number, pages: number, cache: SurfaceAtlas, tile: number, from: number) {
      const words = feedbackWords(elements, pages)
      if (!held || held.elements !== elements || held.words.pages < words.pages) {
        if (held) retire(device, held.buffer)
        held = { buffer: storage(device, 'buffer', words.words), elements, words }
      }
      const [jitterX, jitterY] = feedbackTileJitter(Math.max(0, cache.feedbackFrame - from), tile)
      header.fill(0)
      header[FEEDBACK_AT.elements] = held.words.elements
      header[FEEDBACK_AT.lastUsedHiRes] = held.words.lastUsedHiRes
      header[FEEDBACK_AT.lastUsed] = held.words.lastUsed
      header[FEEDBACK_AT.size] = elements
      header[FEEDBACK_AT.wrapMask] = tile - 1
      header[FEEDBACK_AT.jitterX] = jitterX
      header[FEEDBACK_AT.jitterY] = jitterY
      header[FEEDBACK_AT.frame] = cache.frame
      // The half level added turns the shader's cut of the level to an integer into a round.
      headerFloats[FEEDBACK_AT.hiResLevelBias] =
        cache.settings.surfaceAtlasFeedbackHiResLevelBias + 0.5
      device.queue.writeBuffer(held.buffer, 0, header)
      return held
    },
    reset() {
      held?.buffer.destroy()
      held = undefined
    },
  })
}

/** What a copy of the list was taken for: its buffer's elements, and the cache's number then (`generation`). */
type FeedbackTaken = { readonly bufferSize: number; readonly generation: number }

/** The copies' tags of one feedback: the one of a copy of `bufferSize` elements (`of`), made again only where it changed — an image
 *  allocates none —, and the caches counted by the resets (`now`): the imprints a list taken before one names are another cache's. */
function feedbackTaken() {
  let tag: FeedbackTaken = { bufferSize: 0, generation: 0 }
  return {
    now: () => tag.generation,
    of: (bufferSize: number) =>
      bufferSize === tag.bufferSize ? tag : (tag = { ...tag, bufferSize }),
    reset: () => void (tag = { ...tag, generation: tag.generation + 1 }),
  }
}

/** The ring the compacted list is read back through, handing each list that came back to `received`, in the order of its values where
 *  `ordered`; one taken for a cache made again since (`now`) is dropped as it lands. */
function createFeedbackRing(
  device: GPUDevice,
  ordered: boolean,
  now: () => number,
  received: (feedback: Feedback) => void,
) {
  return createReadbackRing<FeedbackTaken>(
    device,
    { label: 'Trillion3D surface atlas feedback readback', bytes: 16, count: IN_FLIGHT },
    (mapped, _staging, { bufferSize, generation }) => {
      if (generation !== now()) return
      const words = new Uint32Array(mapped.slice(0)),
        capacity = words.length / 2
      if (ordered) pairsInOrder(words, 2, Math.min(words[0], capacity - 1))
      received({ words, capacity, bufferSize })
    },
  )
}

/** The surface atlas's feedback on `device`; `ordered`, a reference's, whose pages take their places in one order (`pairsInOrder`). */
export function createSurfaceFeedback(device: GPUDevice, ordered = false) {
  const compaction = createCompaction(device)
  const rays = createFeedbackBuffer(device)
  let latest: Feedback | undefined
  let active = false
  const taken = feedbackTaken()
  const ring = createFeedbackRing(device, ordered, taken.now, (feedback) => (latest = feedback))
  return joined({
    /** The buffer of the image `begin` made ready, none where the image writes no feedback. */
    get buffer() {
      return active ? rays.held?.buffer : undefined
    },
    /** Makes the feedback of an image of `size` pixels ready for `cache`: its buffer, the table of its compaction, its
     *  header; none where the cache's feedback is off or the kernels are not compiled. The copy of the image before, now
     *  submitted, maps. The tile's place counts the feedback clock from `from`, the image the surface atlas's light began at (`begunFeedback`): two worlds
     *  of one scene meet the same places from there. The kernels' landing tells `gate`: a view at rest is drawn again with its
     *  feedback, and a page's read waits for them. */
    begin(cache: SurfaceAtlas, size: readonly [number, number], gate: LandingGate, from = 0) {
      ring.submitted()
      const { settings } = cache
      active = feedbackAllocated(settings) && compaction.swapped(gate) && ring.available()
      if (!active) return undefined
      const tile = feedbackTileSize(settings)
      const elements = Math.max(1, feedbackBufferSize(size[0], size[1], tile))
      const now = rays.begin(elements, cache.pages.length, cache, tile, from)
      compaction.ensure(now.buffer, feedbackUniqueElements(settings))
      return now.buffer
    },
    /** After the rays of the image wrote: their elements compacted into the list, which is copied to the ring, the
     *  feedback clock moved on. */
    end(encoder: GPUCommandEncoder, cache: SurfaceAtlas) {
      const now = rays.held
      const staging = active && now && ring.take(taken.of(now.elements), compaction.bytes)
      if (!staging) return
      compaction.encode(encoder, staging)
      advanceFeedbackFrame(cache)
    },
    /** The newest list that came back, once: the feedback the cache's update takes. */
    take() {
      const feedback = latest
      latest = undefined
      return feedback
    },
    /** Forgets the images' feedback and gives back its buffers: the cache it was for is made again. */
    reset() {
      rays.reset()
      compaction.reset()
      taken.reset()
      latest = undefined
      active = false
    },
    dispose() {
      ring.destroy()
      this.reset()
    },
  })
}

/** The surface atlas's feedback (`createSurfaceFeedback`). */
export type SurfaceFeedback = ReturnType<typeof createSurfaceFeedback>
