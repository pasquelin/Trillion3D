import { clockOf, fill, put, setAttr, setTitle } from './dom.ts'
import type { PanelWords } from './panelWords.ts'
import {
  controlField,
  faceOf,
  makeAction,
  makeSelect,
  showChoices,
  type Choice,
  type Face,
} from './pick.ts'
import {
  DEFAULT_DEFINITION,
  DEFINITIONS,
  type CaptureRun,
  type Definition,
  type SnapRun,
} from './capture.ts'
import type { CaptureCut } from './captureCadence.ts'
import { LOAD_WAIT_MS } from './captureWatch.ts'
import { RECORD_MOST } from './record.ts'
import { SERIES_MOST, type SeriesOptions } from './series.ts'
import { ABANDONED } from '../../../../../sdk-core/src/runtime/abandoned.ts'

/** The icons of the capture's buttons, drawn as text (`︎`: never as an emoji). */
const CAMERA = '\u{1F4F7}︎',
  RECORD = '⏺︎'

/** The times between two pictures of a series a viewer may choose, s, and the default; `0` every
 *  image, recorded as a video (`record.ts`). */
const SERIES_EVERY_S = [0, 0.1, 0.25, 0.5, 1, 2],
  SERIES_EVERY_DEFAULT = 0.5
/** How long a series may run, s, and the default; `0` until it is stopped. */
const SERIES_FOR_S = [2, 5, 10, 30, 0],
  SERIES_FOR_DEFAULT = 5

/** The capture's rows of the panel's actions: the snap's and the series' buttons beside the
 *  definition their pictures are taken at (`control.capture`), then the series' cadence and
 *  length (`control.seriesRow`). */
export interface CaptureRows {
  line: HTMLElement
  snap: HTMLButtonElement
  series: HTMLButtonElement
  definition: HTMLSelectElement
  seriesLine: HTMLElement
  every: HTMLSelectElement
  for: HTMLSelectElement
}

/** A select of `values` in their order, `chosen` chosen, each said by `say`: its text and hint. */
function makeValues<T extends number | string>(
  hint: string,
  values: readonly T[],
  chosen: T,
  say: (value: T) => readonly [text: string, hint: string],
) {
  const select = makeSelect(hint)
  const choices = values.map((value): Choice => {
    const [text, title] = say(value)
    return [String(value), text, false, title]
  })
  showChoices(select, choices, String(chosen))
  return select
}

/** The snap's face at rest: its icon and word. */
const snapFace = (words: PanelWords): Face => faceOf(words, 'snap', CAMERA)

/** What a face of a load says: the time waited, and how long a capture waits at most, s. */
const loadFace = (sinceMs: number) => ({ time: clockOf(sinceMs), s: LOAD_WAIT_MS / 1000 })

/** The series' face at rest: its icon and word, its hint the most it keeps filled in. */
const seriesFace = (words: PanelWords): Face => {
  const face = faceOf(words, 'series', RECORD)
  return { ...face, title: fill(face.title, { most: SERIES_MOST, frames: RECORD_MOST }) }
}

/** Makes the capture's rows, the default definition, cadence and length chosen. */
export function buildCapture(words: PanelWords): CaptureRows {
  const { word, labelOf } = words
  const snap = makeAction(words, 'snap', snapFace(words)),
    series = makeAction(words, 'series', seriesFace(words))
  /** A word's label and hint, filled with `values`. */
  const said = (key: string, values: Readonly<Record<string, number>> = {}) =>
    [fill(labelOf(key), values), fill(word(key, 'hint'), values)] as const
  const definition = makeValues(
    word('control.definition', 'hint'),
    DEFINITIONS,
    DEFAULT_DEFINITION,
    (one) => (one === 'native' ? said('definition.native') : [`${one}p`, '']),
  )
  const every = makeValues(
    word('control.seriesEvery', 'hint'),
    SERIES_EVERY_S,
    SERIES_EVERY_DEFAULT,
    (s) => (s ? said('series.every', { s }) : said('series.everyImage')),
  )
  const length = makeValues(
    word('control.seriesFor', 'hint'),
    SERIES_FOR_S,
    SERIES_FOR_DEFAULT,
    (s) => (s ? said('series.for', { s }) : said('series.untilStopped')),
  )
  return {
    line: controlField(words, 'capture', snap, series, definition),
    snap,
    series,
    definition,
    seriesLine: controlField(words, 'seriesRow', every, length),
    every,
    for: length,
  }
}

/** The definition chosen. */
const chosenDefinition = ({ definition }: CaptureRows): Definition =>
  definition.value === 'native' ? 'native' : (Number(definition.value) as Definition)

/** The series chosen. */
const chosenSeries = (rows: CaptureRows): SeriesOptions => ({
  definition: chosenDefinition(rows),
  everyMs: Number(rows.every.value) * 1000,
  forMs: Number(rows.for.value) * 1000 || null,
})

/** What the capture's rows run: a snap run as `run` says (`SnapRun`), and a series run as `run`
 *  says (`CaptureRun`), which answers where it was cut short (`null`: it was not). */
export interface CaptureActions {
  snap(definition: Definition, run: SnapRun): Promise<void>
  series(options: SeriesOptions, run: CaptureRun): Promise<CaptureCut | null>
}

/** What the capture's rows tell the panel: a capture started (what was said of the last one no
 *  longer stands), a failure, and a series cut short (saved all the same). */
export interface CaptureSaid {
  started(): void
  failed(error: unknown): void
  cut(cut: CaptureCut): void
}

/** Whether `button` is pressed: its work runs. */
const pressed = (button: HTMLButtonElement) => button.getAttribute('aria-pressed') === 'true'

/** `button` pressed while `work` runs — none run twice at once —, a failure handed to `failed`. */
function whilePressed(
  button: HTMLButtonElement,
  work: () => Promise<void>,
  failed: (error: unknown) => void,
) {
  button.setAttribute('aria-pressed', 'true')
  work()
    .catch(failed)
    .finally(() => button.setAttribute('aria-pressed', 'false'))
}

/**
 * The capture's rows bound to `actions`: the snap's button takes one at the definition chosen
 * (`bindSnap`); the series' starts one at the cadence and length chosen (`bindSeries`). Each button
 * pressed while it runs; a failure said (`said.failed`), but a snap or a series the viewer stopped
 * before its first image (an `AbortError`). What it returns stops a snap or a series running (the
 * panel unmounted): a series' zip saved all the same, nothing more said.
 */
export function bindCapture(
  rows: CaptureRows,
  words: PanelWords,
  actions: CaptureActions,
  said: CaptureSaid,
) {
  let gone = false
  const told: CaptureSaid = {
    started: () => void (gone || said.started()),
    failed(error) {
      if (!gone && (error as { name?: string } | null)?.name !== 'AbortError') said.failed(error)
    },
    cut: (cut) => void (gone || said.cut(cut)),
  }
  const stops = [bindSnap(rows, words, actions, told), bindSeries(rows, words, actions, told)]
  return () => ((gone = true), stops.forEach((stop) => stop()))
}

/** The faces `button` wears, `rest` its face at rest, `name` its name: `face` puts on the one the
 *  word `key` says, filled with `values` — its text and title, its name then what it says unless at
 *  rest, a press doing nothing while `busy` (`aria-disabled`) —; nothing written once `unbind` was
 *  called (the panel went). */
function facesOf(button: HTMLButtonElement, words: PanelWords, rest: Face, name: string) {
  const { word, labelOf } = words
  let unbound = false
  const wear = (text: string, title: string, busy = false) => {
    if (unbound) return
    put(button, text)
    setTitle(button, title)
    setAttr(button, 'aria-label', text === rest.text ? name : `${name}: ${text}`)
    setAttr(button, 'aria-disabled', String(busy))
  }
  const face = (key: string, values: Readonly<Record<string, string | number>>, busy = false) =>
    wear(fill(labelOf(key), values), fill(word(key, 'hint'), values), busy)
  return {
    face,
    rest: () => wear(rest.text, rest.title),
    unbind: () => void (unbound = true),
  }
}

/** The runs `faces`' button starts (`start`: its signal), the one under way kept until its images
 *  ended or it settled: `abort` stops it — `false` where none runs —, `ended` puts on the face the
 *  word `key` says, a press doing nothing, `run` wears the face at rest once `work` settled, and
 *  `stop` stops the one under way, nothing more written (the panel went). */
function runsOf(faces: ReturnType<typeof facesOf>) {
  let stopping: AbortController | null = null
  return {
    start: () => (stopping = new AbortController()).signal,
    abort() {
      if (!stopping) return false
      stopping.abort(ABANDONED)
      return true
    },
    ended(key: string, values: Readonly<Record<string, string | number>>) {
      stopping = null
      faces.face(key, values, true)
    },
    run: <T>(work: Promise<T>) =>
      work.finally(() => {
        stopping = null
        faces.rest()
      }),
    stop() {
      faces.unbind()
      stopping?.abort(ABANDONED)
    },
  }
}

/**
 * The snap's button bound to `actions.snap`: pressed, a snap at the definition chosen starts, its
 * face saying so at once (`snap.running`); while a load withholds the view's images its face says
 * how long the snap waited (`snap.loading`), and pressed then — only then: a double click keeps the
 * snap — it stops the snap; once its image is taken its face says the zip is being made
 * (`snap.saving`), a press doing nothing (`aria-disabled`); at the end it wears its face at rest
 * again. What it returns stops a snap running.
 */
function bindSnap(
  rows: CaptureRows,
  words: PanelWords,
  actions: CaptureActions,
  told: CaptureSaid,
) {
  const button = rows.snap,
    faces = facesOf(button, words, snapFace(words), words.labelOf('control.snap')),
    runs = runsOf(faces)
  // What a press stops: the snap, while its face tells a load.
  let loads = false
  const loading = (sinceMs: number) => {
    loads = true
    faces.face('snap.loading', loadFace(sinceMs))
  }
  const ended = () => runs.ended('snap.saving', {})
  button.addEventListener('click', () => {
    if (loads && runs.abort()) return
    if (pressed(button)) return
    const signal = runs.start()
    loads = false
    told.started()
    faces.face('snap.running', {})
    whilePressed(
      button,
      () => runs.run(actions.snap(chosenDefinition(rows), { signal, loading, ended })),
      told.failed,
    )
  })
  return runs.stop
}

/**
 * The series' button bound to `actions.series`: pressed, a series starts, its face counting the
 * pictures and the time since the first (`series.running`), and pressed again stops it — its zip is
 * made of what it took; once its images ended its face says the zip is being made
 * (`series.saving`), a press doing nothing (`aria-disabled`); its name says what its face says;
 * at the end it wears its face at rest again. What it returns stops a series running.
 */
function bindSeries(
  rows: CaptureRows,
  words: PanelWords,
  actions: CaptureActions,
  told: CaptureSaid,
) {
  const button = rows.series,
    faces = facesOf(button, words, seriesFace(words), words.labelOf('control.series')),
    { face } = faces,
    runs = runsOf(faces)
  const running = (n: number, sinceMs: number) =>
    face('series.running', { n, time: clockOf(sinceMs) })
  const loading = (sinceMs: number) => face('series.loading', loadFace(sinceMs))
  button.addEventListener('click', () => {
    if (runs.abort()) return
    if (pressed(button)) return // Its images ended: its zip is being made.
    const signal = runs.start()
    told.started()
    let count = 0
    const ended = () => runs.ended('series.saving', { n: count })
    const progress = (n: number, sinceMs: number) => ((count = n), running(n, sinceMs))
    running(0, 0)
    whilePressed(
      button,
      async () => {
        const cut = await runs.run(
          actions.series(chosenSeries(rows), { signal, progress, loading, ended }),
        )
        if (cut) told.cut(cut)
      },
      told.failed,
    )
  })
  return runs.stop
}
