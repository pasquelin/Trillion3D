// The cost proof's rule of growth (#1598): no kind of work grows faster than the cubes from the
// reference world, the smallest where every mechanism of a large scene already runs — the placement
// tree, its levels, its shadow classes (`costPage.ts`, `REFERENCE`) —, so the rule never asks the
// engine to run them where they do nothing.
import { workKey, type Work } from './passWork.ts'

/** A kind of work, as a failure names it. */
export const named = ({ pass, program, kind, calls, size }: Work) =>
  `${pass} | ${program || '(no program)'} | ${kind}: ${size} in ${calls} calls`

/** Each kind of the many world's work past `counts.many / counts.reference` times the reference
 *  world's — none, where the reference makes none of it or no work of that kind at all —, in words. */
export function growthFailures(
  works: { many: readonly Work[]; reference: readonly Work[] },
  counts: { many: number; reference: number },
) {
  const { many, reference } = counts
  const base = new Map(works.reference.map((w) => [workKey(w), w.size]))
  return works.many.flatMap((more) => {
    const single = base.get(workKey(more)) ?? 0
    return more.size * reference > many * single
      ? [
          `with ${many} cubes, ${named(more)}: past ${many} / ${reference} times ${reference} cubes' ${single}`,
        ]
      : []
  })
}
