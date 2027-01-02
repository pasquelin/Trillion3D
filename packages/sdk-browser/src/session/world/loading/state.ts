import { createListeners, type Listeners } from '../../../../../sdk-core/src/runtime/listeners.ts'
import type { JobProgress } from '../../../../../sdk-core/src/runtime/jobs/jobs.ts'
import {
  HELD_EMPTY_VERDICTS,
  type FrameMetrics,
  type FrameVerdict,
} from '../../../../../sdk-core/src/contracts/metrics.ts'
import type { EngineError } from '../../../../../sdk-core/src/contracts/cache.ts'
import {
  LOADING_WORDS,
  stepOfNote,
  waitingFor,
  type NotedStep,
  type WorldLoadingStep,
} from './steps.ts'
import {
  advanceProgress,
  modelsEnded,
  progressAtStart,
  type OpeningNow,
  type OpeningProgress,
} from './progress.ts'
import { link } from '../../../geometry/cluster/connectivity.ts'
import { pageHidden } from '../pageLeave.ts'

/** The run-time fields the first view's traces reached while under way, which no image waits for,
 *  and those of them built
 *  (`Engine.firstImageFields`). */
export type FirstImageFields = { readonly built: number; readonly waited: number }

/** A fault that stopped the world's opening: its code and its words. */
export interface WorldLoadingFault {
  /** The code of the engine's error that stopped it (`EngineError`). */
  readonly code: string
  /** The words of that error. */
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
  /** The share of the world's whole opening done, 0 to 1: naught at its creation, one at its first
   *  image shown and from then on (a later load, a session opening again), never one before. Built
   *  from the work its steps count — the models' bytes, the meshes, the pages, the fields — and a
   *  fixed share for each step that counts nothing, added only once it ends; never by the time
   *  waited, and never going back. One for a world that draws nothing; a world closed keeps it. */
  readonly progress: number
  /** Something is under way a person waits for: the opening, a load begun after it, or a session
   *  opening again after the first image (a device lost, an option that reopens it); not the image
   *  of a world its page told not to draw (`world.drawing`), once its session is open. */
  readonly waiting: boolean
  /** The world's first image is still to come: its device, its models, its session's opening,
   *  the pages of its first view, that image itself. */
  readonly opening: boolean
  /** The fault that stopped the opening, `null` none. */
  readonly fault: WorldLoadingFault | null
}

/** The verdicts of a main image put on the canvas, or held there still — the engine's own first
 *  image (`frame/loop/firstImage.ts`, `followFirstImage`) is the first main image neither withheld,
 *  nor held empty, nor asked and not drawn, nor drawn for a slot it is not on the canvas at yet
 *  (`drawnOwed`: it may be dropped before it, its present told by a later frame, `owedShown`),
 *  whatever is still streaming. A frame with none is an engine's that does not hold its frames:
 *  every image it draws is shown. */
const shown = (verdict: FrameVerdict | null | undefined) =>
  !verdict ||
  (verdict !== 'withheld' &&
    verdict !== 'notDrawn' &&
    verdict !== 'drawnOwed' &&
    !HELD_EMPTY_VERDICTS.has(verdict))

/** How often at most, ms, the run-time fields the first view reached are read
 *  (`LoadingInputs.fields`): a person's pace, never each frame — their read walks the world's roots. */
const FIELDS_READ_MS = 250

/** The run-time fields the first view reached, as last read: those built since the first read
 *  and those in all, each forward only, whether a person is told them, and when they were read. */
type FieldsHeld = { completed: number; total: number; told: boolean; at: number }

/** What the world's loading holds to say where it stands. */
type Held = {
  device: boolean
  noted: NotedStep | null
  framed: boolean
  pages: { completed: number; total: number } | null
  fields: FieldsHeld
  /** The world's first image was shown. */
  shown: boolean
  /** A session's image is awaited: the world's first, or that of a session opening again. */
  awaited: boolean
  fault: WorldLoadingFault | null
  closed: boolean
  /** The model loads in flight, each with its bytes as last told. */
  loads: Set<{ completed: number; total: number }>
  /** The bytes of the loads since one began with none in flight: those of a load ended stay
   *  counted, whole, so both only move forward until the last ends. */
  models: { completed: number; total: number }
  /** The share of the opening done, forward only (`progress.ts`). */
  progress: OpeningProgress
}

const fieldsUnread = (): FieldsHeld => ({ completed: 0, total: 0, told: false, at: -Infinity })

/** The image awaited is one the page withholds: its session open — its opening done (`ready`,
 *  noted `image`) or a frame drawn —, the world told not to draw (`world.drawing`), so no image is
 *  under way till it draws again. Its drawing is read last: never while the world is being made. */
const imageWithheld = (held: Held, drawing: () => boolean) =>
  (held.framed || held.noted?.step === 'image') && !drawing()

const IDLE: WorldLoading = Object.freeze({
  step: null,
  words: '',
  completed: null,
  total: null,
  progress: 1,
  waiting: false,
  opening: false,
  fault: null,
})

/** The models in flight as one step: the bytes of every load since the first of them began,
 *  those ended counted whole (`Held.models`); no count until one says its bytes. */
function modelsStep({ models: { completed, total } }: Held): NotedStep {
  return total > 0
    ? { step: 'models', completed, total }
    : { step: 'models', completed: null, total: null }
}

/** The step the opening waits in, in the order it waits: the device, the models, the world's and
 *  its session's opening as they note it, the first view's pages, the run-time fields its first
 *  image waits for, the first image. */
function openingStep(held: Held): NotedStep {
  if (!held.device) return { step: 'device', completed: null, total: null }
  if (held.loads.size) return modelsStep(held)
  if (!held.framed) return held.noted ?? { step: 'opening', completed: null, total: null }
  return framedStep(held)
}

/** The step an image awaited waits in once a frame is drawn: the first view's pages, the run-time
 *  fields its traces reached (said, never waited for), the image itself. */
function framedStep({ pages, fields }: Held): NotedStep {
  if (pages) return { step: 'pages', ...pages }
  if (fields.told) return { step: 'fields', completed: fields.completed, total: fields.total }
  return { step: 'image', completed: null, total: null }
}

/** The step of the session's opening under way, past the device, the models and the meshes — its
 *  noted steps, then its frames' pages, fields and image —; `null` before its first. */
function sessionStep(held: Held): NotedStep | null {
  if (!held.framed) return held.noted && held.noted.step !== 'meshes' ? held.noted : null
  return framedStep(held)
}

/** What the opening stands at now (`OpeningNow`), read off what the world holds. */
const openingNow = (held: Held): OpeningNow => ({
  device: held.device,
  models: held.models.total > 0 ? held.models : null,
  loading: held.loads.size > 0,
  meshes: held.noted?.step === 'meshes' ? held.noted : null,
  session: sessionStep(held),
})

/**
 * The run-time fields the session's first image has waited for, and those of them built, read
 * (`read`, `Engine.firstImageFields`) once a `FIELDS_READ_MS` at most: the session counts them, each
 * forward only — a field that leaves the traces' reach never counts built till it is —, and a
 * session that opens anew counts from naught (`noteStep`). Told while some is waited for, and once
 * more as the last is built, then no more.
 */
function readFields(fields: FieldsHeld, read: () => FirstImageFields, at: number) {
  if (at - fields.at < FIELDS_READ_MS) return
  fields.at = at
  const { built, waited } = read()
  fields.told = waited > built || built > fields.completed
  fields.completed = built
  fields.total = waited
}

/** Nothing waited for, the first image still to come: withheld by the page (`imageWithheld`). */
const WITHHELD: WorldLoading = Object.freeze({ ...IDLE, opening: true })

/** The step of a wait on the network: a read the world needs waits at a gate (`link.waits`). */
const NETWORK: NotedStep = { step: 'network', completed: null, total: null }

/** The step of an image awaited on a hidden page, which opens no session and draws nothing
 *  (`../pageLeave.ts`): it waits for the page to be shown. */
const HIDDEN: NotedStep = { step: 'hidden', completed: null, total: null }

/** Where the world stands (`WorldLoading`), read off what it holds and whether it draws: an image
 *  awaited on a hidden page waits for the page to be shown; else, while something is waited for and
 *  a read waits on the network, the host it waits on. */
function standing(held: Held, drawing: () => boolean): WorldLoading {
  const progress = held.shown ? 1 : held.progress.done
  if (held.closed) return { ...IDLE, progress }
  if (held.fault) return { ...IDLE, progress, fault: held.fault }
  const awaited = held.awaited && !imageWithheld(held, drawing)
  if (!awaited && !held.loads.size) return held.shown ? IDLE : { ...WITHHELD, progress }
  const hidden = awaited && pageHidden()
  const host = hidden ? undefined : link.waits()
  const { step, completed, total } = hidden
    ? HIDDEN
    : host
      ? NETWORK
      : awaited
        ? openingStep(held)
        : modelsStep(held)
  const words = host ? waitingFor(host) : LOADING_WORDS[step]
  const opening = !held.shown
  return { step, words, completed, total, progress, waiting: true, opening, fault: null }
}

const same = (a: WorldLoading, b: WorldLoading) =>
  a.step === b.step &&
  a.words === b.words &&
  a.completed === b.completed &&
  a.total === b.total &&
  a.progress === b.progress &&
  a.waiting === b.waiting &&
  a.opening === b.opening &&
  a.fault === b.fault

const sayListenerThrew = (error: unknown) =>
  console.error('[trillion3d] A loading listener threw', error)

/** What a world's loading is made with: whether it draws — a headless world's first image never
 *  comes, and nothing of it is waited for —, whether it draws its frames now (`world.drawing`,
 *  `drawingChanged`; drawn by default), its frames' hooks, heard until that image, the
 *  run-time fields that image waited for and those built (`Engine.firstImageFields`), read from those
 *  frames at a person's pace, and the clock that paces them, ms. */
type LoadingInputs = {
  draws: boolean
  drawing?: () => boolean
  onFrame?: (hook: (frame: { metrics: FrameMetrics }) => void) => () => void
  fields?: () => FirstImageFields
  now?: () => number
}

/** A world's loading as its steps share it, made once with it (`createWorldLoading`): what it
 *  holds, the fields and the clock its frames read, and how it tells a change, hears its frames
 *  and stops hearing them. */
type Life = {
  held: Held
  fields?: () => FirstImageFields
  clock: () => number
  changed(): void
  hear(): void
  deaf(): void
}

/** What a world's loading holds as it is made: a world that draws awaits its device and its image. */
const heldAtStart = (draws: boolean): Held => ({
  ...{ device: !draws, noted: null, framed: false, pages: null, shown: !draws, awaited: draws },
  ...{ fault: null, closed: false, loads: new Set(), models: { completed: 0, total: 0 } },
  ...{ fields: fieldsUnread(), progress: progressAtStart() },
})

/** A frame drawn: its session opened, so no fault stands; the image awaited shown at the engine's
 *  own first image, whatever still streams — its frames unheard from then. */
function seeFrame(life: Life, metrics: FrameMetrics) {
  const { held } = life
  held.fault = null
  if (held.awaited) {
    held.framed = true
    const verdict = metrics.frameVerdict
    // An image drawn for its slot is shown at the frame that tells it put on the canvas.
    if (shown(verdict) || typeof metrics.owedShown === 'number') {
      held.shown = true
      held.awaited = false
      held.pages = null
    } else {
      // An image withheld, or one asked and not drawn as the root cover loads, still loads its pages.
      const flying =
        verdict === 'withheld' || verdict === 'notDrawn' ? (metrics.pagesLoading ?? 0) : 0
      held.pages =
        flying > 0 ? { completed: metrics.pageLoads, total: metrics.pageLoads + flying } : null
      // Read past the pages alone, which the image waits for first.
      if (life.fields && !held.pages) readFields(held.fields, life.fields, life.clock())
    }
  }
  if (!held.awaited) life.deaf()
  life.changed()
}

/** A model load begins: what hears its progress, and its end. */
function startLoad({ held, changed }: Life) {
  const load = { completed: 0, total: 0 },
    { models } = held
  held.loads.add(load)
  changed()
  return {
    progress({ phase, completed, total }: JobProgress) {
      if (phase !== 'bytes' || completed === undefined || total === undefined) return
      if (!held.loads.has(load)) return
      const done = Math.max(load.completed, completed),
        all = Math.max(load.total, total, done)
      models.completed += done - load.completed
      models.total += all - load.total
      ;[load.completed, load.total] = [done, all]
      changed()
    },
    ended() {
      if (!held.loads.delete(load)) return
      // Ended, its bytes are all done; the counts start again once none is in flight.
      models.completed += load.total - load.completed
      if (!held.loads.size) {
        modelsEnded(held.progress)
        models.completed = models.total = 0
      }
      changed()
    },
  }
}

/** A session opens again after the world's image: its image awaited, its frames heard till then. */
function reopen(life: Life) {
  const { held } = life
  held.awaited = true
  held.framed = false
  held.pages = null
  life.hear()
}

/**
 * A step the world's or its session's opening notes (`openWatch.ts`): a step said never goes back
 * to the meshes once a later one was; a new opening takes the fault away, but for one of the
 * device, which only its grant ends. After the image, a session opening again (`opening`) is a wait
 * of its own, its steps said till its image is shown; any other note is past.
 */
function noteStep(life: Life, phase: string, message: string, context?: Record<string, unknown>) {
  const { held } = life
  const step = stepOfNote(phase, message, context)
  if (!step || held.closed) return
  if (step.step === 'opening') {
    // A session opens: what it waits for is its own — before the world's image as after it.
    if (!held.awaited) reopen(life)
    held.framed = false
    held.pages = null
    held.fields = fieldsUnread()
  } else if (!held.awaited) return
  if (step.step === 'meshes' && held.noted && held.noted.step !== 'meshes') return
  held.noted = step
  if (held.device) held.fault = null
  life.changed()
}

/** The world's opening failed: said by its code and words, till a new opening or a frame drawn
 *  takes it away — its frames heard meanwhile. */
function sayFault(life: Life, error: Pick<EngineError, 'code' | 'message'>) {
  if (life.held.closed) return
  life.held.fault = Object.freeze({ code: String(error.code), message: error.message })
  life.hear()
  life.changed()
}

/** The life of a world's loading (`Life`) over what it holds (`held`, `heldAtStart`), where it
 *  stands as last told (`read`), and what hears its `drawing` changed (`drawingChanged`): a change
 *  told to its `listeners` only when where it stands changed — whether the world draws read at each
 *  (`imageWithheld`) —, its frames heard from now on where it draws. */
function livedLoading(
  listeners: Listeners<[state: WorldLoading]>,
  {
    draws,
    drawing = () => true,
    onFrame,
    fields,
    now: clock = () => performance.now(),
  }: LoadingInputs,
) {
  const held = heldAtStart(draws)
  let now = Object.freeze(standing(held, drawing)),
    unhear: (() => void) | null = null
  const framed = ({ metrics }: { metrics: FrameMetrics }) => seeFrame(life, metrics)
  const life: Life = {
    ...{ held, fields, clock },
    changed() {
      // The opening's share moves forward first, with what the world holds now, whatever is said.
      if (!held.shown && !held.closed) advanceProgress(held.progress, openingNow(held))
      const next = standing(held, drawing)
      if (same(next, now)) return
      now = Object.freeze(next)
      listeners.tell(sayListenerThrew, now)
    },
    hear() {
      if (!unhear && draws && onFrame) unhear = onFrame(framed)
    },
    deaf() {
      unhear?.()
      unhear = null
    },
  }
  if (draws) life.hear()
  /** Drawn again, its image is awaited afresh: what its frames before counted is not said again. */
  const drawingChanged = () => {
    if (drawing()) {
      held.pages = null
      held.fields = fieldsUnread()
    }
    life.changed()
  }
  return { held, life, read: () => now, drawingChanged }
}

/**
 * A world's loading: one truth of what a person waits for, kept from what the engine already
 * knows — its device granted, each model load and its progress (`loader.ts`), each step its
 * world's and its session's opening notes (`../../openWatch.ts`), each frame's verdict and pages in
 * flight until the image awaited is shown, the run-time fields that image waits for, read from
 * those frames at a person's pace (`readFields`), a failed opening (`handles.ts`) —, told to its
 * listeners at each change (`world.onLoading`). Its frames are heard only while an image is awaited
 * — the first, or that of a session opening again (`noted`, `opening`) — or while a fault stands,
 * which a frame drawn takes away: none once the image is shown, so a frame then costs nothing.
 * Closed with its world, it tells it stands idle and holds nothing more.
 */
export function createWorldLoading(inputs: LoadingInputs) {
  const listeners = createListeners<[state: WorldLoading]>()
  const { held, life, read, drawingChanged } = livedLoading(listeners, inputs)
  // A read that starts or ends waiting on the network changes what is waited for, as does the
  // page hidden or shown.
  const unlink = link.listen(() => life.changed())
  const visibility = () => life.changed()
  globalThis.document?.addEventListener('visibilitychange', visibility)
  return {
    /** Where the world stands now (`WorldLoading`). */
    read,
    /** Hears each change; returns its remover. */
    listen: (hook: (state: WorldLoading) => void) => listeners.subscribe(hook),
    /** The world holds its device. */
    granted() {
      held.device = true
      life.changed()
    },
    /** A model load begins: what hears its progress, and its end (`startLoad`). */
    started: () => startLoad(life),
    /** A step the world's or its session's opening notes (`noteStep`). */
    noted: (phase: string, message: string, context?: Record<string, unknown>) =>
      noteStep(life, phase, message, context),
    /** The world's `drawing` was written: the image it awaits is under way again, its frames'
     *  counts from naught, or withheld (`imageWithheld`). */
    drawingChanged,
    /** The world's opening failed (`handles.ts`, `failed`; `sayFault`). */
    failed: (error: Pick<EngineError, 'code' | 'message'>) => sayFault(life, error),
    /** The world is disposed: its listeners told it stands idle, then let go, its frames unheard. */
    close() {
      held.closed = true
      unlink()
      globalThis.document?.removeEventListener('visibilitychange', visibility)
      life.deaf()
      life.changed()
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

/** Settles once the world's first image is shown (`WorldLoading.opening` over, no fault standing):
 *  at once where it was; never for a world closed before it. */
export function whenFirstImageShown(loading: WorldLoadingState): Promise<void> {
  const shown = ({ opening, fault }: WorldLoading) => !opening && !fault && !loading.closed
  if (shown(loading.read())) return Promise.resolve()
  return new Promise((resolve) => {
    const unhear = loading.listen((state) => {
      if (!shown(state)) return
      unhear()
      resolve()
    })
  })
}

/**
 * The words of the engine's loading indicator in a page's language: by step id
 * (`LOADING_WORDS`), and `fault` (`{message} ({code})`); English for a word left out.
 * @property device - The words for asking for the graphics device.
 * @property models - The words for loading the models.
 * @property meshes - The words for preparing the meshes.
 * @property opening - The words for opening the view.
 * @property cache - The words for reading the cache.
 * @property scene - The words for reading the scene.
 * @property pages - The words for loading the pages of the view.
 * @property fields - The words for building the distance fields of the meshes.
 * @property textures - The words for preparing the textures.
 * @property blendResources - The words for preparing the see-through surfaces.
 * @property visibilityPrograms - The words for compiling the visibility programs.
 * @property transparentCompaction - The words for preparing the see-through layers.
 * @property lightingPrograms - The words for compiling the lighting programs.
 * @property directLights - The words for preparing the lights.
 * @property shadowPipelines - The words for compiling the shadow programs.
 * @property globalPasses - The words for compiling the light passes.
 * @property gpuCut - The words for cutting the geometry for the view.
 * @property coverageBootstrap - The words for preparing the first cut.
 * @property firstImagePrograms - The words for compiling the programs of the first image.
 * @property image - The words for drawing the first image.
 * @property network - The words for waiting for the network.
 * @property hidden - The words for waiting for the page to be shown.
 * @property fault - The words of a fault, `{message}` and `{code}` filled in.
 */
export type LoadingWords = Partial<Record<WorldLoadingStep | 'fault', string>>

/** The engine's loading indicator over the world's canvas, as a page asks it at its creation:
 *  `false` none — a page that draws its own from `world.loading` —, else its words
 *  (`LoadingWords`), which win key by key over those the page gave every world
 *  (`setLoadingWords`), English for a word neither gives. */
export type LoadingIndicatorOptions =
  | boolean
  | {
      words?: LoadingWords
    }
