/**
 * THE STATS ACCUMULATION (`shadowAccumulateStats`): while the setting is not 0, each frame that holds
 * shadow maps copies the stats buffer's words (`PAGED_SHADOW_STATS_WORDS`) into the next row of a buffer that
 * lives across frames (one thread, `pagedShadowAccumulateStats`); when the setting returns to 0, or the
 * frames it counted are done, the rows are read back once and handed out as a CSV. The setting
 * counts frames: N above 0 accumulates N frames then stops, a negative value goes on until it is
 * set back to 0.
 */
import { retire } from '../../../gpu/core/frameRetire.ts'
import { createReadbackRing } from '../../../gpu/core/readbackRing.ts'
import { computeBufferEntry } from '../../../gpu/core/computeBindings.ts'
import { PAGED_SHADOW_PASS_PREFIX } from '../../../diagnostic/time/stage/passLabels.ts'
import {
  PAGED_SHADOW_COUNT_CLEARED,
  PAGED_SHADOW_COUNT_CLEARED_UNCACHED,
  PAGED_SHADOW_COUNT_DYNAMIC_KEPT,
  PAGED_SHADOW_COUNT_EMPTY_PAGES,
  PAGED_SHADOW_COUNT_GRANTED,
  PAGED_SHADOW_COUNT_STATIC_KEPT,
  PAGED_SHADOW_COUNT_WANTED,
  PAGED_SHADOW_COUNT_WPO_CONSIDERED,
  PAGED_SHADOW_COUNTERS,
  PAGED_SHADOW_STATS_WORDS,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import {
  pagedShadowBufferGroup,
  pagedShadowComputePipe,
  type PagedShadowComputePipe,
} from '../../../lighting/shadows/pagedShadow/passKit.ts'

/** @internal The most frames one accumulation holds; the frames past it are not kept. */
export const PAGED_SHADOW_ACCUMULATE_MAX_FRAMES = 512 * 1024

/** @internal The names of the stats buffer's words, in their order, for the CSV's header. The pages
 *  cleared to be drawn are two words, those of the maps drawn cached and those of the maps drawn
 *  uncached (`PAGED_SHADOW_COUNT_CLEARED_UNCACHED`): the reference's one count is their sum. */
export const PAGED_SHADOW_STAT_NAMES = (() => {
  const names = new Array<string>(PAGED_SHADOW_STATS_WORDS)
  names[PAGED_SHADOW_COUNT_WANTED] = 'REQUESTED_THIS_FRAME_PAGES'
  names[PAGED_SHADOW_COUNT_STATIC_KEPT] = 'STATIC_CACHED_PAGES'
  names[PAGED_SHADOW_COUNT_DYNAMIC_KEPT] = 'DYNAMIC_CACHED_PAGES'
  names[PAGED_SHADOW_COUNT_CLEARED] = 'NUM_PAGES_TO_CLEAR'
  names[PAGED_SHADOW_COUNT_GRANTED] = 'ALLOCATED_NEW'
  names[PAGED_SHADOW_COUNT_EMPTY_PAGES] = 'EMPTY_PAGES'
  names[PAGED_SHADOW_COUNT_WPO_CONSIDERED] = 'WPO_CONSIDERED_PAGES'
  names[PAGED_SHADOW_COUNT_CLEARED_UNCACHED] = 'NUM_UNCACHED_PAGES_TO_CLEAR'
  names[PAGED_SHADOW_COUNTERS] = 'OVERFLOW_FLAGS'
  return names
})()

const PASS_LABEL = `${PAGED_SHADOW_PASS_PREFIX}accumulateStats`
const ENTRY = 'pagedShadowAccumulateStats'

/** One thread takes the next row, and copies the frame's stats into it where the row is in room. */
const ACCUMULATE_WGSL = `
@group(0) @binding(0) var<storage,read> frameStats:array<u32>;
@group(0) @binding(1) var<storage,read_write> accumulated:array<atomic<u32>>;
@compute @workgroup_size(1)
fn ${ENTRY}(){
 let slot=atomicAdd(&accumulated[0],1u);
 if(slot>=${PAGED_SHADOW_ACCUMULATE_MAX_FRAMES}u){return;}
 let base=1u+slot*${PAGED_SHADOW_STATS_WORDS}u;
 for(var k=0u;k<${PAGED_SHADOW_STATS_WORDS}u;k++){atomicStore(&accumulated[base+k],frameStats[k]);}
}`

/** @internal The accumulation's progress: the setting last seen, the frames still to take (negative: no end). */
export interface PagedShadowAccumulation {
  asked: number
  left: number
}

/** What a frame does of the accumulation: take a row, finish it, or nothing. */
export type AccumulateStep = 'copy' | 'finish' | 'idle'

/**
 * @internal The step of a frame under `setting` (the progress `state` updated in place). A change of the
 * setting restarts the count (`setting` frames, or no end); 0 finishes a running accumulation, and so
 * does a count that ran out.
 */
export function accumulateStep(
  state: PagedShadowAccumulation,
  setting: number,
  running: boolean,
): AccumulateStep {
  if (setting !== state.asked) {
    state.asked = setting
    state.left = setting
  }
  if (state.left !== 0) {
    if (state.left > 0) state.left--
    return 'copy'
  }
  return running ? 'finish' : 'idle'
}

/** @internal The CSV of the accumulated words `words` (the row count, then the rows): the stat names, then a line a frame. */
export function pagedShadowStatsCsv(words: Uint32Array) {
  const rows = Math.min(words[0], PAGED_SHADOW_ACCUMULATE_MAX_FRAMES, (words.length - 1) / PAGED_SHADOW_STATS_WORDS)
  const lines = [PAGED_SHADOW_STAT_NAMES.join(',')]
  for (let row = 0; row < rows; row++) {
    const at = 1 + row * PAGED_SHADOW_STATS_WORDS
    lines.push(Array.from(words.subarray(at, at + PAGED_SHADOW_STATS_WORDS)).join(','))
  }
  return lines.join('\n')
}

const GROUPS = [[computeBufferEntry(0, 'read-only-storage'), computeBufferEntry(1, 'storage')]]

/** The accumulation of one set of shadow maps. */
export function createStatsAccumulator(device: GPUDevice) {
  const progress: PagedShadowAccumulation = { asked: 0, left: 0 }
  let pipe: PagedShadowComputePipe | undefined
  let held: { buffer: GPUBuffer; group: GPUBindGroup; rows: number; stats: GPUBuffer } | undefined
  /** The ring of the one readback an accumulation ends with; the tag of a take is the CSV's receiver. */
  const readback = createReadbackRing<(csv: string) => void>(
    device,
    { label: 'pagedShadow.engine.accumulatedStatsReadback', bytes: 4, count: 1 },
    (mapped, _staging, emit) => emit(pagedShadowStatsCsv(new Uint32Array(mapped))),
  )
  /** The row buffer and its group over `stats`, made at the first frame of an accumulation. */
  const hold = (stats: GPUBuffer) => {
    if (held?.stats === stats) return held
    if (held) retire(device, held.buffer)
    const buffer = device.createBuffer({
      label: 'pagedShadow.engine.accumulatedStats',
      size: 4 * (1 + PAGED_SHADOW_STATS_WORDS * PAGED_SHADOW_ACCUMULATE_MAX_FRAMES),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    })
    pipe ??= pagedShadowComputePipe(device, PASS_LABEL, ACCUMULATE_WGSL, ENTRY, GROUPS)
    const group = pagedShadowBufferGroup(device, pipe.groups[0], [stats, buffer])
    return (held = { buffer, group, rows: 0, stats })
  }
  return {
    /**
     * Records the frame's step under `setting` into `encoder`: the copy of `stats` into the next row, or,
     * the frame the accumulation ends, the copy of its rows to a buffer `afterSubmit` reads; `emit`
     * gets the CSV then.
     */
    encode(
      encoder: GPUCommandEncoder,
      stats: GPUBuffer,
      setting: number,
      emit: (csv: string) => void,
    ) {
      const step = accumulateStep(progress, setting, !!held)
      if (step === 'idle') return
      if (step === 'copy') {
        const rows = hold(stats)
        const compute = pipe!.pipeline
        if (!compute || rows.rows >= PAGED_SHADOW_ACCUMULATE_MAX_FRAMES) return
        const pass = encoder.beginComputePass({ label: PASS_LABEL })
        pass.setPipeline(compute)
        pass.setBindGroup(0, rows.group)
        pass.dispatchWorkgroups(1)
        pass.end()
        rows.rows++
        return
      }
      const { buffer, rows } = held!
      const bytes = 4 * (1 + PAGED_SHADOW_STATS_WORDS * rows)
      const staging = readback.take(emit, bytes)
      if (!staging) return // the ring is busy: the rows are kept, the next frame finishes
      encoder.copyBufferToBuffer(buffer, 0, staging, 0, bytes)
      retire(device, buffer)
      held = undefined
    },
    /** After the frame's submit: maps the rows the accumulation finished with, which hand out their CSV. */
    afterSubmit: () => readback.submitted(),
    destroy() {
      held?.buffer.destroy()
      held = undefined
      readback.destroy()
    },
  }
}

/** The accumulation of a set (`createStatsAccumulator`). */
export type PagedShadowStatsAccumulator = ReturnType<typeof createStatsAccumulator>
