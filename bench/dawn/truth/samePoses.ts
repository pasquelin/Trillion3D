// Whether the plays of a path reached the same world at each frame they captured (#1598): a live
// play is held to its reference only there, and two live plays of one path must. The ragdoll runs
// on a physics worker, its answers waited for between frames (`bench/kit/worker.ts`): this is the
// proof that the bench plays it the same twice, frame for frame, or the name of the frame it did not.
import type { Capture } from './judge.ts'
import type { TruthRecord } from './record.ts'

/**
 * Where `plays` did not reach the world of `references` (a reference play's records, when the run
 * is held to one) nor, past the first, the first play's world: one line a capture, naming the play,
 * the camera and both digests (`../capture/poses.ts`). A capture or a record bearing no digest — a
 * run file older than it — differs from none.
 */
export function poseMismatches(
  plays: readonly (readonly Capture[] | undefined)[],
  references?: ReadonlyMap<string, TruthRecord> | null,
) {
  const first = new Map((plays[0] ?? []).map(({ shot, poses }) => [shot, poses]))
  return plays.flatMap((play, at) =>
    (play ?? []).flatMap(({ shot, poses }) => {
      const against: [string, string | undefined][] = [
        ['the reference', references?.get(shot)?.poses],
        ['play 1', at ? first.get(shot) : undefined],
      ]
      return against
        .filter(([, other]) => poses && other && other !== poses)
        .map(([whose, other]) => `play ${at + 1}, ${shot}: ${poses}, ${whose} ${other}`)
    }),
  )
}

/** Refuses by name a run whose plays did not reach one world (`poseMismatches`): their images are
 *  of two instants, and what tells them apart is no memory of the image. */
export function refuseOtherWorlds(
  plays: readonly (readonly Capture[] | undefined)[],
  references?: ReadonlyMap<string, TruthRecord> | null,
) {
  const differ = poseMismatches(plays, references)
  if (differ.length)
    throw new Error(
      `BENCH_GHOST_POSES: ${differ.length} captures of another world than the one held to (poses as nodes:digest):\n${differ.slice(0, 12).join('\n')}`,
    )
}
