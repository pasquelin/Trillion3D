// How the deformation's reflection proofs weigh a reading against what it must show: per colour, within the family's tolerance
// (`TOLERANCE`, `runtimeFamilyExpect.ts`) — off by more than its absolute floor, by a share of the larger of the two past its
// relative bound —, and, against two references at once, on the pixels that tell them apart (`bank-track.gpu.ts`,
// `deformed-reflection.gpu.ts`).
import { TOLERANCE } from './runtimeFamilyExpect.ts'

/** Whether the colours `a` and `b` differ past the tolerance. */
export const differ = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  [0, 1, 2].some(
    (m) =>
      Math.max(0, Math.abs(a[m] - b[m]) - TOLERANCE.absolute) /
        Math.max(a[m], b[m], TOLERANCE.absolute) >
      TOLERANCE.relative,
  )

/** The RGB of grid pixel `k` of `samples`. */
const rgb = (samples: readonly number[], k: number) => samples.slice(3 * k, 3 * k + 3)

/**
 * A reading `got` against the reading of the deformation's rigid twin `twin` and of the same scene at rest `rest`, grid pixel by
 * grid pixel: the pixels where either twin or rest shows something (`lit`) and the share of them where `got` matches the twin; the
 * pixels where the twin and the rest differ (`telling`), the share of them where `got` matches the twin and where it matches the
 * rest.
 */
export function againstTwin(
  got: readonly number[],
  twin: readonly number[],
  rest: readonly number[],
) {
  let lit = 0,
    litMatched = 0,
    telling = 0,
    twinMatched = 0,
    restMatched = 0
  for (let k = 0; 3 * k < twin.length; k++) {
    const [g, t, r] = [rgb(got, k), rgb(twin, k), rgb(rest, k)]
    const shows = [...t, ...r].some((v) => v > TOLERANCE.absolute)
    if (shows) {
      lit++
      if (!differ(g, t)) litMatched++
    }
    if (!differ(t, r)) continue
    telling++
    if (!differ(g, t)) twinMatched++
    if (!differ(g, r)) restMatched++
  }
  const share = (n: number, of: number) => (of ? n / of : 1)
  return {
    lit,
    litRate: share(litMatched, lit),
    telling,
    twinRate: share(twinMatched, telling),
    restRate: share(restMatched, telling),
  }
}
