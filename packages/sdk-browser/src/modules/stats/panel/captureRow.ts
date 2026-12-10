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
import { DEFAULT_DEFINITION, DEFINITIONS, type CaptureRun, type Definition } from './capture.ts'
import type { CaptureCut } from './captureCadence.ts'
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

/** The series' face at rest: its icon and word, its hint the most it keeps filled in. */
const seriesFace = (words: PanelWords): Face => {
  const face = faceOf(words, 'series', RECORD)
  return { ...face, title: fill(face.title, { most: SERIES_MOST, frames: RECORD_MOST }) }
}

/** Makes the capture's rows, the default definition, cadence and length chosen. */
export function buildCapture(words: PanelWords): CaptureRows {
  const { word, labelOf } = words
  const snap = makeAction(words, 'snap', faceOf(words, 'snap', CAMERA)),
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

/** What the capture's rows run: a snap, and a series run as `run` says (`CaptureRun`), which
 *  answers where it was cut short (`null`: it was not). */
export interface CaptureActions {
  snap(definition: Definition): Promise<void>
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
 * The capture's rows bound to `actions`: the snap's button takes one at the definition chosen; the
 * series' starts one at the cadence and length chosen (`bindSeries`). Each button pressed while it
 * runs; a failure said (`said.failed`), but a series the viewer stopped before its first image (an
 * `AbortError`). What it returns stops a series running (the panel unmounted): its zip saved all
 * the same, nothing more said.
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
  rows.snap.addEventListener('click', () => {
    if (pressed(rows.snap)) return
    told.started()
    whilePressed(rows.snap, () => actions.snap(chosenDefinition(rows)), told.failed)
  })
  const stop = bindSeries(rows, words, actions, told)
  return () => ((gone = true), stop())
}

/** A running series' face (`series.running`: its pictures and the time since the first), or, before its first image, the
 *  load it waits for (`series.loading`: the view draws its images and withholds them): its text and its title. */
function progressFace(words: PanelWords, n: number, sinceMs: number, waiting?: 'load') {
  const key = waiting ? 'series.loading' : 'series.running'
  return [fill(words.labelOf(key), { n, time: clockOf(sinceMs) }), words.word(key, 'hint')] as const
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
  const { word, labelOf } = words
  const button = rows.series,
    rest = seriesFace(words),
    name = labelOf('control.series')
  let unbound = false
  // Its face, title and name — the series' word, then what its face says unless at rest —; nothing
  // written once the panel went.
  const wear = (text: string, title: string, busy = false) => {
    if (unbound) return
    put(button, text)
    setTitle(button, title)
    setAttr(button, 'aria-label', text === rest.text ? name : `${name}: ${text}`)
    setAttr(button, 'aria-disabled', String(busy))
  }
  const running = (n: number, sinceMs: number, waiting?: 'load') =>
    wear(...progressFace(words, n, sinceMs, waiting))
  let stopping: AbortController | null = null
  button.addEventListener('click', () => {
    if (stopping) return void stopping.abort(ABANDONED)
    if (pressed(button)) return // Its images ended: its zip is being made.
    const controller = (stopping = new AbortController())
    told.started()
    let count = 0
    const ended = () => {
      stopping = null
      wear(fill(labelOf('series.saving'), { n: count }), word('series.saving', 'hint'), true)
    }
    const progress = (n: number, sinceMs: number, waiting?: 'load') => (
      waiting || (count = n),
      running(n, sinceMs, waiting)
    )
    running(0, 0)
    whilePressed(
      button,
      async () => {
        const cut = await actions
          .series(chosenSeries(rows), { signal: controller.signal, progress, ended })
          .finally(() => {
            stopping = null
            wear(rest.text, rest.title)
          })
        if (cut) told.cut(cut)
      },
      told.failed,
    )
  })
  return () => {
    unbound = true
    stopping?.abort(ABANDONED)
  }
}
