// The cost proof's rule of growth (#1598): no kind of work grows faster than the cubes from a base
// world to a larger one. From the smallest world where every mechanism of a large scene already runs
// — the placement tree, its levels, its shadow classes (`costPage.ts`, `REFERENCE`) —, a kind the
// base makes none of is held to none; from one cube up to that world, those mechanisms open, each
// named with the most it may cost there (`Opened`): the engine is never asked to run them where they
// do nothing, nor left to run them at any price where they begin.
import { workKey, type Work } from './passWork.ts'

/** A kind of work, as a failure names it. */
export const named = ({ pass, program, kind, calls, size }: Work) =>
  `${pass} | ${program || '(no program)'} | ${kind}: ${size} in ${calls} calls`

/** A kind of work the larger world opens and the base makes none of: how its program ends, and the
 *  most of it that world may make. */
export type Opened = { program: string; most: number }

/** Each kind of work of `works.more`, a world of `counts.more` cubes, past `counts.more / counts.base`
 *  times that of `works.base` — none, where that world makes none of it or no work of that kind at
 *  all, but for what `opened` names, held to its own most —, in words. */
export function growthFailures(
  works: { more: readonly Work[]; base: readonly Work[] },
  counts: { more: number; base: number },
  opened: readonly Opened[] = [],
) {
  const { more, base } = counts
  const sizes = new Map(works.base.map((w) => [workKey(w), w.size]))
  return works.more.flatMap((work) => {
    const single = sizes.get(workKey(work)) ?? 0
    const most = single
      ? 0
      : (opened.find((kind) => work.program.endsWith(kind.program))?.most ?? 0)
    return work.size > most && work.size * base > more * single
      ? [
          `with ${more} cubes, ${named(work)}: past ${more} / ${base} times ${base} cubes' ${single}` +
            (most ? `, or the ${most} it opens at` : ''),
        ]
      : []
  })
}
