// The site play's options (`sitePlay.ts`): the page, the engine it runs, the paths each pass plays,
// the display, the pictures, the locks and the machine's refusals. Read once, every flag checked
// before any build, server or browser (`Flags.refuseUnread`).
import { basename, resolve } from 'node:path'
import { parseArgs } from '../harness/flags.ts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'

/** One path of a pass: a page control pressed by its key (`press`), the page's settings given
 *  values by their keys (`set`, `settings` in order: a slider, a choice, a toggle, a colour), a
 *  drag that turns the camera a full turn in its first second (`turn`), or nothing done (`idle`);
 *  read for `seconds` from its start, or, a press's `null`, while the view moves (a camera path
 *  whose length on the clock is its frames over the frame rate). */
export interface PathStep {
  readonly name: string
  readonly kind: 'press' | 'set' | 'turn' | 'idle'
  readonly seconds: number | null
  readonly settings?: readonly (readonly [key: string, value: string])[]
}

/** The engine the page runs: the site's own built runtime, a checkout's (`dir`, its changes
 *  refused unless `dirty`), or a commit of this repository's. */
export type EngineChoice =
  | { readonly kind: 'site' }
  | { readonly kind: 'checkout'; readonly dir: string; readonly dirty: boolean }
  | { readonly kind: 'commit'; readonly ref: string }

/** Pictures of a diagnostic view during each path, by the panel's own series: one every
 *  `everyMs` for `forMs`, at `definition` (a height in pixels, or the canvas's own). */
export interface PicturesAsked {
  readonly views: readonly string[]
  readonly everyMs: number
  readonly forMs: number
  readonly definition: number | 'native'
}

export interface SitePlayOptions {
  /** The example's id: its file under `examples/` without `.html`; or, with `chart`, the engine's
   *  chart's (`bench/kit/charts/`), whose page the play builds (`chartPage.ts`). */
  readonly page: string
  readonly chart: boolean
  /** The site's checkout: its built tree (`dist/site`) is what the play serves. */
  readonly site: string
  readonly engine: EngineChoice
  readonly paths: readonly PathStep[]
  /** The drag of a `turn`, in canvas heights; `null`: the page's own camera says (`pageFacts.ts`). */
  readonly turnHeights: number | null
  readonly warmSeconds: number
  readonly passes: number
  /** Whether the page is loaded again between two passes (one load by default). */
  readonly reload: boolean
  /** Whether the panel's Details window stays open as `?workbench` opens it: the GPU is then
   *  timed on every image, the timing's own cost in the figures. Closed by default: the GPU timed
   *  one image in twelve, the cadence a viewer of the page has. */
  readonly details: boolean
  readonly display: { readonly width: number; readonly height: number; readonly dpr: number }
  readonly lang: string
  readonly pictures: PicturesAsked | null
  readonly port: number
  /** A lock file held for the play beside the bench's (`--lock`); `null`: none. */
  readonly lock: string | null
  readonly onBattery: boolean
  /** The driver's allocation above its use past which the play refuses, GB; `null`: not read. */
  readonly allocGapGb: number | null
  readonly timeoutSeconds: number
  /** Cross-origin isolation, as the site serves its pages. */
  readonly isolation: boolean
  readonly out: string
}

/** The folder of its tree the play builds a chart's page in (`chartPage.ts`), beside the built
 *  site's entries, none of which it is. */
export const CHART_FOLDER = 'engine-charts'

/** Where the play's page is served in its tree: an example's under `examples/`, a chart's under
 *  `CHART_FOLDER`. */
export const pageAddress = ({ page, chart }: Pick<SitePlayOptions, 'page' | 'chart'>) =>
  `${chart ? CHART_FOLDER : 'examples'}/${page}.html`

/** The port of the site's own session: never served by a play. */
const SITE_SESSION_PORT = 4220
/** The boss's display: the page's canvas in CSS pixels, and its pixel ratio. */
const DISPLAY = { width: 1566, height: 1054, dpr: 2 }
/** How long each kind of path is read when no length is given, seconds; a turn is read past its
 *  one second of drag. */
const DEFAULT_SECONDS = { press: 10, set: 10, turn: 2, idle: 10 } as const
/** The drag of a turn lasts this long, seconds: a turn is never read shorter. */
export const TURN_SECONDS = 1
/** Past this many GB of the driver's allocation above its use, the play refuses to open: the
 *  machine's GPU driver wedged at 28 to 34 GB after device losses; a clean machine reads about 16. */
const ALLOC_GAP_GB = 24

/** A press's length that reads the path while the view moves. */
const MOVING = 'moving'

/** A path that gives settings: `set:<key>=<value>[+<key>=<value>…][:<seconds>]`, named by its
 *  settings (`gpuLoad=64+cpuLoad=8`). */
const SET = 'set:'

/** The `set` path `one` (`SET`). */
function readSet(one: string): PathStep {
  const [name = '', seconds, ...rest] = one.slice(SET.length).split(':')
  const settings = name.split('+').map((pair) => pair.split('='))
  const wellFormed = settings.every(
    ([key, value, ...more]) =>
      !more.length && /^\w+$/.test(key ?? '') && /^[\w.#-]+$/.test(value ?? ''),
  )
  if (rest.length || !wellFormed)
    throw new Error(`--paths: "${one}" is no set:<key>=<value>[+<key>=<value>…][:<seconds>]`)
  const read = seconds === undefined ? DEFAULT_SECONDS.set : Number(seconds)
  if (!(read > 0))
    throw new Error(`--paths: ${name} is read for ${seconds} s, not a length it can take`)
  const given = settings.map(([key, value]) => [key!, value!] as const)
  return { name, kind: 'set', seconds: read, settings: given }
}

/** The paths of `--paths`: `<control>[:<seconds>|:moving]`, `set:<key>=<value>…[:<seconds>]`,
 *  `turn[:<seconds>]`, `idle[:<seconds>]`, comma separated, each name once. */
function readSteps(text: string): PathStep[] {
  const steps = text
    .split(',')
    .filter(Boolean)
    .map((one): PathStep => {
      if (one.startsWith(SET)) return readSet(one)
      const [name, seconds, ...rest] = one.split(':')
      if (rest.length || !/^\w+$/.test(name))
        throw new Error(`--paths: "${one}" is no <control>[:<seconds>|:moving]`)
      const kind = name === 'turn' || name === 'idle' ? name : 'press'
      if (seconds === MOVING && kind === 'press') return { name, kind, seconds: null }
      const read = seconds === undefined ? DEFAULT_SECONDS[kind] : Number(seconds)
      if (!(read > 0) || (kind === 'turn' && read < TURN_SECONDS))
        throw new Error(`--paths: ${name} is read for ${seconds} s, not a length it can take`)
      return { name, kind, seconds: read }
    })
  if (!steps.length) throw new Error('--paths names no path')
  const names = steps.map((step) => step.name)
  const twice = names.find((name, k) => names.indexOf(name) !== k)
  if (twice) throw new Error(`--paths: ${twice} is named twice; a pass plays each path once`)
  return steps
}

/** The example's id from `--page`: a name, a file name, or a path to the page. */
function pageId(text: string) {
  const id = basename(text).replace(/\.html$/, '')
  if (!/^[\w.-]+$/.test(id)) throw new Error(`--page: ${text} names no example page`)
  return id
}

/** The pictures of `--view <view,…>` and `--series <everyMs>,<forMs>`, asked together or not at
 *  all; `--definition` their height (720 by default, as the panel's), or `native`. */
function readPictures(views?: string, series?: string, definition = '720'): PicturesAsked | null {
  if (views === undefined && series === undefined) return null
  if (views === undefined || series === undefined)
    throw new Error('--view and --series go together: the views to picture, and how often')
  const [everyMs, forMs, ...rest] = series.split(',').map(Number)
  if (rest.length || !(everyMs > 0) || !(forMs > 0))
    throw new Error(`--series ${series}: <everyMs>,<forMs>, both above 0 (a picture, not a video)`)
  const height = definition === 'native' ? definition : Number(definition)
  if (height !== 'native' && !(Number.isInteger(height) && height > 0))
    throw new Error(`--definition ${definition}: a height in pixels, or native`)
  const names = views.split(',').filter(Boolean)
  if (!names.length) throw new Error('--view names no view')
  return { views: names, everyMs, forMs, definition: height }
}

/** The engine of `--engine`: `site` (the default), an existing directory, else a commit. */
function readEngine(text: string, dirty: boolean, isDirectory: (path: string) => boolean) {
  if (text === 'site') {
    if (dirty) throw new Error("--dirty applies to a checkout, not to the site's own runtime")
    return { kind: 'site' } as const
  }
  if (isDirectory(text)) return { kind: 'checkout', dir: resolve(text), dirty } as const
  if (dirty) throw new Error('--dirty applies to a checkout, not to a commit')
  if (!/^[\w./~^-]+$/.test(text)) throw new Error(`--engine ${text}: no checkout nor commit`)
  return { kind: 'commit', ref: text } as const
}

/** What the options' defaults need of the machine: the site's checkout when `--site` is not
 *  given, where reports go, and whether a path is a directory. */
interface OptionContext {
  site: () => string
  out: string
  isDirectory: (path: string) => boolean
}

/**
 * The play's options from `argv` (`--name value`, `harness/flags.ts`), every flag read, an unknown
 * one refused. Defaults: the site's runtime, one `idle` path of 10 s, 10 s of warm-up, 3 passes in
 * one load, the boss's display (1566 × 1054 CSS px at ratio 2) in French, a free port, the lock
 * of the bench alone, refusals on battery and past 24 GB of driver allocation, 30 minutes at most.
 */
export function readSitePlayOptions(argv: string[], context: OptionContext): SitePlayOptions {
  const flags = parseArgs(argv)
  const number = (name: string, fallback: number, least = 0) => {
    const value = Number(flags.get(name) ?? fallback)
    if (!Number.isFinite(value) || value < least)
      throw new Error(`--${name} must be a number of ${least} or more`)
    return value
  }
  const on = (name: string) => flags.get(name) === 'true'
  const [page, chart] = [flags.get('page'), flags.get('chart')]
  if (page && chart) throw new Error('--page and --chart: a play plays one page')
  if (!page && !chart)
    throw new Error(
      '--page <example> is required (long-district, ragdoll-wall-slide, …), or --chart <id>',
    )
  // A chart's page is built over the runtime the play builds: this checkout's engine by default,
  // never the site's built tree, which holds no chart.
  const engine = chart
    ? flags.has('engine')
      ? readEngine(flags.get('engine')!, on('dirty'), context.isDirectory)
      : ({ kind: 'checkout', dir: REPOSITORY_ROOT, dirty: on('dirty') } as const)
    : readEngine(flags.get('engine') ?? 'site', on('dirty'), context.isDirectory)
  if (chart && engine.kind === 'site')
    throw new Error(
      "--chart: a chart's page is built over the runtime the play builds: --engine <checkout>|<commit>, this checkout by default",
    )
  const passes = number('passes', 3)
  const pictures = readPictures(flags.get('view'), flags.get('series'), flags.get('definition'))
  if (!Number.isInteger(passes) || (passes === 0 && !pictures))
    throw new Error('--passes must be a whole number, 0 only with pictures to take')
  const port = number('port', 0)
  if (port === SITE_SESSION_PORT)
    throw new Error(`--port ${port} is the site session's own: a play serves on its own port`)
  const allocGap = flags.get('alloc-gap')
  const isolation = flags.get('isolation') ?? 'on'
  if (isolation !== 'on' && isolation !== 'off') throw new Error('--isolation must be on or off')
  const turn = flags.has('turn') ? number('turn', 0) : null
  if (turn === 0) throw new Error('--turn: the drag of a turn in canvas heights, above 0')
  const options: SitePlayOptions = {
    page: pageId((page ?? chart)!),
    chart: Boolean(chart),
    site: resolve(flags.get('site') ?? context.site()),
    engine,
    paths: readSteps(flags.get('paths') ?? 'idle'),
    turnHeights: turn,
    warmSeconds: number('warm', 10),
    passes,
    reload: on('reload'),
    details: on('details'),
    display: {
      width: number('width', DISPLAY.width, 1),
      height: number('height', DISPLAY.height, 1),
      dpr: number('dpr', DISPLAY.dpr, 0.25),
    },
    lang: flags.get('lang') ?? 'fr',
    pictures,
    port,
    lock: flags.has('lock') ? resolve(flags.get('lock')!) : null,
    onBattery: on('on-battery'),
    allocGapGb: allocGap === 'off' ? null : number('alloc-gap', ALLOC_GAP_GB),
    timeoutSeconds: number('timeout', 1800, 1),
    isolation: isolation === 'on',
    out: resolve(flags.get('out') ?? context.out),
  }
  if (!/^[a-z]{2}$/.test(options.lang)) throw new Error(`--lang ${options.lang}: a two-letter code`)
  flags.refuseUnread()
  return options
}
