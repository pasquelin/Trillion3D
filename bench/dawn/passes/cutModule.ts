// The module of a pass a dissect cuts (`dissect.ts`), among those its listing play saw.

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
