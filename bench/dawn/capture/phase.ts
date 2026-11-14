// The phase a capture is drawn at (#1598), as the poses say the world it is of: the indices the
// image draws from (`world.diagnostic.sequences()`) — what has arrived, the clocks, the noise's and
// the jitter's ranks, the feedback's rotation —, read before the capture. Two live plays of one
// scenario on a fixed time step draw one image at a capture only where every one agrees: a run whose
// plays disagree ends by name on the first index that differs, before any capture is judged, so a
// floor names its own cause.

import type { ImageSequences } from '../../../packages/sdk-browser/src/frame/render/imageSequences.ts'

/** A world whose sequences the bench reads: the engine's indices (`ImageSequences`), each a
 *  number. */
type Sequenced = {
  diagnostic: { sequences(): Readonly<Record<keyof ImageSequences, number>> | null }
}

/** `key=value` of each index, in the engine's order: what has arrived first, the sequences last.
 *  None before the world's session opened, or from an engine that reads none. */
export function phaseOf(world: Sequenced) {
  const read = (world.diagnostic as Partial<Sequenced['diagnostic']> | undefined)?.sequences?.()
  if (!read) return undefined
  return Object.entries(read)
    .map(([key, value]) => `${key}=${Number.isInteger(value) ? value : value.toFixed(6)}`)
    .join(' ')
}

/** The first index of `phase` that differs from `other`'s, with both values; `null` none. */
export function firstDiffering(phase: string, other: string) {
  const theirs = new Map(other.split(' ').map((word) => word.split('=') as [string, string]))
  for (const word of phase.split(' ')) {
    const [key, value] = word.split('=')
    if (theirs.get(key) !== value) return { key, value, other: theirs.get(key) ?? '—' }
  }
  return null
}

/** A capture as the phase check reads it. */
type Phased = { shot: string; phase?: string }

/** Where the plays past the first drew a capture at another phase than the first play's: one line a
 *  capture, the play, the camera and the first index that differs. A capture bearing no phase — a
 *  run file older than it — differs from none. */
export function phaseMismatches(plays: readonly (readonly Phased[] | undefined)[]) {
  const first = new Map((plays[0] ?? []).map(({ shot, phase }) => [shot, phase]))
  return plays.slice(1).flatMap((play, at) =>
    (play ?? []).flatMap(({ shot, phase }) => {
      const other = first.get(shot)
      const differs = phase && other ? firstDiffering(phase, other) : null
      return differs ? [{ play: at + 2, shot, ...differs }] : []
    }),
  )
}

/** Refuses by name a run whose live plays drew a capture at two phases (`phaseMismatches`): the
 *  count of captures by the first index that differs, and the first dozen. */
export function refuseOtherPhases(plays: readonly (readonly Phased[] | undefined)[]) {
  const differ = phaseMismatches(plays)
  if (!differ.length) return
  const byKey = new Map<string, number>()
  for (const { key } of differ) byKey.set(key, (byKey.get(key) ?? 0) + 1)
  const keys = [...byKey].map(([key, count]) => `${key} (${count})`).join(', ')
  const lines = differ
    .slice(0, 12)
    .map(
      ({ play, shot, key, value, other }) =>
        `play ${play}, ${shot}: ${key} ${value}, play 1 ${other}`,
    )
  throw new Error(
    `BENCH_GHOST_PHASE: ${differ.length} captures drawn at another phase than play 1's; the first index that differs: ${keys}\n${lines.join('\n')}`,
  )
}
