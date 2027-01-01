import { hardwareRayTracing } from '../rays/hardwareRayTracing.ts'
import { rootsRevision } from '../../geometry/selection/rootsRevision.ts'
import { surfaceJournals } from '../../geometry/pages/surfaceWrites.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import type { TrackedRoot } from '../distanceField/objectTracker.ts'
import { sharedHead } from '../distanceField/joinedRoots.ts'

/** What a sync polls: no placement, or all. */
export const POLL_NONE = 0,
  POLL_ALL = 2
/** What a sync polls where roots alone were written: the placements of those written since the
 *  last poll, what a caller reads as neither of the others. */
const POLL_WRITTEN = 1

/**
 * What the placements last read, so that a sync does again only what may have changed: the roots' list, read as a
 * whole when it is another (`changed`), and the poll of the placements held, due when what it reads moved since
 * (`due`, then `polled`): the roots' worlds, flags and marks (`rootsRevision`), their objects' light groups (the
 * caller's count), how the rays are traced (`hardwareRayTracing`), and the surfaces they wear, by the journal of
 * their writes (`surfaceJournals`, opened at the first sync and closed by `dispose`). Where only roots were
 * written, the writes from `since` to `seen.roots`, less one, name the placements to poll.
 */
export function createReading() {
  let list: readonly TrackedRoot[] | undefined
  let count = -1
  let shape = NaN
  const polled = { roots: NaN, channels: NaN, hardware: false }
  const seen = { roots: NaN, hardware: false }
  let written: Set<PageSurface> | undefined
  return {
    seen,
    /** The roots' revision the last poll was done at. */
    since: () => polled.roots,
    /** Whether `roots` at `epoch` is another list than the one last read; it is the one read from now. */
    changed(roots: readonly TrackedRoot[], epoch: number) {
      if (roots === list && roots.length === count && epoch === shape) return false
      list = roots
      count = roots.length
      shape = epoch
      return true
    },
    /** Whether `roots` at `epoch` is the list last read, grown: its first roots stand, others follow them. */
    grown: (roots: readonly TrackedRoot[], epoch: number) =>
      roots === list && roots.length > count && epoch === shape,
    /** How many roots `roots` at `epoch` has in common with the list last read, where it differs by its stand-ins
     *  alone (`sharedHead`); -1 where it is another. */
    shared: (roots: readonly TrackedRoot[], epoch: number) =>
      epoch === shape ? sharedHead(list, count, roots) : -1,
    /** What must be polled: all where `reread`, the list was read again, or where the surfaces, the
     *  channels or the rays moved; the placements of the roots written alone where only they moved. */
    due(reread: boolean, channels: number) {
      written ??= surfaceJournals.open()
      seen.roots = rootsRevision()
      seen.hardware = hardwareRayTracing()
      if (
        reread ||
        written.size > 0 ||
        channels !== polled.channels ||
        seen.hardware !== polled.hardware
      )
        return POLL_ALL
      return seen.roots !== polled.roots ? POLL_WRITTEN : POLL_NONE
    },
    /** The poll `due` asked for is done, at `channels`: read only then, so a poll that throws is
     *  taken again. An empty journal is left as it is: emptying a set makes it a new table. */
    polled(channels: number) {
      if (written?.size) written.clear()
      polled.roots = seen.roots
      polled.channels = channels
      polled.hardware = seen.hardware
    },
    dispose() {
      if (written) surfaceJournals.close(written)
      written = undefined
    },
  }
}
