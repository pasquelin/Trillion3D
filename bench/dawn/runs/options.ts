// What a bench run is asked, from its command line (`../run.ts` lists the options).
import { basename } from 'node:path'
import { parseArgs, type ParseArgsOptionsConfig } from 'node:util'
import { DEFAULT_LEAST_MS } from '../report/abStats.ts'
import { namesAbSetting, readAbAsk } from './abSwitch.ts'
import { benchEngine, holdsEngine } from '../page/engineRoot.ts'
import { pageFile } from '../page/page.ts'
import { PROFILES } from '../report/profiles.ts'
import { readScenario } from './scenario.ts'
import { capturedShots, defaultTruthDir } from '../truth/record.ts'
import { GHOST_SETTINGS, TRUTH_SETTINGS, truthTimeoutS } from '../truth/settings.ts'
import {
  defaultGhostDir,
  GHOST_OPTIONS,
  ghostMode,
  ghostScenario,
  readAnchorAsk,
  readStride,
  stridePathRefusal,
} from './ghostOptions.ts'
import { namesOverride, readOverride } from './worldOverride.ts'
import {
  readView,
  readViewClock,
  readViewLog,
  viewPathRefusal,
  viewRefusal,
} from '../capture/views.ts'
import { readInstrument } from '../capture/vanPoseReport.ts'

/** Every option of a run, by name: what `parseArgs` reads, and what `childArgs.ts` reads of which take
 *  no value. */
export const OPTIONS = {
  scenario: { type: 'string', default: 'orbit' },
  repeat: { type: 'string', default: '3' },
  switch: { type: 'string', multiple: true, default: [] },
  scale: { type: 'string', default: '0.5' },
  profile: { type: 'string', default: 'desktop' },
  display: { type: 'string' },
  'features-off': { type: 'string', default: '' },
  'cpu-profile': { type: 'boolean', default: false },
  warm: { type: 'string', default: '120' },
  timeout: { type: 'string', default: '600' },
  engine: { type: 'string' },
  dirty: { type: 'boolean', default: false },
  recalibrate: { type: 'boolean', default: false },
  'no-capture': { type: 'boolean', default: false },
  dissect: { type: 'string' },
  ab: { type: 'string' },
  'ab-images': { type: 'boolean', default: false },
  'ab-b': { type: 'string' },
  'ab-switch': { type: 'string' },
  'ab-rounds': { type: 'string', default: '2' },
  rounds: { type: 'string', default: '6' },
  least: { type: 'string', default: String(DEFAULT_LEAST_MS) },
  'dissect-segment': { type: 'string' },
  'dissect-cut': { type: 'string' },
  world: { type: 'string' },
  view: { type: 'string' },
  'view-clock': { type: 'string' },
  'view-log': { type: 'string' },
  instrument: { type: 'string' },
  'instrument-at': { type: 'string' },
  'child-report': { type: 'string' },
  truth: { type: 'boolean', default: false },
  'truth-dir': { type: 'string' },
  'truth-from': { type: 'string' },
  ...GHOST_OPTIONS,
} satisfies ParseArgsOptionsConfig

const AB_USAGE =
  "usage: node bench/dawn/run.ts <page> --ab <checkout, commit or '{override}' A> <… B> | --ab <setting>[=<A>,<B>]"

/** `--ab A B` is two values: the second goes to `--ab-b`, so it is no page. A first value that names
 *  a setting is one value, flipped inside one play (`--ab-switch`, `abSwitch.ts`) — refused by name
 *  where it or the word after it is also a checkout, never read as the one or the other in silence. */
const abArgs = (args: string[]) => {
  const at = args.indexOf('--ab')
  if (args.some((arg) => arg.startsWith('--ab='))) throw new Error(AB_USAGE)
  if (at < 0) return args
  const [a, b] = [args[at + 1], args[at + 2]]
  if (a && !namesOverride(a) && namesAbSetting(a)) {
    const checkout = [a, b].find((word) => word && holdsEngine(word))
    if (checkout)
      throw new Error(
        `BENCH_AB: --ab ${a} names a setting, and ${checkout} is a checkout: --ab <setting> flips it in the --engine checkout, --ab <checkout A> <checkout B> compares two (a checkout named like a setting: ./${a})`,
      )
    return [...args.slice(0, at), '--ab-switch', a, ...args.slice(at + 2)]
  }
  if (!a || !b || a.startsWith('--') || b.startsWith('--')) throw new Error(AB_USAGE)
  return [...args.slice(0, at), '--ab', a, '--ab-b', b, ...args.slice(at + 3)]
}

/** The run's page, scenario, machine profile, display, repeats and address switches. */
export function benchOptions(args = process.argv.slice(2)) {
  args = abArgs(args)
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: OPTIONS,
  })
  if (values.ab && !values['ab-b']) throw new Error(AB_USAGE)
  const rounds = Number(values.rounds)
  const least = Number(values.least)
  if (values['ab-images'] && !values.ab)
    throw new Error('usage: --ab-images goes with --ab <checkout A> <checkout B>')
  if (values['ab-images'] && values['no-capture'])
    throw new Error('BENCH_AB: --ab-images takes images: --no-capture asks for none')
  refuseTruthRuns(values)
  const ghost = ghostMode(values)
  if (values.world && values.ab)
    throw new Error(
      "usage: --world is one play's override; an A/B's sides name their own: --ab '{}' '{…}'",
    )
  if (values['dissect-cut'] && !values.dissect)
    throw new Error('usage: --dissect-cut names the cut of a --dissect run')
  if (values.ab && values.dissect)
    throw new Error('usage: --dissect and --ab are two runs, one at a time')
  const viewRefused = viewRefusal(values)
  if (viewRefused) throw new Error(viewRefused)
  refuseAbSwitchRuns(values, args)
  if (values.ab && (!Number.isInteger(rounds) || rounds < 2))
    throw new Error(`BENCH_AB: --rounds ${values.rounds}: two rounds at least, a whole number`)
  if (values.ab && !(least >= 0))
    throw new Error(`BENCH_AB: --least ${values.least}: a number of ms, zero or more`)
  const scenario = ghostScenario(readScenario(values.scenario), ghost, values)
  // A view is read on the deterministic mode, which a path drawn at a rate of its own never takes,
  // unless it is drawn on the page's clock.
  const viewClock = readViewClock(values['view-clock'], values.view, ghost !== null)
  const viewLog = readViewLog(values['view-log'], values.view)
  const stride = readStride(values['step-ms'], ghost)
  const pathRefused =
    viewPathRefusal(readView(values.view), viewClock, scenario.segments) ??
    stridePathRefusal(stride, scenario.segments)
  if (pathRefused) throw new Error(pathRefused)
  const timeoutS = Number(values.timeout)
  const page = positionals[0] ?? scenario.page
  if (!page || positionals.length > 1)
    throw new Error(
      'usage: node bench/dawn/run.ts <page> [--scenario orbit|drive|chase|still|world|parity:<path>|parity:all|<file>] …',
    )
  // An A/B of two checkouts or a dissect measures through its children, which refuse a dirty
  // checkout themselves; an A/B in one play measures the --engine checkout, as a run does. A
  // commit is exported for the run, its plays reading the export (`benchEngine`, `withEngine`).
  const engine = benchEngine(values.engine, {
    dirty: values.dirty,
    dirtyOk: Boolean(values.ab || values.dissect),
  })
  const file = pageFile(page, engine.root)
  const profile = PROFILES[values.profile]
  if (!profile)
    throw new Error(`BENCH_PROFILE: ${values.profile}; one of ${Object.keys(PROFILES).join(', ')}`)
  const [size, ratio = '1'] = (values.display ?? '').split('@')
  const [width, height] = size.split('x').map(Number)
  const display = values.display
    ? { width, height, ratio: Number(ratio) }
    : (scenario.display ?? profile.display)
  // A reference is drawn by one play, at the display's scale: a truth, or a ghost's.
  const drawing = values.truth || ghost === 'reference'
  const name = basename(file, '.html'),
    dirty = engine.dirty.length > 0
  return {
    engine,
    file,
    name,
    scenario,
    // Two live plays at least are held to each other (`--ghost-aa`).
    repeat: drawing ? 1 : Math.max(ghost === 'aa' ? 2 : 1, Number(values.repeat)),
    profileName: values.profile,
    profile,
    display,
    featuresOff: values['features-off'].split(',').filter(Boolean),
    scale: drawing ? '1' : values.scale,
    /** Whether the play draws its cameras' references in the engine's reference mode. */
    truth: drawing,
    /** What a reference of this run is drawn with: a ghost's or a truth's. */
    reference: ghost ? GHOST_SETTINGS : TRUTH_SETTINGS,
    /** Where the play draws its references. */
    truthDir:
      values['truth-dir'] ??
      (ghost
        ? defaultGhostDir(name, scenario.name, display, engine.commit, dirty)
        : defaultTruthDir(name, scenario.name, engine.commit, dirty)),
    truthFrom: values['truth-from'],
    ghost,
    ghostFrom: values['ghost-from'],
    ghostTighten: values['ghost-tighten'],
    /** The display intervals a live play's world lives a frame (`--step-ms`, `readStride`), a
     *  ghost's or not. */
    stride,
    /** Whether the run writes its path's anchor again from its references (`--ghost-anchor write`). */
    ghostAnchorWrite: readAnchorAsk(values['ghost-anchor'], ghost),
    cpuProfile: values['cpu-profile'],
    warm: scenario.warm ?? Number(values.warm),
    timeoutS: drawing
      ? truthTimeoutS(timeoutS, capturedShots(scenario, ghost !== null).length)
      : timeoutS,
    switches: values.switch,
    search: values.switch.length ? `?${values.switch.join('&')}` : '',
    recalibrate: values.recalibrate,
    noCapture: values['no-capture'],
    dirtyOk: values.dirty,
    dissect: values.dissect,
    ab: values.ab && values['ab-b'] ? ([values.ab, values['ab-b']] as [string, string]) : undefined,
    abImages: values['ab-images'],
    abSwitch: values['ab-switch'],
    abRounds: Number(values['ab-rounds']),
    rounds,
    least,
    scenarioArg: values.scenario,
    /** The page as the run names it — a bench scene's name, or a path —, which each side of an A/B
     *  finds in its own tree (`runInputs.ts`, `sidePage`). */
    pageArg: page,
    dissectSegment: values['dissect-segment'],
    /** The cut whose module a dissect cuts (`--dissect-cut`), where the pass runs several. */
    dissectCut: values['dissect-cut'],
    /** The world's settings written over the page's own once its script has run (`--world`,
     *  `worldOverride.ts`), none where not asked. */
    world: values.world === undefined ? null : readOverride(values.world),
    /** The view the plays draw from their first frame (`--view`, `../capture/views.ts`), `null`
     *  the page's image. */
    view: readView(values.view),
    /** The clock the view's plays draw on (`--view-clock`, `ViewClock`): `fixed` unless asked. */
    viewClock,
    /** The images from the world's first a view's per-image log reads (`--view-log`,
     *  `../capture/viewLog.ts`), 0 none. */
    viewLog,
    /** What a play reads of the engine beside its images, and at which segments (`--instrument`,
     *  `--instrument-at`, `../capture/vanPose.ts`), `null` nothing. */
    instrument: readInstrument(values.instrument, values['instrument-at']),
    childReport: values['child-report'],
  }
}

export type BenchOptions = ReturnType<typeof benchOptions>

/**
 * Refuses by name a run where a truth would be drawn or judged in silence: `--truth` draws the truth
 * alone — no `--truth-from`, A/B, dissect, CPU profile, variants (`BENCH_VARIANTS`, every variant
 * would write the same camera) or `--no-capture` (it would write none); `--truth-from` judges a run's
 * or an A/B's captures — none in a dissect, a profiled play or a run that captures nothing, and
 * `--ab-images` compares the two engines' images with each other.
 */
function refuseTruthRuns(values: Record<string, unknown>) {
  const asked = (names: string[]) => names.filter((name) => values[name]).map((name) => `--${name}`)
  if (values.truth) {
    const beside = asked(['truth-from', 'ab', 'dissect', 'cpu-profile', 'no-capture'])
    if (process.env.BENCH_VARIANTS) beside.push('BENCH_VARIANTS')
    if (beside.length)
      throw new Error(`BENCH_TRUTH: --truth draws the truth alone, not with ${beside.join(', ')}`)
  }
  if (values['truth-from']) {
    const beside = asked(['dissect', 'ab-images', 'cpu-profile', 'no-capture'])
    if (beside.length)
      throw new Error(
        `BENCH_TRUTH: --truth-from judges a run's or an A/B's captures, none with ${beside.join(', ')}`,
      )
  }
  if (values['truth-dir'] && !values.truth && !values.ghost)
    throw new Error('usage: --truth-dir is where --truth or --ghost writes; --truth-from reads')
}

/** Refuses by name a setting flipped inside one play (`--ab <setting>`) that does not read as one,
 *  what it is not played with — a dissect, a truth drawn or judged, a CPU profile, `BENCH_VARIANTS`,
 *  runs of their own —, the flags of other runs it cannot honour (`--rounds`, `--least` are the
 *  checkouts' A/B, `--repeat` the plays of a run: its rounds are `--ab-rounds`; `--step-ms` a
 *  play's step, its laps playing every frame), and a count of rounds that is no whole number past
 *  zero. */
function refuseAbSwitchRuns(values: Record<string, unknown>, args: string[]) {
  if (!values['ab-switch']) return
  readAbAsk(values['ab-switch'] as string)
  const beside = ['dissect', 'ab-images', 'truth', 'truth-from', 'cpu-profile', 'instrument']
    .filter((name) => values[name])
    .map((name) => `--${name}`)
  if (process.env.BENCH_VARIANTS) beside.push('BENCH_VARIANTS')
  if (beside.length)
    throw new Error(`BENCH_AB: --ab <setting> plays alone, not with ${beside.join(', ')}`)
  const ignored = ['rounds', 'least', 'repeat', 'step-ms'].filter((name) =>
    args.some((arg) => arg === `--${name}` || arg.startsWith(`--${name}=`)),
  )
  if (ignored.length)
    throw new Error(
      `BENCH_AB: --ab <setting> is one play of --ab-rounds laps: ${ignored.map((name) => `--${name}`).join(', ')} would be ignored (--rounds and --least belong to --ab <checkout A> <checkout B>)`,
    )
  const rounds = Number(values['ab-rounds'])
  if (!Number.isInteger(rounds) || rounds < 1)
    throw new Error(
      `BENCH_AB: --ab-rounds ${values['ab-rounds']}: one round at least, a whole number`,
    )
}

/** Now, as a file name's part: an ISO time with no colon or dot. */
export const stamp = () => new Date().toISOString().replace(/[:.]/g, '-')
