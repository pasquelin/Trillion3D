import { createListeners } from '../../../../../sdk-core/src/runtime/listeners.ts'
import type { JobProgress } from '../../../../../sdk-core/src/runtime/jobs/jobs.ts'
import {
  HELD_EMPTY_VERDICTS,
  type FrameMetrics,
  type FrameVerdict,
} from '../../../../../sdk-core/src/contracts/metrics.ts'
import type { EngineError } from '../../../../../sdk-core/src/contracts/cache.ts'
import { LOADING_WORDS, stepOfNote, type NotedStep, type WorldLoadingStep } from './steps.ts'

/** A fault that stopped the world's opening: its code and its words. */
export interface WorldLoadingFault {
  readonly code: string
  readonly message: string
}

/**
 * What a person in front of the world waits for now (`world.loading`), a frozen snapshot a change
 * replaces: the step under way, its English words, its count where it has one, whether a person
 * waits, whether the world's first image is still to come, and the fault that stopped it.
 */
export interface WorldLoading {
  /** The step under way (`LOADING_WORDS`); `null` when nothing is waited for. */
  readonly step: WorldLoadingStep | null
  /** The step's English words; empty when nothing is waited for. */
  readonly words: string
  /** Work done of the step, where it counts any; else `null`. */
  readonly completed: number | null
  /** Work in all of the step, where it counts any; else `null`. */
  readonly total: number | null
  /** Something is under way a person waits for: the opening, or a load begun after it. */
  readonly waiting: boolean
  /** The world's first image is still to come: its device, its models, its session's opening,
   *  the pages of its first view, that image itself. */
  readonly opening: boolean
  /** The fault that stopped the opening, `null` none. */
  readonly fault: WorldLoadingFault | null
}

/** The verdicts of a main image put on the canvas, or held there still. A frame with none is an
 *  engine's that does not hold its frames: every image it draws is shown. */
const shown = (verdict: FrameVerdict | null | undefined) =>
  !verdict || (verdict !== 'withheld' && !HELD_EMPTY_VERDICTS.has(verdict))

/** How often at most, ms, the run-time fields the first image waits for are read
 *  (`LoadingInputs.fields`): a person's pace, never each frame — their read walks the world's roots. */
const FIELDS_READ_MS = 250

/** The run-time fields the first image waits for, as last read: those built since the first read
 *  and those in all, each forward only, whether a person is told them, and when they were read. */
type FieldsHeld = { completed: number; total: number; told: boolean; at: number }

/** What the world's loading holds to say where it stands. */
type Held = {
  device: boolean
  noted: NotedStep | null
  framed: boolean
  pages: { completed: number; total: number } | null
  fields: FieldsHeld
  shown: boolean
  fault: WorldLoadingFault | null
  closed: boolean
  loads: Set<{ completed: number; total: number }>
}

const IDLE: WorldLoading = Object.freeze({
  step: null,
  words: '',
  completed: null,
  total: null,
  waiting: false,
  opening: false,
  fault: null,
})

/** The models in flight as one step: their counts summed, none while any has none. */
function modelsStep(loads: Held['loads']): NotedStep {
  let completed = 0,
    total = 0
  for (const load of loads) ((completed += load.completed), (total += load.total))
  return total > 0
    ? { step: 'models', completed, total }
    : { step: 'models', completed: null, total: null }
}

/** The step the opening waits in, in the order it waits: the device, the models, the world's and
 *  its session's opening as they note it, the first view's pages, the run-time fields its first
 *  image waits for, the first image. */
function openingStep(held: Held): NotedStep {
  if (!held.device) return { step: 'device', completed: null, total: null }
  if (held.loads.size) return modelsStep(held.loads)
  if (!held.framed) return held.noted ?? { step: 'opening', completed: null, total: null }
  if (held.pages) return { step: 'pages', ...held.pages }
  const { fields } = held
  if (fields.told) return { step: 'fields', completed: fields.completed, total: fields.total }
  return { step: 'image', completed: null, total: null }
}

/**
 * The run-time fields the first image waits for read (`waits`, those under way), once a
 * `FIELDS_READ_MS` at most: a field that ends counts one built, one asked meanwhile one more in
 * all, so both only move forward, and the built reach the total once none is waited for — told
 * once so, then no more.
 */
function readFields(fields: FieldsHeld, waits: () => number, at: number) {
  if (at - fields.at < FIELDS_READ_MS) return
  fields.at = at
  const waiting = waits()
  const completed = Math.max(fields.completed, fields.total - waiting)
  fields.told = waiting > 0 || completed > fields.completed
  fields.completed = completed
  fields.total = Math.max(fields.total, completed + waiting)
}

/** Where the world stands (`WorldLoading`), read off what it holds. */
function standing(held: Held): WorldLoading {
  if (held.closed) return IDLE
  if (held.fault) return { ...IDLE, fault: held.fault }
  const opening = !held.shown
  if (!opening && !held.loads.size) return IDLE
  const { step, completed, total } = opening ? openingStep(held) : modelsStep(held.loads)
  return { step, words: LOADING_WORDS[step], completed, total, waiting: true, opening, fault: null }
}

const same = (a: WorldLoading, b: WorldLoading) =>
  a.step === b.step &&
  a.words === b.words &&
  a.completed === b.completed &&
  a.total === b.total &&
  a.waiting === b.waiting &&
  a.opening === b.opening &&
  a.fault === b.fault

const sayListenerThrew = (error: unknown) =>
  console.error('[trillion3d] A loading listener threw', error)

/** What a world's loading is made with: whether it draws — a headless world's first image never
 *  comes, and nothing of it is waited for —, its frames' hooks, heard until that image, the
 *  run-time fields under way that image waits for (`Engine.firstImageFields`), read from those
 *  frames at a person's pace, and the clock that paces them, ms. */
type LoadingInputs = {
  draws: boolean
  onFrame?: (hook: (frame: { metrics: FrameMetrics }) => void) => () => void
  fields?: () => number
  now?: () => number
}

/**
 * A world's loading: one truth of what a person waits for, kept from what the engine already
 * knows — its device granted, each model load and its progress (`loader.ts`), each step its
 * world's and its session's opening notes (`../../openWatch.ts`), each frame's verdict and pages in
 * flight until the first image shown, the run-time fields that image waits for, read from those
 * frames at a person's pace (`readFields`), a failed opening (`handles.ts`) —, told to its listeners at each change
 * (`world.onLoading`). Its frames are heard only until the first image is shown; closed with its
 * world, it tells it stands idle and holds nothing more.
 */
export function createWorldLoading({
  draws,
  onFrame,
  fields,
  now: clock = () => performance.now(),
}: LoadingInputs) {
  const held: Held = {
    ...{ device: !draws, noted: null, framed: false, pages: null, shown: !draws },
    ...{ fault: null, closed: false, loads: new Set() },
    fields: { completed: 0, total: 0, told: false, at: -Infinity },
  }
  const listeners = createListeners<[state: WorldLoading]>()
  let now = standing(held)
  const changed = () => {
    const next = standing(held)
    if (same(next, now)) return
    now = Object.freeze(next)
    listeners.tell(sayListenerThrew, now)
  }
  let unhear = () => {}
  const framed = ({ metrics }: { metrics: FrameMetrics }) => {
    held.framed = true
    held.fault = null
    const flying = metrics.pagesLoading ?? 0
    held.pages =
      flying > 0 ? { completed: metrics.pageLoads, total: metrics.pageLoads + flying } : null
    // Read past the pages alone, which the image waits for first.
    if (fields && !held.pages) readFields(held.fields, fields, clock())
    if (!held.loads.size && !held.pages && shown(metrics.frameVerdict)) {
      held.shown = true
      unhear()
    }
    changed()
  }
  if (draws && onFrame) unhear = onFrame(framed)
  return {
    /** Where the world stands now (`WorldLoading`). */
    read: () => now,
    /** Hears each change; returns its remover. */
    listen: (hook: (state: WorldLoading) => void) => listeners.subscribe(hook),
    /** The world holds its device. */
    granted() {
      held.device = true
      changed()
    },
    /** A model load begins: what hears its progress, and its end. */
    started() {
      const load = { completed: 0, total: 0 }
      held.loads.add(load)
      changed()
      return {
        progress({ phase, completed, total }: JobProgress) {
          if (phase !== 'bytes' || completed === undefined || total === undefined) return
          ;[load.completed, load.total] = [completed, total]
          changed()
        },
        ended() {
          held.loads.delete(load)
          changed()
        },
      }
    },
    /** A step the session's opening notes (`openWatch.ts`); a new opening takes the fault away. */
    noted(phase: string, message: string, context?: Record<string, unknown>) {
      const step = stepOfNote(phase, message, context)
      if (!step || held.shown) return
      held.noted = step
      held.fault = null
      changed()
    },
    /** The world's opening failed (`handles.ts`, `failed`): said by its code and words. */
    failed(error: Pick<EngineError, 'code' | 'message'>) {
      held.fault = Object.freeze({ code: String(error.code), message: error.message })
      changed()
    },
    /** The world is disposed: its listeners told it stands idle, then let go, its frames unheard. */
    close() {
      held.closed = true
      unhear()
      changed()
      listeners.clear()
    },
    /** Whether its world is closed: a listener that came late adds nothing. */
    get closed() {
      return held.closed
    },
  }
}

/** A world's loading (`createWorldLoading`). */
export type WorldLoadingState = ReturnType<typeof createWorldLoading>

/** The engine's loading indicator over the world's canvas, as a page asks it at its creation:
 *  `false` none — a page that draws its own from `world.loading` —, else its words in the page's
 *  language by step id (`LOADING_WORDS`), and `seconds` (`{seconds} s`) and `fault`
 *  (`{message} ({code})`), English for a word left out. */
export type LoadingIndicatorOptions =
  | boolean
  | {
      words?: Partial<Record<WorldLoadingStep | 'seconds' | 'fault', string>>
    }
