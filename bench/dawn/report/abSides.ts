// The two sides of an A/B of two engines (`ab.ts`, `--ab-images`) and what each play of them reads
// (#1598): each side's engine — a checkout, or a commit exported for the run —, the page each plays,
// a bench scene found in that side's own tree, checked unchanged around every play, and the one
// scenario written once for the run (`../runs/runInputs.ts`); every play a fresh process.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { measureOutput } from '../../core/paths.ts'
import { table } from '../../core/table.ts'
import { childArgs } from '../runs/childArgs.ts'
import { stamp, type BenchOptions } from '../runs/options.ts'
import type { BenchPlay } from '../runs/play.ts'
import { playChild } from '../runs/playChild.ts'
import { frozenScenario, sidePage } from '../runs/runInputs.ts'
import { namesOverride, readOverride } from '../runs/worldOverride.ts'
import { benchEngine, engineName } from '../page/engineRoot.ts'
import { instrumentLines } from '../page/instrumentReads.ts'
import { errorLines, ms, sideErrors } from './reportText.ts'
import {
  abPairs,
  pairRows,
  refuseAbCensus,
  refuseAbPhases,
  refuseSideRefusals,
  sideCensus,
} from './abPairs.ts'
import { GHOST_STEP_MS } from '../runs/ghostOptions.ts'

/** The sides of an A/B named `sides`, the run's files under `stem`: each side's engine, override and
 *  page, the scenario every play reads, and the lines the report says them in. A side is a
 *  checkout, a commit exported for the run, or the world's settings written over the page's own on
 *  the run's engine (`--ab '{}' '{"indirectLight":{…}}'`, `../runs/worldOverride.ts`). */
export function abSides(options: BenchOptions, sides: readonly [string, string], stem: string) {
  // Two engines, or two overrides of one: an override side settles its loading again after the
  // page's script, which an engine side does not, so a mix is not played alike (#1598).
  if (namesOverride(sides[0]) !== namesOverride(sides[1]))
    throw new Error(
      "BENCH_AB: an A/B is of two engines or of two overrides of one ('{}' for the page's own), not a mix",
    )
  // `--dirty` is a checkout's alone.
  const engines = sides.map((side) =>
    namesOverride(side)
      ? options.engine
      : benchEngine(side, { dirty: options.dirtyOk, dirtyOk: false }),
  )
  const overrides = sides.map((side) => (namesOverride(side) ? readOverride(side) : null))
  const pages = engines.map((engine) => sidePage(options.pageArg, engine))
  const scenario = frozenScenario(options.scenario, options.scenarioArg, stem)
  const inputs = [
    ...overrides.flatMap((override, k) =>
      override
        ? [`${'AB'[k]} world override after the page's script: ${JSON.stringify(override)}`]
        : [],
    ),
    ...pages.map(({ line }, k) => `${'AB'[k]} ${line}`),
    `Both: ${scenario.line}`,
    // What the instrument reads of each side's engine from the bench's own tree.
    ...engines.flatMap((engine, k) =>
      instrumentLines(engine, null).map((line) => `${'AB'[k]} ${line}`),
    ),
  ]
  for (const line of inputs) console.error(`[bench] ${line}`)
  return { engines, overrides, pages, scenario: scenario.file, inputs }
}

/** The sides `abSides` gives. */
export type AbSides = ReturnType<typeof abSides>

/** One play of side `k` (0 A, 1 B): its engine on its page and the run's scenario, its page checked
 *  unchanged before and after; its numbers. A verdict reads times, so no image is taken, none left
 *  behind — unless `images` asks them, named after `report` (`abImages`). */
export async function playSide(
  options: BenchOptions,
  sides: AbSides,
  k: number,
  report: string,
  images = false,
) {
  const page = sides.pages[k],
    { root } = sides.engines[k],
    override = sides.overrides[k]
  page.check()
  const played = await playChild(
    [
      page.file,
      '--scenario',
      sides.scenario,
      '--engine',
      root,
      ...(override ? ['--world', JSON.stringify(override)] : []),
      ...childArgs(process.argv.slice(2)),
      ...(images ? [] : ['--no-capture']),
    ],
    // Images are held to each other: both sides play on the deterministic mode (#1598).
    images ? { BENCH_FIXED_STEP_MS: String(GHOST_STEP_MS) } : {},
    report,
    `BENCH_AB: a play of ${root}`,
    options.timeoutS,
  )
  page.check()
  return played
}

/**
 * `--ab-images`: one play of each engine, its images kept — the same scenario, the clock frozen while the
 * pages load (`settleLoading`) and the same frames asked for on both sides, so the two sides' images
 * are the same views, to the extent the engines are deterministic (a noise or a dither the two seed alike) — in `<dir>/a` and `<dir>/b`, under the same names. The pairs are read by
 * `.mesure/chef/abImages.ts`. The frame times of the two plays are listed, one play each: a gain
 * is read by the rounds (`abTest`), not by these.
 */
export async function abImages(options: BenchOptions, named: [string, string]) {
  if (options.noCapture || options.cpuProfile)
    throw new Error('BENCH_AB: --ab-images takes images: not with --no-capture or --cpu-profile')
  if (!options.scenario.segments.some((segment) => segment.capture))
    throw new Error(`BENCH_AB: the scenario ${options.scenario.name} captures no segment`)
  const dir = join(measureOutput('bench-gpu'), `${stamp()}-ab-images-${options.name}`)
  mkdirSync(dir, { recursive: true })
  const sides = abSides(options, named, join(dir, 'run'))
  const plays = new Map<string, BenchPlay>()
  for (const [k, side] of (['a', 'b'] as const).entries()) {
    mkdirSync(join(dir, side), { recursive: true })
    console.error(`ab-images: ${side.toUpperCase()}`)
    // The images are named after the report: `play-<segment>.png` in the side's folder, the same on both.
    plays.set(side, await playSide(options, sides, k, join(dir, side, 'play.json'), true))
  }
  // Each image held to the other side's of its name: the pixels apart and the two phases; and what
  // each side drew, segment by segment.
  const captures = (side: string) => plays.get(side)!.segments.flatMap((s) => s.captures ?? [])
  const pairs = abPairs(captures('a'), captures('b'))
  const drawn = sideCensus(plays.get('a')!, plays.get('b')!)
  const rows = plays.get('a')!.segments.map((segment) => {
    const other = plays.get('b')!.segments.find((s) => s.name === segment.name)
    return [
      segment.name,
      ms(segment.numbers.gpuMs?.median ?? Number.NaN),
      ms(other?.numbers.gpuMs?.median ?? Number.NaN),
    ]
  })
  const errors = sideErrors({ a: [plays.get('a')!], b: [plays.get('b')!] })
  const text = [
    `# A/B images — ${options.name}, scenario ${options.scenario.name}`,
    '',
    `A: ${engineName(sides.engines[0])}`,
    `B: ${engineName(sides.engines[1])}`,
    ...sides.inputs,
    '',
    table(['segment', 'A ms', 'B ms'], rows),
    '',
    'Both sides on the deterministic mode, their sequences restarted at the scenario’s start: a pair',
    'drawn at one phase differs by what the sides change.',
    '',
    table(['image', 'pixels apart', '> 3 levels', 'worst', 'A phase', 'B phase'], pairRows(pairs)),
    '',
    ...drawn.lines,
    ...errorLines(errors),
    `Images: ${dir}/a and ${dir}/b. Compare: node .mesure/chef/abImages.ts ${dir}/a ${dir}/b`,
    '',
  ].join('\n')
  writeFileSync(`${dir}/ab-images.md`, text)
  // Sides that drew two scenes or at two phases end by name, their numbers written first.
  refuseSideRefusals(drawn.refused)
  refuseAbCensus(drawn.moved)
  refuseAbPhases(pairs)
  return { dir, text, errors }
}
