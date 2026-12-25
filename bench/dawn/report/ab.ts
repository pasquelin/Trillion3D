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
import { stamp, type BenchOptions } from '../runs/options.ts'
import type { BenchPlay } from '../runs/play.ts'
import { engineName } from '../page/engineRoot.ts'
import { abSides, playSide } from './abSides.ts'
import { errorLines, heldAny, ms, percent, sideErrors } from './reportText.ts'
import { table } from '../../core/table.ts'
import { judgeShots } from '../truth/judge.ts'
import type { TruthRecord } from '../truth/record.ts'
import { truthSection } from '../truth/truthText.ts'
import { refuseAbCensus, refuseSideRefusals, sideCensus } from './abPairs.ts'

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

/** The segments' comparisons of the rounds `a` and `b` (plays of A and of B, in round order): no
 *  verdict on any where a play of either had an error (`errors`, `sideErrors`) — the sides did not
 *  play one scene. */
export function compareRounds(
  a: readonly BenchPlay[],
  b: readonly BenchPlay[],
  least: number,
  errors: readonly string[] = sideErrors({ a, b }),
) {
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
      if (errors.length)
        return { ...counted, failed: `a play had an error, ${errors[0]} (see Errors)` }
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
  const stem = join(out, `${stamp()}-ab-${options.name}`)
  // Each side's engine and page, the one scenario every play reads (`abSides`).
  const played = abSides(options, sides, stem)
  const { engines } = played
  const [a, b] = engines.map(({ root }) => root)
  const plays = { a: [] as BenchPlay[], b: [] as BenchPlay[] }
  // A play that fails ends the rounds, not the verdict: the rounds both sides finished are kept.
  let stopped = ''
  rounds: for (let round = 0; round < rounds; round++) {
    // The order flips every round: neither side always runs first on a cold GPU.
    for (const side of round % 2 ? (['b', 'a'] as const) : (['a', 'b'] as const)) {
      console.error(`ab: round ${round + 1}/${rounds}, ${side.toUpperCase()}`)
      const report = join(out, `${stamp()}-ab-${side}${round + 1}.json`)
      try {
        plays[side].push(await playSide(options, played, side === 'a' ? 0 : 1, report, !!truths))
      } catch (error) {
        // A page that moved while the run played ends it: the rounds would measure the edit.
        if ((error as Error).message.startsWith('BENCH_INPUT_MOVED')) throw error
        stopped = `round ${round + 1} stopped: ${(error as Error).message}`
        break rounds
      }
    }
  }
  const done = Math.min(plays.a.length, plays.b.length)
  if (done < 2) throw new Error(`BENCH_AB: ${stopped || 'fewer than two rounds'}`)
  // Those of a round one side alone finished included.
  const errors = sideErrors(plays)
  plays.a.length = plays.b.length = done
  const results = compareRounds(plays.a, plays.b, least, errors)
  const judged = truths ? sideTruths(plays, truths) : []
  const named: [string, string] = [engineName(engines[0]), engineName(engines[1])]
  // What each side drew in its first round: a verdict on times is never read without it.
  const drawn = sideCensus(plays.a[0], plays.b[0])
  const text = [
    abText(options, named, results, done, least, stopped, played.inputs),
    ...drawn.lines,
    ...judged,
    ...errorLines(errors),
  ].join('\n')
  writeFileSync(`${stem}.md`, text)
  const inputs = played.inputs
  writeFileSync(
    `${stem}.json`,
    JSON.stringify(
      { sides: [a, b], engines, inputs, rounds: done, stopped, least, results, errors },
      null,
      1,
    ),
  )
  // Sides that could not draw the same, or drew two scenes, end by name, their report written first.
  refuseSideRefusals(drawn.refused)
  refuseAbCensus(drawn.moved)
  return { stem, text, results, errors }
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
  inputs: readonly string[] = [],
) {
  return [
    `# A/B — ${options.name}, scenario ${options.scenario.name}`,
    '',
    `A: ${sides[0]}`,
    `B: ${sides[1]}`,
    ...inputs,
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
