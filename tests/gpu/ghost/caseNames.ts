// The cases a ghost proof plays alone (#1773). `TRILLION3D_GHOST_CASES` names them, commas between, each whole or by its first words
// (`both`, `both-normal`, `both-normal-12`): the few cases a comparison between two trees turns on, for minutes of the card. The bounds are
// those of the whole proof, and the run says it is a part of it: it proves the cases it names, never the chart.

/** The names `word` holds; null, none: every case is played. */
export function caseNames(word: string | undefined) {
  const names = (word ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean)
  return names.length ? names : null
}

/** The cases of `cases` that `names` asks, in their order; each where it is null. A name of no case is refused: the run would pass having
 *  read less than it was asked. */
export function askedCases<C extends { name: string; speed: string; cadence: number }>(
  cases: readonly C[],
  names: readonly string[] | null,
) {
  if (!names) return [...cases]
  const called = ({ name, speed, cadence }: C) => `${name}-${speed}-${cadence}`
  const asks = (name: string, each: C) => `${called(each)}-`.startsWith(`${name}-`)
  for (const name of names)
    if (!cases.some((each) => asks(name, each)))
      throw new Error(
        `TRILLION3D_GHOST_CASES=${name} names no case of this regime (${cases.map(called).join(', ')}): name its own by TRILLION3D_GHOST_REGIME`,
      )
  return cases.filter((each) => names.some((name) => asks(name, each)))
}
