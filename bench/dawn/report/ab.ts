// `run.ts <page> --ab <checkout A> <checkout B>`: is B faster than A, or is it noise? The same page
// (the bench's own, so the two sides play one scene), the same scenario, plays that alternate the two
// engines round after round — A B, B A, A B… — so what the machine drifts by between rounds falls on
// both. Each play is a fresh process; each round's difference is B − A; the verdict reads its
// interval (`abStats.ts`), on the frame's GPU time of every measured segment, a round where either
// side held a frame of it empty, read none of its frames whole, or drew none of it, left out and
// named in its row (`roundsCell`).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { measureOutput } from '../../core/paths.ts'
import { compare, type Comparison } from './abStats.ts'
import { childArgs } from '../runs/childArgs.ts'
import { stamp, type BenchOptions } from '../runs/options.ts'
import type { BenchPlay } from '../runs/play.ts'
import { playChild } from '../runs/playChild.ts'
import { benchEngine, engineName } from '../page/engineRoot.ts'
import { heldAny, ms, percent } from './reportText.ts'
import { table } from '../../core/table.ts'
import { judgeShots } from '../truth/judge.ts'
import type { TruthRecord } from '../truth/record.ts'
import { truthSection } from '../truth/truthText.ts'

/** One play of `root`'s engine on `page`: its numbers. A verdict reads times, so no image is taken, none left behind
 *  — unless `report` names where the play's images go (`abImages`). */
function play(options: BenchOptions, page: string, root: string, report: string, images = false) {
  return playChild(
    [
      page,
      '--scenario',
      options.scenarioArg,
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
}

/** A segment's comparison, or why it has none — a verdict lost on one segment is not the others' —;
 *  the rounds it read, and the plays of each side, A's then B's, that held a frame of it empty,
 *  then those that read none of its frames whole, then those that drew none of it, their rounds
 *  left out. */
type SegmentResult = ((Comparison & { name: string }) | { name: string; failed: string }) & {
  read: number
  held: [a: number, b: number]
  unread: [a: number, b: number]
  still: [a: number, b: number]
}

/** A play's numbers of a segment, none where it has no such segment. */
type Numbers = BenchPlay['segments'][number]['numbers'] | undefined

/** A play's time of a segment, as a round reads it: the median of its frame's GPU time; none where
 *  it drew no time, or held a frame empty — its times not to be read (`heldEmpty`), as its report
 *  strikes them —, so `compare` leaves the round out. */
const roundMs = (numbers: Numbers) =>
  numbers && !heldAny(numbers.heldEmpty) ? (numbers.gpuMs?.median ?? Number.NaN) : Number.NaN

/** How many of a side's plays held a frame of the segment empty (`heldAny`). */
const heldPlays = (numbers: readonly Numbers[]) =>
  numbers.filter((one) => heldAny(one?.heldEmpty)).length

/** How many of a side's plays drew frames of the segment, held none empty, and read none whole: no
 *  GPU time, its frames left out (`roundNumbers`' `notWhole`, the play's doubts say why). */
const unreadPlays = (numbers: readonly Numbers[]) =>
  numbers.filter((one) => one && !heldAny(one.heldEmpty) && one.drawn > 0 && !one.gpuMs).length

/** How many of a side's plays drew no frame of the segment and held none empty: its still image
 *  held from before it (`heldFrom`), or no such segment — no time to read. */
const stillPlays = (numbers: readonly Numbers[]) =>
  numbers.filter((one) => !heldAny(one?.heldEmpty) && !one?.drawn).length

/** The rounds a segment's verdict read of the `played`, then the plays each side held a frame of it
 *  empty in, then those that read none of its frames whole, then those that drew none of it, whose
 *  rounds it left out: a verdict on fewer rounds than played says why. */
export function roundsCell(
  {
    read,
    held: [heldA, heldB],
    unread: [unreadA, unreadB],
    still: [stillA, stillB],
  }: SegmentResult,
  played: number,
) {
  const why = [
    heldA ? `A held ${heldA}` : '',
    heldB ? `B held ${heldB}` : '',
    unreadA ? `A no whole frame ${unreadA}` : '',
    unreadB ? `B no whole frame ${unreadB}` : '',
    stillA ? `A drew none ${stillA}` : '',
    stillB ? `B drew none ${stillB}` : '',
  ].filter(Boolean)
  return `${read} of ${played}${why.length ? ` (${why.join(', ')})` : ''}`
}

/** A play's numbers of the segment `name`, none where it has no such segment. */
const numbersOf = (play: BenchPlay, name: string): Numbers =>
  play.segments.find((s) => s.name === name)?.numbers

/** The segments' comparisons of the rounds `a` and `b` (plays of A and of B, in round order). */
export function compareRounds(a: readonly BenchPlay[], b: readonly BenchPlay[], least: number) {
  return a[0].segments
    .filter((segment) => segment.measured)
    .filter((segment) =>
      // A held image draws nothing to time: no play of either side drew a frame of it, no row.
      [...a, ...b].some((p) => (numbersOf(p, segment.name)?.drawn ?? 0) > 0),
    )
    .map((segment): SegmentResult => {
      const of = (plays: readonly BenchPlay[]) => plays.map((p) => numbersOf(p, segment.name))
      const [numbersA, numbersB] = [of(a), of(b)]
      const [timesA, timesB] = [numbersA.map(roundMs), numbersB.map(roundMs)]
      // The rounds `compare` reads: a time on both sides.
      const both = (time: number, k: number) => Number.isFinite(time) && Number.isFinite(timesB[k])
      const read = timesA.filter(both).length
      const held: [number, number] = [heldPlays(numbersA), heldPlays(numbersB)]
      const unread: [number, number] = [unreadPlays(numbersA), unreadPlays(numbersB)]
      const still: [number, number] = [stillPlays(numbersA), stillPlays(numbersB)]
      const counted = { name: segment.name, read, held, unread, still }
      try {
        return { ...counted, ...compare(timesA, timesB, least) }
      } catch (error) {
        return { ...counted, failed: (error as Error).message }
      }
    })
}

/** Each side's plays held to `truths` (`--truth-from`): per segment, each camera's FLIP in every
 *  round of the side, their median and spread — one section a side. */
function sideTruths(plays: { a: BenchPlay[]; b: BenchPlay[] }, truths: Truths) {
  return (['a', 'b'] as const).flatMap((side) =>
    truthSection(
      plays[side][0].segments.map(({ name }) => ({
        name,
        truth: judgeShots(
          plays[side].map((p) => p.segments.find((s) => s.name === name)?.captures),
          truths,
        ),
      })),
      `## Truth — ${side.toUpperCase()}`,
    ),
  )
}

type Truths = ReadonlyMap<string, TruthRecord>

/** Plays the rounds and writes the verdict; resolves to its text and path. Given `truths`, the
 *  plays capture their cameras and each side is held to them (`sideTruths`). */
export async function abTest(
  options: BenchOptions,
  sides: [string, string],
  rounds: number,
  least: number,
  truths: Truths | null = null,
) {
  if (!options.scenario.segments.some((segment) => segment.measure !== false))
    throw new Error(`BENCH_AB: the scenario ${options.scenario.name} measures no segment`)
  const out = measureOutput('bench-gpu')
  mkdirSync(out, { recursive: true })
  // Each side a checkout, or a commit exported for the run; `--dirty` is a checkout's alone.
  const engines = sides.map((side) => benchEngine(side, { dirty: options.dirtyOk, dirtyOk: false }))
  const [a, b] = engines.map(({ root }) => root)
  const page = options.file
  const plays = { a: [] as BenchPlay[], b: [] as BenchPlay[] }
  // A play that fails ends the rounds, not the verdict: the rounds both sides finished are kept.
  let stopped = ''
  rounds: for (let round = 0; round < rounds; round++) {
    // The order flips every round: neither side always runs first on a cold GPU.
    for (const side of round % 2 ? (['b', 'a'] as const) : (['a', 'b'] as const)) {
      console.error(`ab: round ${round + 1}/${rounds}, ${side.toUpperCase()}`)
      try {
        plays[side].push(
          await play(
            options,
            page,
            side === 'a' ? a : b,
            join(out, `${stamp()}-ab-${side}${round + 1}.json`),
            !!truths,
          ),
        )
      } catch (error) {
        stopped = `round ${round + 1} stopped: ${(error as Error).message}`
        break rounds
      }
    }
  }
  const done = Math.min(plays.a.length, plays.b.length)
  if (done < 2) throw new Error(`BENCH_AB: ${stopped || 'fewer than two rounds'}`)
  plays.a.length = plays.b.length = done
  const results = compareRounds(plays.a, plays.b, least)
  const judged = truths ? sideTruths(plays, truths) : []
  const named: [string, string] = [engineName(engines[0]), engineName(engines[1])]
  const text = [abText(options, named, results, done, least, stopped), ...judged].join('\n')
  const stem = join(out, `${stamp()}-ab-${options.name}`)
  writeFileSync(`${stem}.md`, text)
  writeFileSync(
    `${stem}.json`,
    JSON.stringify({ sides: [a, b], engines, rounds: done, stopped, least, results }, null, 1),
  )
  return { stem, text, results }
}

const WORDS = { gain: 'REAL GAIN', loss: 'LOSS', noise: 'noise' } as const

/** The verdict as Markdown. */
export function abText(
  options: BenchOptions,
  sides: [string, string],
  results: SegmentResult[],
  rounds: number,
  least: number,
  stopped: string,
) {
  return [
    `# A/B — ${options.name}, scenario ${options.scenario.name}`,
    '',
    `A: ${sides[0]}`,
    `B: ${sides[1]}`,
    ...(stopped ? [`STOPPED EARLY — ${stopped}`, ''] : []),
    `${rounds} rounds played, the two sides alternating; a segment's verdict reads the difference B − A (negative: B is faster) of each round where neither side held a frame of the segment empty, read none of its frames whole or drew none of it — \`rounds\`: those read, of those played, and the plays of each side that held one (\`held\`), read no frame whole (\`no whole frame\`, their doubts say why) or drew none, its still image held (\`drew none\`), their rounds left out —, its mean and 95 % interval. A gain or a loss needs an interval holding no zero and a mean past ${ms(least, 3)} ms; else noise.`,
    '',
    table(
      [
        'segment',
        'rounds',
        'A ms',
        'B ms',
        'B − A ms (mean)',
        '95 % interval ms',
        'relative',
        'verdict',
      ],
      results.map((r) =>
        'failed' in r
          ? [r.name, roundsCell(r, rounds), '—', '—', '—', '—', '—', `NO VERDICT: ${r.failed}`]
          : [
              r.name,
              roundsCell(r, rounds),
              ms(r.aMs),
              ms(r.bMs),
              ms(r.meanMs, 3),
              `${ms(r.lowMs, 3)} … ${ms(r.highMs, 3)}`,
              percent(r.relative),
              WORDS[r.verdict],
            ],
      ),
    ),
    '',
  ].join('\n')
}

/**
 * `--ab-images`: one play of each engine, its images kept — the same scenario, the clock frozen while the
 * pages load (`settleLoading`) and the same frames asked for on both sides, so the two sides' images
 * are the same views, to the extent the engines are deterministic (a noise or a dither the two seed alike) — in `<dir>/a` and `<dir>/b`, under the same names. The pairs are read by
 * `.mesure/chef/abImages.ts`. The frame times of the two plays are listed, one play each: a gain
 * is read by the rounds (`abTest`), not by these.
 */
export async function abImages(options: BenchOptions, sides: [string, string]) {
  if (options.noCapture || options.cpuProfile)
    throw new Error('BENCH_AB: --ab-images takes images: not with --no-capture or --cpu-profile')
  if (!options.scenario.segments.some((segment) => segment.capture))
    throw new Error(`BENCH_AB: the scenario ${options.scenario.name} captures no segment`)
  const engines = sides.map((side) => benchEngine(side, { dirty: options.dirtyOk, dirtyOk: false }))
  const dir = join(measureOutput('bench-gpu'), `${stamp()}-ab-images-${options.name}`)
  const plays = new Map<string, BenchPlay>()
  for (const [k, side] of (['a', 'b'] as const).entries()) {
    const { root } = engines[k]
    mkdirSync(join(dir, side), { recursive: true })
    console.error(`ab-images: ${side.toUpperCase()}`)
    // The images are named after the report: `play-<segment>.png` in the side's folder, the same on both.
    const done = await play(options, options.file, root, join(dir, side, 'play.json'), true)
    plays.set(side, done)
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
    `A: ${engineName(engines[0])}`,
    `B: ${engineName(engines[1])}`,
    '',
    table(['segment', 'A ms', 'B ms'], rows),
    '',
    `Images: ${dir}/a and ${dir}/b. Compare: node .mesure/chef/abImages.ts ${dir}/a ${dir}/b`,
    '',
  ].join('\n')
  writeFileSync(`${dir}/ab-images.md`, text)
  return { dir, text }
}
