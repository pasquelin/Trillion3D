// The share of a crate's Rust tests one CI runner runs (`.github/workflows/quality.yml`): the
// runners list the same tests and each takes every nth, so that the slow ones, neighbours in the
// list, spread over all of them.

/** One of `count` runs that share a list, `index` counted from 1. */
export interface Share {
  index: number
  count: number
}

/** Reads `<index>/<count>` (`2/4`: the second of four shares); undefined asks for every test. */
export function readShare(text: string | undefined): Share | undefined {
  if (text === undefined || text === '') return undefined
  const [, index, count] = (/^(\d+)\/(\d+)$/.exec(text) ?? []).map(Number)
  if (!index || !count || index > count)
    throw new Error(`TRILLION3D_TEST_SHARD is "${text}": expected <index>/<count>, from 1/<count>.`)
  return { index, count }
}

/** The test names of a `cargo test -- --list --format terse`, each once: two test programs of a
 *  crate may hold the same name, and the name then runs in both. A
 *  crate that lists none, or a documentation test, whose name `rustdoc` cuts at its spaces so that
 *  no filter finds it, is refused: it would pass without being run. */
export function listedTests(output: string): string[] {
  const names = output.split('\n').flatMap((line) => /^(.+): test$/.exec(line.trimEnd())?.[1] ?? [])
  if (!names.length) throw new Error('Cargo listed no test: the listing is not read any more.')
  const spaced = names.find((name) => /\s/.test(name))
  if (spaced)
    throw new Error(`"${spaced}" cannot be shared: write this documentation test as a unit test.`)
  return [...new Set(names)]
}

/** The tests of `names` that share `index` of `count` runs. */
export const shareOf = (names: readonly string[], share: Share) =>
  names.filter((_, position) => position % share.count === share.index - 1)
