// `run.ts <page> --dissect <pass label>`: the cost of each step of one pass's shader, found by the
// bench alone. A first play lists the shader modules the pass runs and their `// @cut` points
// (`shaderCuts.ts`); then one play per cut, each with its shader made stopped at that point in
// memory, between two plays of the shader whole. The pass's time and the frame's, each cut against
// the one before, are the steps. Every play plays the run's scenario up to the segment dissected
// (`dissectScenario`), and those after the first at the quality levels it ran at (`listedQuality`)
// and, where the page steers its own render scale, at the scale it drew at (`listedScale`).
// The repository is not touched.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { measureOutput } from '../../core/paths.ts'
import { childArgs, withoutOption } from '../runs/childArgs.ts'
import type { DissectSpec } from './dissectHooks.ts'
import { dissectText, stepsOf, variantLine, type Variant } from './dissectReport.ts'
import { stamp, type BenchOptions } from '../runs/options.ts'
import type { BenchPlay } from '../runs/play.ts'
import type { Scenario } from '../runs/scenario.ts'
import { playChild } from '../runs/playChild.ts'
import { errorLines } from '../report/reportText.ts'
import { passKey } from '../report/summary.ts'

/** The tries a variant's play gets, and the wait between them: a play is a fresh process that reads
 *  the sources again, and a file another session is half way through writing fails it once. */
const VARIANT_TRIES = 40
const VARIANT_RETRY_MS = 30_000
/** The tries a cut's play gets: the whole shader played fine just before it, so a cut that fails this
 *  often fails by itself — its stopped shader does not build or does not run — and is left out. */
const CUT_TRIES = 3

/** How a dissect's play is played beside its scenario file: the listing play (`listing`), the
 *  first, alone measures the machine again where the run asks (`--recalibrate`), as a repeated
 *  run's first play alone does (`repeatPlays`); `quality` the environment the later plays draw at
 *  the listing's levels by (`listedQuality`); `scale` the render scale they are held at, `null`
 *  for the run's own (`listedScale`). */
type Played = { listing: boolean; quality: Record<string, string>; scale: string | null }

/** One play of the dissect scenario, with the shader as `spec` says: its numbers, played again
 *  while a try fails. */
async function playVariant(
  options: BenchOptions,
  scenario: string,
  spec: DissectSpec,
  out: string,
  played: Played,
  tries = VARIANT_TRIES,
) {
  for (let i = 1; ; i++) {
    try {
      return await playVariantOnce(options, scenario, spec, out, played)
    } catch (error) {
      if (i >= tries) throw error
      console.error(
        `[bench] dissect: try ${i} of ${spec.cut ?? 'the whole shader'} failed, again in ${VARIANT_RETRY_MS / 1000} s: ${String(error).slice(0, 200)}`,
      )
      await new Promise((done) => setTimeout(done, VARIANT_RETRY_MS))
    }
  }
}

/** The command line of a dissect's play of the scenario file `scenario`, `argv` the run's own;
 *  `scale`, where given, the render scale it is held at in place of the run's `--scale`. */
export function variantArgs(
  options: Pick<BenchOptions, 'file' | 'engine' | 'recalibrate'>,
  scenario: string,
  argv: readonly string[],
  listing: boolean,
  scale: string | null = null,
) {
  const own = childArgs(argv)
  const kept = scale === null ? own : withoutOption(own, 'scale')
  return [
    options.file,
    '--scenario',
    scenario,
    '--engine',
    options.engine.root,
    ...kept,
    ...(scale === null ? [] : ['--scale', scale]),
    ...(listing && options.recalibrate ? ['--recalibrate'] : []),
  ]
}

/** The segment a play measured: a dissect's plays measure one. */
const measuredOf = (play: Pick<BenchPlay, 'segments'>) => play.segments.find((s) => s.measured)

function playVariantOnce(
  options: BenchOptions,
  scenario: string,
  spec: DissectSpec,
  out: string,
  { listing, quality, scale }: Played,
) {
  return playChild(
    variantArgs(options, scenario, process.argv.slice(2), listing, scale),
    { ...quality, TRILLION3D_DISSECT: JSON.stringify(spec) },
    join(out, `${stamp()}-dissect-variant.json`),
    `BENCH_DISSECT: a play of ${spec.cut ?? 'the whole shader'}`,
    options.timeoutS,
  )
}

/**
 * The scenario a dissect plays on `page`: the run's own `scenario` up to the segment dissected —
 * its first measured one, or the one named `segmentName` —, every segment before it played
 * unmeasured, so the segment starts where the run's does (a game's Play pressed, its film
 * skipped, its car up to speed), and nothing captured. Its display and warm-up are the run's.
 */
export function dissectScenario(scenario: Scenario, page: string, segmentName?: string) {
  const at = scenario.segments.findIndex(
    (s) => s.measure !== false && (!segmentName || s.name === segmentName),
  )
  if (at < 0) throw new Error(`BENCH_DISSECT: no measured segment ${segmentName ?? ''}`)
  const segments = scenario.segments
    .slice(0, at + 1)
    .map((s, k) => ({ ...s, capture: false, ...(k < at && { measure: false }) }))
  return { ...scenario, name: 'dissect', page, segments }
}

/**
 * The environment the plays after the listing play draw at its quality by: every group's level it
 * ran at its measured segment, as `BENCH_QUALITY_GROUPS` asks them over the page's
 * (`../page/pageQuality.ts`). Under `auto` each play of a fresh process runs the hardware benchmark
 * again, whose answer follows the machine's load: a variant at other levels times another frame.
 * None where the engine says no level, nor where its quality lists no level's settings
 * (`listsLevels`, an older engine): a play made at levels asked over the page's could not keep
 * the page's own settings over them (`keepPageSettings`), and would refuse to start.
 */
export function listedQuality(listing: Pick<BenchPlay, 'segments'>): Record<string, string> {
  const resolved = measuredOf(listing)?.resolved
  if (!resolved?.listsLevels) return {}
  const levels = Object.entries(resolved.levels ?? {})
  const said = levels.filter(([, level]) => typeof level === 'string')
  return said.length ? { BENCH_QUALITY_GROUPS: JSON.stringify(Object.fromEntries(said)) } : {}
}

/**
 * The render scale the plays after the listing play are held at, where the run lets the page steer
 * its own (`--scale page`): the one the listing's measured segment drew at most, its internal width
 * over its canvas's (`resolvedRun`). Each variant steering its own would answer a cut by drawing
 * more pixels, hiding part of what it saved. `null` where the run fixed a scale, or the segment
 * said no size.
 */
export function listedScale(
  listing: Pick<BenchPlay, 'segments'>,
  asked: BenchOptions['scale'],
): string | null {
  if (asked !== 'page') return null
  const resolved = measuredOf(listing)?.resolved
  const width = (size: string | null | undefined) => Number(size?.split('x')[0])
  const canvas = width(resolved?.canvas),
    drawn = width(Object.keys(resolved?.drawn ?? {})[0])
  if (!(canvas > 0) || !(drawn > 0)) return null
  return String(Math.round((drawn / canvas) * 1e4) / 1e4)
}

/** The variant numbers of a play: the dissect segment's frame and the pass's own medians. */
function numbersOf(play: BenchPlay, pass: string, cut: string | null): Variant {
  const segment = measuredOf(play)
  if (!segment || !Number.isFinite(segment.numbers.gpuMs?.median))
    throw new Error(`BENCH_DISSECT: the play of ${cut ?? 'the whole shader'} timed no frame`)
  // The pass named, whole: its exact name, else the one pass whose label holds it — never several.
  const exact = segment.benchPasses.filter((p) => p.name === passKey(pass))
  const mine = exact.length ? exact : segment.benchPasses.filter((p) => p.label.includes(pass))
  if (!mine.length)
    throw new Error(
      `BENCH_DISSECT: no timed pass of the segment is "${pass}" (none of its frames read whole)`,
    )
  if (new Set(mine.map((p) => p.name)).size > 1)
    throw new Error(
      `BENCH_DISSECT: "${pass}" names several passes (${mine.map((p) => p.name).join(', ')}): name one`,
    )
  const passMs = mine.reduce((sum, p) => sum + p.median, 0)
  // The shader whole takes time: a pass that timed none is not the one that runs it (its work is timed in another).
  if (cut === null && !(passMs > 0))
    throw new Error(
      `BENCH_DISSECT: "${pass}" timed no work (${mine.map((p) => p.name).join(', ')}): its dispatches are timed under another pass's name`,
    )
  return {
    cut,
    frameMs: segment.numbers.gpuMs?.median ?? Number.NaN,
    passMs,
    iqrMs: segment.numbers.gpuMs?.iqr ?? 0,
  }
}

/** A module a pass runs, as the listing play saw it: its hash, its cuts, the times it was set. */
export type SeenModule = { hash: string; cuts: string[]; count: number }

/**
 * The module of `pass` a dissect cuts, among `modules` (those holding cuts, the most set first): the
 * one the pass sets most, the one its segment runs; or, `cut` named (`--dissect-cut`), the one set
 * most whose cuts hold that name — a pass that runs several kernels, each with its own cuts —,
 * refused by name where none does.
 */
export function cutModule(modules: readonly SeenModule[], pass: string, cut?: string) {
  const found = cut === undefined ? modules[0] : modules.find(({ cuts }) => cuts.includes(cut))
  if (!found)
    throw new Error(
      `BENCH_DISSECT_CUT: no shader of "${pass}" holds a cut "${cut}" (its modules' cuts: ${modules
        .map(({ hash, cuts }) => `${hash} ${cuts.join(' ')}`)
        .join('; ')})`,
    )
  return found
}

/** Dissects `pass` on the first measured segment of the run's scenario, or the one named
 *  `segmentName`. Resolves to the report's path. */
export async function dissect(options: BenchOptions, pass: string, segmentName?: string) {
  const out = measureOutput('bench-gpu')
  mkdirSync(out, { recursive: true })
  const dissected = dissectScenario(options.scenario, options.file, segmentName)
  const segment = dissected.segments.at(-1)!
  // The segment played on (a still image would redraw nothing), from where the run's starts.
  const scenario = join(out, `${stamp()}-dissect-scenario.json`)
  writeFileSync(scenario, JSON.stringify(dissected))
  try {
    console.error(`dissect: listing the shaders of "${pass}"`)
    const listing = await playVariant(options, scenario, { pass, hash: '', cut: null }, out, {
      listing: true,
      quality: {},
      scale: null,
    })
    const plays = [listing]
    const quality = listedQuality(listing)
    if (quality.BENCH_QUALITY_GROUPS)
      console.error(`dissect: the plays after it at its levels, ${quality.BENCH_QUALITY_GROUPS}`)
    const scale = listedScale(listing, options.scale)
    if (scale !== null) console.error(`dissect: the plays after it at its render scale, ${scale}`)
    // The module the pass sets most is the one the segment runs; the others are variants it met less.
    const byHash = new Map<string, { hash: string; cuts: string[]; count: number }>()
    for (const m of Object.values(listing.dissect).flat()) {
      const held = byHash.get(m.hash)
      if (held) held.count += m.count
      else byHash.set(m.hash, { ...m })
    }
    const modules = [...byHash.values()]
      .filter((m) => m.cuts.length)
      .sort((x, y) => y.count - x.count)
    if (!modules.length) {
      const held = Object.entries(listing.dissect).flatMap(([label, ms]) =>
        ms.map((m) => `${label} ${m.hash}`),
      )
      throw new Error(
        `BENCH_DISSECT: no shader of "${pass}" holds a "// @cut name keep: …" line (modules seen: ${held.join(', ') || 'none'})`,
      )
    }
    const { hash, cuts } = cutModule(modules, pass, options.dissectCut)
    const run = async (cut: string | null) => {
      const play = await playVariant(
        options,
        scenario,
        { pass, hash, cut },
        out,
        { listing: false, quality, scale },
        cut === null ? VARIANT_TRIES : CUT_TRIES,
      )
      plays.push(play)
      return play
    }
    const variants: Variant[] = []
    // Each play's numbers said as it ends: a run stopped before its report keeps what it measured.
    const keep = (variant: Variant) => {
      console.error(variantLine(variant))
      variants.push(variant)
    }
    // The cuts whose stopped shader never played: left out of the steps, named in the report.
    const failed: string[] = []
    // The shader whole between every two cuts: a machine that drifts mid-way shows in them.
    keep(numbersOf(await run(null), pass, null))
    for (const cut of cuts) {
      console.error(`dissect: cut ${cut}`)
      let played: Variant
      try {
        played = numbersOf(await run(cut), pass, cut)
      } catch (error) {
        console.error(`[bench] dissect: cut ${cut} left out: ${String(error).slice(0, 200)}`)
        failed.push(cut)
        continue
      }
      keep(played)
      keep(numbersOf(await run(null), pass, null))
    }
    const kept = cuts.filter((c) => !failed.includes(c))
    if (!kept.length)
      throw new Error(`BENCH_DISSECT: no cut of "${pass}" played (${failed.join(', ')})`)
    const result = stepsOf(kept, variants)
    const stem = join(out, `${stamp()}-dissect-${pass.replace(/\W+/g, '-')}`)
    // What its plays failed: the times of a scene without its physics are not the scene's.
    const errors = [...new Set(plays.flatMap((play) => play.errors))]
    const report = dissectText(pass, segment.name, result, variants, failed)
    const text = [report, ...errorLines(errors)].join('\n')
    writeFileSync(`${stem}.md`, text)
    writeFileSync(
      `${stem}.json`,
      JSON.stringify(
        {
          pass,
          segment: segment.name,
          module: hash,
          cuts: kept,
          failed,
          errors,
          ...result,
          variants,
        },
        null,
        1,
      ),
    )
    return { stem, text, errors }
  } finally {
    rmSync(scenario, { force: true })
  }
}
