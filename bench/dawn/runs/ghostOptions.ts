// What a ghost run is asked (#1598): how much the live image keeps a memory of what moved. One play
// draws the path's reference (`--ghost`): at each frame its plan captures, the world standing, the
// engine's reference mode at the play's own quality and settings, 64 samples, no history of the
// image; a live play is held to it (`--ghost-from <dir>`), or two live plays to each other
// (`--ghost-aa`: the floor of what two plays of one path differ by, 0 expected).
import type { ParseArgsOptionsConfig } from 'node:util'
import { join } from 'node:path'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { QUALITY_PRESETS } from '../../../packages/sdk-core/src/runtime/qualityNames.ts'
import type { Scenario } from './scenario.ts'
import { readEvery, readWindows, withPlans } from './shots.ts'
import { REFRESH_MS } from '../capture/frames.ts'

/** The options of a ghost run, beside the run's others (`options.ts`). */
export const GHOST_OPTIONS = {
  ghost: { type: 'boolean', default: false },
  'ghost-from': { type: 'string' },
  'ghost-aa': { type: 'boolean', default: false },
  'ghost-windows': { type: 'string' },
  'ghost-every': { type: 'string' },
  'ghost-tighten': { type: 'boolean', default: false },
  'step-ms': { type: 'string' },
  'ghost-anchor': { type: 'string' },
} satisfies ParseArgsOptionsConfig

/** Whether the run writes its path's anchor again (`--ghost-anchor write`, `../report/ghostAnchor.ts`):
 *  from the references a `--ghost-from` run reads, and nothing else — a change of look is anchored
 *  by asking it, never by a run. */
export function readAnchorAsk(text: string | undefined, mode: GhostMode) {
  if (text === undefined) return false
  if (text !== 'write' || mode !== 'judged')
    throw new Error(
      `BENCH_GHOST_ANCHOR: --ghost-anchor write, with --ghost-from <references>: the anchor is made from references (given ${JSON.stringify(text)})`,
    )
  return true
}

/**
 * The display intervals a live play's world lives a frame (`--step-ms`, #1598): the page's real
 * spacing — an image every 25 ms on a 120 Hz display is 3 —, 1 the display's own. A live ghost
 * play's, or a plain play's, with or without a view: either lives it on the fixed step
 * (`BENCH_FIXED_STEP_MS`, `../capture/views.ts` `fixedStepAsked`). A scenario is written in the
 * display's frames: a play at 3 draws every third of them, the same instants (the camera at the
 * same place, the world at the same time) — a segment of 3 frames is one image —, each capture
 * named by its instant, so a ghost's references — of instants, a still pose at the world's time
 * with no history — are the display's play's, at the instants they share. References are drawn at
 * the display's step alone.
 */
export function readStride(text: string | undefined, mode: GhostMode) {
  if (text === undefined) return 1
  const stride = Math.round(Number(text) / REFRESH_MS)
  if (!(stride >= 1) || Math.abs(stride * REFRESH_MS - Number(text)) > 0.05)
    throw new Error(
      `BENCH_GHOST_STEP: --step-ms ${text}: a whole number of the display's ${REFRESH_MS.toFixed(2)} ms intervals (${[1, 2, 3, 4].map((k) => (k * REFRESH_MS).toFixed(2)).join(', ')} …)`,
    )
  if (mode === 'reference' && stride !== 1)
    throw new Error(
      `BENCH_GHOST_STEP: references are drawn at the display's step, of instants every live step shares; --step-ms goes with --ghost-from or --ghost-aa`,
    )
  return stride
}

/** Why a play at `stride` display intervals a frame cannot play `segments`, `null` where it can: a
 *  parity path is drawn at a rate of its own, its frames one each (`play.ts`), which a world living
 *  several intervals a frame on the fixed step would not keep. */
export function stridePathRefusal(
  stride: number,
  segments: readonly { name: string; track?: unknown }[],
) {
  const path = stride > 1 ? segments.find(({ track }) => track) : undefined
  return path
    ? `BENCH_GHOST_STEP: --step-ms spaces the scenario's display frames; ${path.name} is a parity path, drawn at its own rate`
    : null
}

/** What a ghost run does: draws the reference, is held to one, or holds two live plays to each
 *  other; `null` for a run that is no ghost run. */
type GhostMode = 'reference' | 'judged' | 'aa' | null

/** The command line's values, as a ghost run reads them. */
type Values = Record<string, string | boolean | string[] | undefined>

const MODES = { ghost: 'reference', 'ghost-from': 'judged', 'ghost-aa': 'aa' } as const

/** What a ghost run is never played with: a truth, an A/B, a dissect, a profile, no capture; a view
 *  other than the image its references are of; settings written over the page's, which its
 *  references never had (#1598). */
const ALONE = [
  'truth',
  'truth-from',
  'ab',
  'ab-switch',
  'dissect',
  'cpu-profile',
  'no-capture',
  'view',
  'world',
]

/** The flags named in `values` among `names`, as written. */
export const asked = (values: Readonly<Record<string, unknown>>, names: readonly string[]) =>
  names.filter((name) => values[name]).map((name) => `--${name}`)

/**
 * The ghost run `values` asks, refused by name where it would be drawn or judged in silence: two
 * ghost modes, or one beside a truth (`--truth`, `--truth-from`), an A/B, a dissect, a CPU profile,
 * `--no-capture` or `BENCH_VARIANTS`; a plan's override (`--ghost-windows`, `--ghost-every`) in a
 * run that is no ghost run, thresholds lowered (`--ghost-tighten`) by a run held to no reference;
 * a ghost run at a quality the page or the hardware benchmark would choose
 * (`BENCH_QUALITY` names one of the presets: the reference and the live play draw the same).
 */
export function ghostMode(values: Values, env: NodeJS.ProcessEnv = process.env): GhostMode {
  const modes = asked(values, Object.keys(MODES))
  // A play's step (`--step-ms`, `readStride`) is any live play's, a ghost's or not.
  const overrides = asked(values, ['ghost-windows', 'ghost-every', 'ghost-tighten', 'ghost-anchor'])
  if (!modes.length) {
    if (overrides.length)
      throw new Error(
        `BENCH_GHOST: ${overrides.join(', ')} go with --ghost, --ghost-from or --ghost-aa`,
      )
    return null
  }
  const beside = [...modes.slice(1), ...asked(values, ALONE)]
  if (env.BENCH_VARIANTS) beside.push('BENCH_VARIANTS')
  if (beside.length)
    throw new Error(`BENCH_GHOST: ${modes[0]} plays alone, not with ${beside.join(', ')}`)
  if (values['ghost-tighten'] && !values['ghost-from'])
    throw new Error('BENCH_GHOST: --ghost-tighten lowers the thresholds a run held to --ghost-from')
  const quality = env.BENCH_QUALITY
  if (!QUALITY_PRESETS.includes(quality as never))
    throw new Error(
      `BENCH_GHOST_QUALITY: a ghost run draws the reference and the live play at one quality: BENCH_QUALITY=${QUALITY_PRESETS.join('|')} (given ${quality ?? 'none'})`,
    )
  return MODES[modes[0].slice(2) as keyof typeof MODES]
}

/** `scenario` as a ghost run plays it: the run's override over each moving segment's plan, every
 *  plan checked (`withPlans`); refused by name where no segment declares one. Any other run plays
 *  it as it is, its plans unread. */
export function ghostScenario(scenario: Scenario, mode: GhostMode, values: Values): Scenario {
  if (mode === null) return scenario
  const override = {
    windows: readWindows(values['ghost-windows'] as string | undefined),
    every: readEvery(values['ghost-every'] as string | undefined),
  }
  const segments = withPlans(scenario.segments, override)
  if (!segments.some((segment) => segment.capture && segment.shots && !segment.stand))
    throw new Error(
      `BENCH_GHOST_SHOTS: ${scenario.name} captures no frame of a moving segment by a plan (\`shots\`)`,
    )
  // Its worlds live the display's step a frame (`GHOST_STEP_MS`): a path drawn at its own rate
  // would live another.
  const paced = segments.find(({ track }) => track && 1000 / track.fps !== GHOST_STEP_MS)
  if (paced)
    throw new Error(
      `BENCH_GHOST_STEP: a ghost run's world lives ${GHOST_STEP_MS.toFixed(2)} ms a frame; ${paced.name} is drawn at ${paced.track!.fps} images a second`,
    )
  return { ...scenario, segments }
}

/**
 * The step a ghost run's worlds live a frame, the bench's display interval (`REFRESH_MS`): its
 * plays run in the engine's deterministic mode (`WorldOptions.fixedTimeStep`, asked through
 * `BENCH_FIXED_STEP_MS`, `../page/benchWorld.ts`), so what the world waits on and draws by its own
 * clock — a cell's merge, a geometry turned static, the distance field's updates, a graph's real
 * time — reads its frames, never the wall clock, and two plays draw one image at each frame.
 */
export const GHOST_STEP_MS = REFRESH_MS

/** Where `--ghost` writes when no `--truth-dir` is given: beside the truths, kept, one folder a page,
 *  scenario, display and commit — the reference changes only where the image the view converges
 *  to does, so every later live play of the path on that display is held to it. */
export const defaultGhostDir = (
  page: string,
  scenario: string,
  display: { width: number; height: number; ratio: number },
  commit: string,
  dirty: boolean,
) =>
  join(
    REPOSITORY_ROOT,
    '.mesure',
    'ghost',
    `${page}-${scenario}`,
    `${display.width}x${display.height}@${display.ratio}`,
    `${commit.slice(0, 10)}${dirty ? '-dirty' : ''}`,
  )
