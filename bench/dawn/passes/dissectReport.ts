// What the cut variants of a pass say: each one's frame time and the pass's own, the difference
// between one cut and the next being the cost of the code between them. Two whole runs, one at each
// end, say how far the machine drifted meanwhile: a step smaller than that is noise.
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { errorLines, ms } from '../report/reportText.ts'
import { table } from '../../core/table.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'

/** One variant's numbers, medians over its frames: `cut` null is the shader whole. */
export type Variant = { cut: string | null; frameMs: number; passMs: number; iqrMs: number }
/** The cost of the code from one cut to the next. */
type Step = { from: string; to: string; frameMs: number; passMs: number; noise: boolean }

/** The steps of `cuts` (in shader order) from the variants measured: the whole shader first and
 *  after each cut, one variant a cut. The first cut's own time is the base — the launch, and what it keeps. */
export function stepsOf(cuts: readonly string[], variants: readonly Variant[]) {
  const whole = variants.filter((v) => v.cut === null)
  const by = new Map(variants.filter((v) => v.cut !== null).map((v) => [v.cut!, v]))
  // The whole shader was played between cuts: how far those plays spread is how far the machine went.
  const wholes = whole.map((v) => v.frameMs)
  const drift = maxOf(wholes) - minOf(wholes)
  const base = mean(wholes)
  const wholePass = mean(whole.map((v) => v.passMs))
  const points = [
    ...cuts.map((c) => [c, by.get(c)!] as const),
    ['end', { frameMs: base, passMs: wholePass }] as const,
  ]
  const noise = Math.max(drift, maxOf(variants.map((v) => v.iqrMs / 4)))
  const steps: Step[] = points.map(([to, v], i) => {
    const before = i ? points[i - 1][1] : { frameMs: 0, passMs: 0 }
    const from = i ? points[i - 1][0] : 'start'
    const frameMs = v.frameMs - before.frameMs
    return {
      from,
      to,
      frameMs,
      passMs: v.passMs - before.passMs,
      noise: i > 0 && Math.abs(frameMs) < noise,
    }
  })
  return { steps, driftMs: drift, noiseMs: noise, wholeMs: base, wholePassMs: wholePass }
}

/** One variant's numbers on a line, said as its play ends (`dissect.ts`). */
export const variantLine = ({ cut, frameMs, passMs, iqrMs }: Variant) =>
  `dissect: ${cut === null ? 'whole shader' : `cut ${cut}`} played: frame ${ms(frameMs, 3)} ms, pass ${ms(passMs, 3)} ms, frame middle half ${ms(iqrMs, 3)} ms`

/** What a cut variant runs beyond its segment, said in every report: the cut is made in the shader
 *  as the engine creates it (`dissectHooks.ts`), once, most often while the page loads — a module
 *  made whole then is never made again —, so it cannot wait for the segment dissected. */
export const CUT_FROM_THE_START =
  'A cut variant runs its cut shader from the moment the engine makes it, the loading and the way in to the segment included: what that shader feeds — a residency, a stream, a history — may stand otherwise at the segment than in a play of the shader whole, and the step then counts that too.'

/** The dissect report, as Markdown. */
export function dissectText(
  pass: string,
  segment: string,
  result: ReturnType<typeof stepsOf>,
  variants: readonly Variant[],
  failed: readonly string[] = [],
  errors: readonly string[] = [],
) {
  const total = result.wholePassMs || 1
  const left = failed.length
    ? ` The cuts ${failed.join(', ')} never played (their stopped shader failed): their steps are merged into the next.`
    : ''
  return [
    `# Dissect — ${pass}, segment ${segment}`,
    '',
    `The pass takes ${ms(result.wholePassMs, 3)} ms of a ${ms(result.wholeMs)} ms frame. Each cut variant ran the shader up to a named point; a step is the difference between a cut and the one before. Drift between the two whole runs: ${ms(result.driftMs, 3)} ms; steps under ${ms(result.noiseMs, 3)} ms are noise.${left}`,
    '',
    CUT_FROM_THE_START,
    '',
    table(
      ['step', 'frame ms', 'pass ms', 'share of pass', ''],
      result.steps.map((s) => [
        `${s.from} → ${s.to}`,
        ms(s.frameMs, 3),
        ms(s.passMs, 3),
        `${((s.passMs / total) * 100).toFixed(0)} %`,
        s.noise ? 'noise' : '',
      ]),
    ),
    '',
    table(
      ['variant', 'frame ms', 'pass ms', 'frame middle half ms'],
      variants.map((v) => [v.cut ?? 'whole', ms(v.frameMs, 3), ms(v.passMs, 3), ms(v.iqrMs, 3)]),
    ),
    '',
    ...errorLines(errors),
  ].join('\n')
}
