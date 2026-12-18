// The visible law's command line read before the bench lock is taken (#1618, `run.ts`), and the
// verdict on a path once played. Pure.
import { REGIMES, PATH_FRAMES, type Regime } from './scene.ts'
import { frameRange } from './watch.ts'
import type { PathResult } from './play.ts'

/** The most seeds one run plays. */
const MOST_SEEDS = 256

/** `a-b` or `a,b,c`: the seeds it names, each a whole number, refused by name otherwise. */
export function seedsOf(text: string) {
  const range = /^(\d+)-(\d+)$/.exec(text)
  const seeds = range
    ? Array.from(
        { length: Number(range[2]) - Number(range[1]) + 1 },
        (_, k) => Number(range[1]) + k,
      )
    : /^\d+(,\d+)*$/.test(text)
      ? text.split(',').map(Number)
      : []
  if (!seeds.length || seeds.length > MOST_SEEDS)
    throw new Error(
      `VISIBLE_LAW: --seeds takes <a-b> or <a,b,…>, 1 to ${MOST_SEEDS} seeds, not ${text}`,
    )
  return seeds
}

/** The regimes `text` names, refused by name where one is unknown. */
export function regimesOf(text: string) {
  const regimes = text.split(',') as Regime[]
  for (const regime of regimes)
    if (!REGIMES.includes(regime))
      throw new Error(`VISIBLE_LAW: no regime ${regime}; one of ${REGIMES.join(', ')}`)
  return regimes
}

/** `--dump-frames`: a range, which writes under `--dump` alone. */
export function dumpFramesOf(text: string | undefined, dump: string | undefined) {
  if (text === undefined) return undefined
  if (!dump) throw new Error('VISIBLE_LAW: --dump-frames writes under --dump <dir>: name one')
  frameRange(text)
  return text
}

/** The frames of a path the engine may show no image of their own pose for before the path fails:
 *  one in twenty. Past that the law judged too little of the path to call it held, and the engine
 *  dropped frames as the view moved — a stall the law names rather than hides. */
export const UNPAIRED_MOST = Math.floor(PATH_FRAMES / 20)

/** Why a path fails, each said in words; none for a path that holds: it ended without its result,
 *  judged no frame, left too many frames unjudged (`UNPAIRED_MOST`), showed an image the engine said
 *  was new while it was the one before (`staleShown`), or missed an object. */
export function failuresOf(result: PathResult) {
  const failures: string[] = []
  if (result.ended) failures.push(result.ended)
  if (!result.frames) failures.push('no frame judged')
  if (result.unpaired.length > UNPAIRED_MOST)
    failures.push(`${result.unpaired.length} frames unjudged, past ${UNPAIRED_MOST}`)
  if (result.staleShown.length) failures.push(`${result.staleShown.length} stale images shown`)
  if (result.missing.length) failures.push(`${result.missing.length} objects missing`)
  return failures
}
