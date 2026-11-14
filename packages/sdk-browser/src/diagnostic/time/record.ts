import { createRowRing, float64Rows, type RowRing } from '../rowRing.ts'
import { ranksOf } from '../../../../math/src/sequence/ranks.ts'
import { CPU_STEP_NAMES } from './stage/cpuStepTable.ts'
import { WEBGPU_STAGES } from './stage/passDeclaration.ts'
import { createCadence, type Cadence } from './gpu/cadence.ts'
import { UNCLASSIFIED } from '../../../../sdk-core/src/diagnostic/frameTime.ts'
import { createImageClock, type ImageClock } from './imageClock.ts'

/** Frames, GPU samples and their passes the record keeps, the most recent: a reader that reads
 *  less often loses the oldest ones' details. */
const FRAMES = 512,
  SAMPLES = 512,
  PASSES = 65536
/** Pass labels the record names, the first `NAMES`: the passes past them are read as one. */
export const NAMES = 4096
/** The label the passes past `NAMES` are read as, id 0. */
const OTHER_PASSES = 'other passes'

/** The stages a GPU sample's row sums its passes into, by column: the engine's, then the
 *  unclassified. */
export const STAGE_COLUMNS = [...WEBGPU_STAGES, UNCLASSIFIED] as const
/** The column of the passes of no stage (`STAGE_COLUMNS`). */
export const UNCLASSIFIED_AT = WEBGPU_STAGES.length
/** The column of the stage of the work outside the images (`STAGE_COLUMNS`). */
export const OUTSIDE_AT = WEBGPU_STAGES.indexOf('outside')

/** The view of a GPU sample of the work outside the images (`SAMPLE_WORD.view`). */
export const OUTSIDE_VIEW = -1

/**
 * The loop's running totals of its main view's cadence (`../../frame/loop/cadenceTally.ts`), in
 * their order: the display ticks it read, the refreshes the browser gave no tick for, the ticks it
 * left out waiting for the device to run out, with the device saturated, by the pace's interval, by
 * the page's frame cap, and those it held while the refresh was measured; the frames that held
 * their submit for its slot, the time held of those timed and how many were.
 */
export const CADENCE_WORDS = [
  'ticks',
  'missedTicks',
  'drainTicks',
  'saturatedTicks',
  'paceTicks',
  'capTicks',
  'measuringTicks',
  'heldSubmits',
  'heldSubmitMs',
  'heldSubmitsTimed',
] as const

/**
 * The words of a frame's row: its session (`TimeRecord.sessions`), its main image's number (the
 * GPU sample's `frame`), the same image's number in the world and its time since the world started
 * (`ImageClock`), its round (`WebgpuTimingState.round`: the session's frame counter, which
 * every GPU sample of the frame carries and joins it by), its main view's verdict (`VERDICT`),
 * whether its bound row was filed for a profile (1) or for a reader alone (0: `FILE_ROWS`), the
 * interval from the frame before (`rafIntervalMs`), the display's refresh, the frame time the loop
 * aimed its image at (`ScaleControl.budgetMs`: the frame cap's interval or the render scale's
 * aim, the refresh where neither spans more), its main-thread time
 * (`cpuFrameMs`), the instrument's own main-thread time since the frame before and the clock
 * differences it sums, the image timer's tallies of sampled and dropped images, then what its
 * samples bring when they land: its image's GPU time, its work outside the images' and the
 * device's idle before its image at most, with the spans of the work timed taken off it
 * (`Timeline`), and the gap before it where its image was queued behind the one before, the work
 * outside the images kept in it (`untimedMs`: the device's own time beyond the timed spans,
 * `Timeline.own`); the time from its main image's
 * submit to the device's work-done answer, as it lands; the loop's cadence totals at its end
 * (`CADENCE_WORDS`), and its pace as it stood: the spacing, the delay, the share of its window's
 * frames late, its reading (the GPU's mean and high, the CPU's, the frames' mean work, the
 * device's own time beside an image, the work outside the images a frame) and whether its images go at their slot (1) and are the only
 * ones the loop draws (2). Then its bound row (`CPU_STEP`, from `BOUNDS_AT`), NaN where it filed
 * none. NaN unmeasured, every word.
 */
export const FRAME_WORD = ranksOf([
  'session',
  'frame',
  'image',
  'atMs',
  'round',
  'verdict',
  'profiled',
  'intervalMs',
  'refreshMs',
  'budgetMs',
  'cpuMs',
  'instrumentMs',
  'instrumentSteps',
  'sampledFrames',
  'droppedSamples',
  'gpuMs',
  'outsideMs',
  'idleMs',
  'idleSpans',
  'untimedMs',
  'answerMs',
  ...CADENCE_WORDS,
  'paceSpacing',
  'paceDelay',
  'paceLateShare',
  'paceGpuMean',
  'paceGpu',
  'paceCpuMean',
  'paceCpu',
  'paceWork',
  'paceUntimed',
  'paceBetween',
  'paceSlots',
])
/** Where a frame's bound row starts in its row. */
export const BOUNDS_AT = FRAME_WORD.paceSlots + 1

/** What a frame files into the record (`WebgpuTimingState.fileRows`), decided once per frame:
 *  nothing (0), its row for a reader, with its bound row for a reader, or with its bound row for a
 *  profile (`FRAME_WORD.profiled`). */
export const FILE_ROWS = { none: 0, row: 1, bounds: 2, profiled: 3 } as const

/** What a session tells the record while it lives (`TimeRecord.timers`), from its timing's
 *  preparation to its dispose: the oldest round whose GPU samples — its main image's, its views'
 *  beside it, its work outside the images' — may still be in flight (`Infinity` for none), a
 *  promise held once every sample in flight has landed, and whether its frames file their bound
 *  rows for a profile (debug mode, the stage profile, a listened channel: `FILE_ROWS.profiled`). */
type SessionTimers = { pending(): number; flush(): Promise<void>; profiled(): boolean }

/** The words of a GPU sample's row: the index of its frame's row in the frame ring (`rowAt`), its
 *  view (0 the main one, `OUTSIDE_VIEW` the work outside the images, `besideView` a view drawn
 *  beside the main one), the time its submissions cover, how many, where its passes start in the
 *  pass ring and how many, then its stages' own shares summed (`STAGE_COLUMNS`, NaN for a stage
 *  it did not run or ran with a pass unmeasured: `passTotals`). */
export const SAMPLE_WORD = ranksOf([
  'row',
  'view',
  'submittedMs',
  'submissions',
  'passFirst',
  'passCount',
])
/** Where a sample's stages start in its row. */
export const STAGES_AT = SAMPLE_WORD.passCount + 1

/** The words of a pass's row: its label's id (`TimeRecord.names`) and its own share (0 for a pass
 *  the driver skipped, NaN for one with no valid pair: `passOwnMs`). */
export const PASS_WORD = ranksOf(['name', 'ownMs'])

/**
 * The world's record of the frame's time, written only while a reader is open
 * (`world.diagnostic.time.open()`, `world.openCpuSteps()`) or the CPU bounds are profiled: with
 * none, the rings hold nothing and the frame path tests one integer (`FILE_ROWS`, decided where the
 * frame's bounds are with `timeRead`, `filing.ts`). Every session the world opens files into it: each
 * frame's row (`../../frame/render/cpuSteps.ts`), each GPU sample and its passes
 * (`fileGpuSample`, `filing.ts`, with the renderer that times them), its times joined into
 * its frame's row as it lands. The readers read them back
 * (`window.ts`); `readers` is the cadence the readers of the frame's time ask of the GPU timers.
 */
export type TimeRecord = {
  frames: RowRing<Float64Array>
  samples: RowRing<Float64Array>
  passes: RowRing<Float64Array>
  /** The pass labels by id, each label's id, and each id's stage column (`STAGE_COLUMNS`). */
  names: string[]
  ids: Map<string, number>
  stages: number[]
  /** The label and id of each pass position last seen: a sample's passes come in the same order
   *  image after image, so the label is matched before the map is asked. */
  seen: { names: string[]; ids: number[] }
  /** The sessions that filed into it: each takes the next number, its rows' `session`. */
  sessions: number
  /** The world's clock of its images: their numbers across its sessions, and its start. */
  clock: ImageClock
  /** Each session alive, by its number: a frame's row is settled, and read, once its session
   *  filed a later row or is gone, and no sample of its round or of a round before it is in
   *  flight (`./window.ts`). */
  timers: Map<number, SessionTimers>
  /** What the readers of the frame's time ask of the timers (`../gpu/cadence.ts`). */
  readers: Cadence
  /** The readers that draw a still view (`TimeOptions.drawStill`): 1 while one is open, `NEVER`
   *  with none; each session's forced draws follow it (`WebgpuTimingState.forced`). */
  drawStill: Cadence
  /** The grid every timestamp read so far lies on, ns; 0 before any. */
  quantumNs: number
  /** The instrument's own main-thread time not filed in a frame's row yet, ms, and the clock
   *  differences it sums: each errs by one clock step. */
  selfMs: number
  selfSteps: number
}

/** A world's record of the frame's time, nothing open: its rows are made at the first reader
 *  (`openRowWindow`) and given back when the last closes (`releaseRows`, `filing.ts`). */
export const createTimeRecord = (): TimeRecord => ({
  frames: createRowRing(float64Rows, BOUNDS_AT + CPU_STEP_NAMES.length, FRAMES),
  samples: createRowRing(float64Rows, STAGES_AT + STAGE_COLUMNS.length, SAMPLES),
  passes: createRowRing(float64Rows, PASS_WORD.ownMs + 1, PASSES),
  names: [OTHER_PASSES],
  ids: new Map([[OTHER_PASSES, 0]]),
  stages: [UNCLASSIFIED_AT],
  seen: { names: [], ids: [] },
  sessions: 0,
  clock: createImageClock(),
  timers: new Map(),
  readers: createCadence(),
  drawStill: createCadence(),
  quantumNs: 0,
  selfMs: 0,
  selfSteps: 0,
})
