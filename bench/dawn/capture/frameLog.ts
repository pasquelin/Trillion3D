// A play's frames written as they end, one JSON line each, beside the play's report: what each
// image cost on the GPU (the bench's timer, its heaviest passes; the engine's own sample when one
// lands), what it drew at, and what the engine moved that image (shadow pages granted and drawn,
// geometry pages loaded, images cut into parts). The line is written with a synchronous write once
// the frame's GPU work is read back, outside any frame's measured window, so a play the device dies
// in leaves the frames before the loss on disk. Frames in flight together (`BENCH_FED`) are written
// in order: one read back behind an older one still out is handed over (`landed`) and waits, and a
// loss writes it first (`lossLines`), then names the last lines and every image whose GPU work
// never came back.
import { closeSync, openSync, writeSync } from 'node:fs'
import type { FrameRecord } from './frameRecord.ts'
import type { EngineSample } from './imageNumbers.ts'
import { countBy } from '../../../packages/math/src/sequence/counts.ts'
import { passOwnMs } from '../../../packages/sdk-browser/src/diagnostic/time/stage/mapping.ts'
import { passKey } from '../report/summary.ts'

/** The passes a line names, the heaviest first; the others' time is added in `restMs`. */
export const LOG_PASSES = 12
/** The lines a loss prints, the last ones. */
export const LOSS_TAIL = 20

/** The engine metrics a line carries as the image read them, by the line's key. The paged shadow
 *  counters are read back a few images late (`ShadowFrameMetrics`): a line holds the count of an
 *  image some frames before its own. */
const READ = Object.entries({
  shReq: 'shadowPagedMapPagesRequested',
  shGrant: 'shadowPagedMapPagesAllocated',
  shDrawn: 'shadowPagedMapPagesRendered',
  shCached: 'shadowPagedMapPagesCached',
  shFree: 'shadowPagedMapFreePages',
  loading: 'pagesLoading',
  resident: 'residentPages',
  texBytes: 'textureBytesLastFrame',
  dynBytes: 'dynamicUploadBytes',
})
/** The engine counts kept since the session opened, a line carrying their change since the image
 *  before: geometry pages loaded, images submitted in parts and the parts. */
const CHANGED = Object.entries({
  loads: 'pageLoads',
  cuts: 'imagesCut',
  parts: 'imageCutParts',
})

const ms = (value: number) => Math.round(value * 100) / 100

/** One frame as its line says it, until its end fills it. `n`: the frame's place among the play's
 *  frames the log saw. `seg`: the segment or opening phase it belongs to, `i` its place in it, `t`
 *  the bench's clock since that segment began, s. */
export type FrameEntry = {
  n: number
  seg: string
  i: number
  t: number
  /** What its image read of the engine (`image`), none while it drew none. */
  metrics: Record<string, unknown> | null
  /** The GPU time of the image the engine last sampled (`FrameMetrics.gpuFrameMs`), as its image
   *  read it. */
  sampleGpuMs: number | null
}

/** The frame log of the child play whose report is `report` (`--child-report`), beside it. */
export const framesLogOf = (report: string) => report.replace(/\.json$/, '-frames.ndjson')

/** Where the lines go: a file, or a test's list. */
export type LineSink = { write(line: string): void; close(): void }

/** A file the lines are written to synchronously, each in the kernel's hands once written. */
export function fileSink(path: string): LineSink {
  const fd = openSync(path, 'w')
  return { write: (line) => void writeSync(fd, line), close: () => closeSync(fd) }
}

/** The engine's GPU sample as a line carries it: its image, GPU time `gpuMs` and heaviest passes
 *  by their own share (`passOwnMs`), a pass whose pair could not be read left out. */
function engineSample(sample: EngineSample, gpuMs: number | null) {
  const timed: [string, number][] = []
  for (const pass of sample.passes) {
    const own = passOwnMs(pass)
    if (own !== null) timed.push([pass.name, own])
  }
  return { img: sample.frame, gpuMs: gpuMs === null ? null : ms(gpuMs), ...heaviest(timed) }
}

/** `passes` (label, ms) by `passKey`, the heaviest `LOG_PASSES` named and the rest added; a pass
 *  of no time is named by none. */
function heaviest(passes: [label: string, ms: number][]) {
  const by = new Map<string, number>()
  for (const [label, time] of passes) countBy(by, passKey(label), time)
  const sorted = [...by].sort((a, b) => b[1] - a[1])
  const rest = sorted.slice(LOG_PASSES).reduce((sum, [, time]) => sum + time, 0)
  return {
    passes: Object.fromEntries(sorted.slice(0, LOG_PASSES).map(([name, time]) => [name, ms(time)])),
    restMs: ms(rest),
  }
}

/** The log of one play's frames, its lines handed to `sink`. A frame is opened (`open`) at the
 *  bench's clock, its image read (`image`) when the world draws it, and closed (`close`) once its
 *  GPU work is read back: its line is written then. */
export function createFrameLog(path: string, sink: LineSink = fileSink(path)) {
  let seg = 'opening',
    segAt = 0,
    inSeg = 0,
    n = 0,
    /** The image of the engine's sample the last line carried. */
    sampled = -1
  /** The counts at the last image read (`CHANGED`). */
  const before: Record<string, number> = {}
  const tail: string[] = []
  /** The frames opened whose line is not written yet, in the order they opened. */
  const unwritten = new Set<FrameEntry>()
  /** Those of them whose GPU work was read back, their numbers (`landed`). */
  const landed = new Map<FrameEntry, FrameRecord>()
  /** `entry`'s frame is over, `record` its numbers: its line, written, the engine's sample
   *  (`record.sample`) on it when no line before carried it. */
  const close = (entry: FrameEntry, record: FrameRecord) => {
    const { gpu, sample } = record
    const fresh = sample !== null && sample.frame !== sampled
    if (fresh) sampled = sample.frame
    const line = JSON.stringify({
      n: entry.n,
      seg: entry.seg,
      i: entry.i,
      t: entry.t,
      img: record.frame,
      drawn: record.drawn,
      ...(record.heldOn !== null && { heldOn: record.heldOn }),
      // The bench's timer: the union of the frame's passes, whole or not (`notWhole`, why and the
      // pass that says it).
      gpuMs: gpu ? ms(gpu.unionMs) : null,
      ...(gpu?.notWhole && { notWhole: gpu.notWhole }),
      windowMs: gpu ? ms(gpu.windowMs) : null,
      wallMs: ms(record.wallMs),
      cpuMs: ms(record.cpuMs),
      submits: record.counts.submits ?? null,
      ...(gpu && heaviest(gpu.passes.map((p): [string, number] => [p.label, p.ms]))),
      ...entry.metrics,
      ...(fresh && { engine: engineSample(sample, entry.sampleGpuMs) }),
    })
    sink.write(`${line}\n`)
    tail.push(line)
    if (tail.length > LOSS_TAIL) tail.shift()
    unwritten.delete(entry)
    landed.delete(entry)
  }
  return {
    path,
    /** The frames from now on belong to `name`, begun at the next one's clock. */
    segment(name: string) {
      seg = name
      inSeg = 0
    },
    /** A frame begins at the clock's `atMs`: its entry. */
    open(atMs: number): FrameEntry {
      if (inSeg === 0) segAt = atMs
      const entry: FrameEntry = {
        n: n++,
        seg,
        i: inSeg++,
        t: Math.round(atMs - segAt) / 1000,
        metrics: null,
        sampleGpuMs: null,
      }
      unwritten.add(entry)
      return entry
    },
    /** The world drew the image of `entry`: what the line keeps of `metrics`, the render scale its
     *  width gives on a canvas `canvasWidth` wide. */
    image(entry: FrameEntry, metrics: Record<string, unknown>, canvasWidth?: number) {
      const kept: Record<string, unknown> = {}
      const { renderWidth: w, renderHeight: h } = metrics
      if (typeof w === 'number' && typeof h === 'number') {
        kept.px = `${w}x${h}`
        if (canvasWidth) kept.scale = Math.round((w / canvasWidth) * 1000) / 1000
      }
      for (const [key, name] of READ)
        if (typeof metrics[name] === 'number') kept[key] = metrics[name]
      for (const [key, name] of CHANGED) {
        const value = metrics[name]
        if (typeof value !== 'number') continue
        if (name in before) kept[key] = value - before[name]
        before[name] = value
      }
      entry.metrics = kept
      entry.sampleGpuMs = typeof metrics.gpuFrameMs === 'number' ? metrics.gpuFrameMs : null
    },
    close,
    /** `entry`'s GPU work was read back, `record` its numbers, its line to be written in its turn
     *  (`close`): a loss before then writes it (`lossLines`). */
    landed: (entry: FrameEntry, record: FrameRecord) => void landed.set(entry, record),
    /** What a lost device prints, once the frames read back and not yet written are, in the order
     *  they opened: the log's path, its last lines, and every frame begun whose GPU work never came
     *  back, with what its image read. */
    lossLines() {
      for (const [entry, record] of [...landed].sort(([a], [b]) => a.n - b.n)) close(entry, record)
      return [
        `frame log: ${path} (one line per frame; the last ${tail.length}:)`,
        ...tail,
        ...(unwritten.size
          ? [...unwritten].map(
              (entry) =>
                `in flight when the device was lost, its GPU work never read back: ${JSON.stringify(entry)}`,
            )
          : ['no frame was in flight']),
      ]
    },
    end: () => sink.close(),
  }
}

export type FrameLog = ReturnType<typeof createFrameLog>
