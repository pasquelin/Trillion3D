// The verdict of one measure of the parity matrix (#1598): ours against the compared run, where a
// lower value is better (a frame time, a noise share, a trail, images to settle). Equal within a
// share of the compared run's value or a fixed amount, whichever is larger, so a tiny value is not
// called twice as bad for a hair; else better or worse, by the ratio of the two.

type Verdict = 'better' | 'equal' | 'worse'

/** A measure judged: the two values, ours over the compared run's, and the verdict; `null` where one
 *  side has no value. */
export type Judged = {
  ours: number | null
  reference: number | null
  ratio: number | null
  verdict: Verdict | null
}

/** How far apart two values may be and still be equal: a share of the compared run's, or an amount. */
type Tolerance = { relative: number; absolute: number }

/** The tolerance of each measure: a frame time within 5 % or 0.3 ms; a noise share within 15 % or
 *  0.2 point; a trail's mean move within 15 % or half a level; images to settle within 2. */
export const TOLERANCES = {
  frameMs: { relative: 0.05, absolute: 0.3 },
  share: { relative: 0.15, absolute: 0.002 },
  levels: { relative: 0.15, absolute: 0.5 },
  frames: { relative: 0, absolute: 2 },
} as const satisfies Record<string, Tolerance>

/** Ours against the compared run where lower is better. */
export function judgeLower(
  ours: number | null | undefined,
  reference: number | null | undefined,
  { relative, absolute }: Tolerance,
): Judged {
  const [a, b] = [ours ?? null, reference ?? null]
  if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b))
    return { ours: a, reference: b, ratio: null, verdict: null }
  const ratio = b > 0 ? a / b : null
  const room = Math.max(relative * Math.abs(b), absolute)
  const verdict = Math.abs(a - b) <= room ? 'equal' : a < b ? 'better' : 'worse'
  return { ours: a, reference: b, ratio, verdict }
}

/** A judged measure in a few words: `worse (2.10×: 0.042 against 0.020)`. */
export function verdictText({ verdict, ratio, ours, reference }: Judged, digits = 3) {
  if (!verdict) return 'n/a'
  const values = `${ours!.toFixed(digits)} against ${reference!.toFixed(digits)}`
  return verdict === 'equal' || ratio === null
    ? `${verdict} (${values})`
    : `${verdict} (${ratio.toFixed(2)}×: ${values})`
}
