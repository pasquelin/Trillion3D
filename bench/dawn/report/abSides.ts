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
import { benchEngine, engineName } from '../page/engineRoot.ts'
import { instrumentLines } from '../page/instrumentReads.ts'
import { ms } from './reportText.ts'

/** The sides of an A/B named `sides`, the run's files under `stem`: each side's engine and page,
 *  the scenario every play reads, and the lines the report says them in. */
export function abSides(options: BenchOptions, sides: readonly [string, string], stem: string) {
  // Each side a checkout, or a commit exported for the run; `--dirty` is a checkout's alone.
  const engines = sides.map((side) => benchEngine(side, { dirty: options.dirtyOk, dirtyOk: false }))
  const pages = engines.map((engine) => sidePage(options.pageArg, engine))
  const scenario = frozenScenario(options.scenario, options.scenarioArg, stem)
  const inputs = [
    ...pages.map(({ line }, k) => `${'AB'[k]} ${line}`),
    `Both: ${scenario.line}`,
    // What the instrument reads of each side's engine from the bench's own tree.
    ...engines.flatMap((engine, k) =>
      instrumentLines(engine, false).map((line) => `${'AB'[k]} ${line}`),
    ),
  ]
  return { engines, pages, scenario: scenario.file, inputs }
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
    { root } = sides.engines[k]
  page.check()
  const played = await playChild(
    [
      page.file,
      '--scenario',
      sides.scenario,
      '--engine',
      root,
      ...childArgs(process.argv.slice(2)),
      ...(images ? [] : ['--no-capture']),
    ],
    {},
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
  const rows = plays.get('a')!.segments.map((segment) => {
    const other = plays.get('b')!.segments.find((s) => s.name === segment.name)
    return [
      segment.name,
      ms(segment.numbers.gpuMs?.median ?? Number.NaN),
      ms(other?.numbers.gpuMs?.median ?? Number.NaN),
    ]
  })
  const text = [
    `# A/B images — ${options.name}, scenario ${options.scenario.name}`,
    '',
    `A: ${engineName(sides.engines[0])}`,
    `B: ${engineName(sides.engines[1])}`,
    ...sides.inputs,
    '',
    table(['segment', 'A ms', 'B ms'], rows),
    '',
    `Images: ${dir}/a and ${dir}/b. Compare: node .mesure/chef/abImages.ts ${dir}/a ${dir}/b`,
    '',
  ].join('\n')
  writeFileSync(`${dir}/ab-images.md`, text)
  return { dir, text }
}
