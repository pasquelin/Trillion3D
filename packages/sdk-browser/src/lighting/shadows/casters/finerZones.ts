/**
 * THE ZONES THE PLACEMENTS OF A LARGE SHARE ARE KEPT IN, from one arrival of a finer group to the next
 * (`shadowsFollowFiner`, `finerBoxes.ts`): a forest's trees by the cells of a grid (`finerList.ts`),
 * `ZONES` at most. An arrival reads the zones, never the placements.
 *
 * A placement is read when its share is first zoned, when it joins, and when the roots' journal names it
 * (`rootWritten`: a world, a parked flag, a reach, whether it moves). `VISITS` placements at most are read
 * a frame: a share whose placements are not all read yet keeps its arrival named, and the pages that wait
 * keep waiting. A placement that leaves a place leaves its zone as wide as it was; once that, or a journal
 * too long to follow, was said of a share, its placements are read again at its next arrival.
 */
import { rootWorldBox, worldStretch } from '../../../geometry/selection/rootWorld.ts'
import { ANY_RANK, rootsRevision, writtenRank } from '../../../geometry/selection/rootsRevision.ts'
import type { FinerShare } from '../../../geometry/dag/finerPages.ts'
import type { ClusterRoot, PageRec } from '../../../geometry/selection/types.ts'
import { createFinerList, finerListBytes, type FinerList } from './finerList.ts'

/** The zones a share is kept in at most, and the placements past which it is: fewer are read one by one. */
export const ZONES = 1024
/** The placements read a frame at most, all shares together. */
const VISITS = 1024

/** What reads the placements: their roots, and whether one is cached as moving. */
export interface ZoneSource {
  root(w: number): ClusterRoot<PageRec>
  moves(w: number): boolean
}

/** A share's zones and how far its placements are read. */
interface ShareZones {
  /** Each zone's box; its error is the largest stretch of its placements, its radius how far their centres
   *  may lie from its own. */
  readonly list: FinerList
  /** The next placement to read, -1 once all are; the last of the share's known, and how many. */
  at: number
  last: number
  placements: number
  /** A placement changed and was not read: all are read again. That reading was asked by the one before. */
  stale: boolean
  again: boolean
  /** The placements that widened a zone since the first reading. */
  widened: number
}

const world = new Float64Array(6)

/** The world box of `root` grown by its reach into `world`; whether it stands in the scene with one. */
export function placementBox(root: ClusterRoot<PageRec>) {
  const box = root.parked ? undefined : rootWorldBox(root)
  if (!box) return undefined
  const grown = (root.reach ?? 0) * worldStretch(root)
  for (let a = 0; a < 3; a++) {
    world[a] = box[a] - grown
    world[3 + a] = box[3 + a] + grown
  }
  return world
}

/** Placement `w` read into its zone; whether that zone is new or wider. */
function read(source: ZoneSource, { list }: ShareZones, w: number) {
  const root = source.root(w),
    box = placementBox(root)
  return (
    !!box &&
    list.enter(box, {
      ...{ error: worldStretch(root), radius: 0 },
      ...{ moving: source.moves(w), reach: false, byZone: true },
    })
  )
}

/** The placements a frame may still read. */
interface Reading {
  readonly source: ZoneSource
  left: number
}

/** Placement `w`, changed, read again where its share is zoned. */
function reread(reading: Reading, zones: ShareZones | undefined, w: number) {
  if (!zones) return
  reading.left--
  if (read(reading.source, zones, w) && ++zones.widened > VISITS) zones.stale = true
}

/** The placements that joined `share` since it was last seen. */
function join(reading: Reading, zones: ShareZones, share: FinerShare) {
  if (share.placements - zones.placements > reading.left) zones.stale = true
  else for (let w = share.last; w !== zones.last; w = share.before(w)) reread(reading, zones, w)
  zones.last = share.last
  zones.placements = share.placements
}

/** The placements of `share` read from its last down, all again where one changed unread; whether all are.
 *  What changed unread during a reading asks another, and one only: a placement that never rests has its
 *  pages drawn again by its moves. */
function readAll(reading: Reading, zones: ShareZones, share: FinerShare) {
  if (zones.at < 0) {
    if (!zones.stale) return true
    zones.list.settled()
    zones.at = share.last
    zones.stale = false
    zones.widened = 0
  }
  for (; zones.at >= 0 && reading.left > 0; reading.left--) {
    read(reading.source, zones, zones.at)
    zones.at = share.before(zones.at)
  }
  if (zones.at >= 0) return false
  zones.again = zones.stale && !zones.again
  return !zones.again
}

/** The zones of `share`, none of its placements read. */
const unread = ({ last, placements }: FinerShare): ShareZones => ({
  ...{ list: createFinerList(ZONES), at: -1, last, placements },
  ...{ stale: true, again: false, widened: 0 },
})

/** The zones of the large shares of `finer`, a cut's finer pages (`firstOf`: the share a placement reads),
 *  their placements read from `source`. */
export function createFinerZones(finer: { firstOf(w: number): number }, source: ZoneSource) {
  /** The zones by the share's first placement. */
  const kept = new Map<number, ShareZones>(),
    reading: Reading = { source, left: VISITS }
  let revision = 0
  return {
    /** A frame's reading starts: what the journal names since the last one, all of it read again where
     *  it names no one placement or too many. */
    follow() {
      reading.left = VISITS
      const from = revision
      revision = rootsRevision()
      if (!kept.size) return
      let every = revision - from > VISITS
      for (let write = from; !every && write < revision; write++) {
        const w = writtenRank(write)
        if (w === ANY_RANK) every = true
        else reread(reading, kept.get(finer.firstOf(w)), w)
      }
      if (every) for (const zones of kept.values()) zones.stale = true
    },
    /** The zones of `share`, once all its placements are read; undefined while some are not. */
    of(share: FinerShare): FinerList | undefined {
      const zones = kept.get(share.first) ?? unread(share)
      kept.set(share.first, zones)
      join(reading, zones, share)
      if (!readAll(reading, zones, share)) return undefined
      // None of its placements stands in the scene: nothing is kept of it.
      if (!zones.list.count()) kept.delete(share.first)
      return zones.list
    },
    get hostBytes() {
      return kept.size * finerListBytes(ZONES)
    },
  }
}

export type FinerZones = ReturnType<typeof createFinerZones>
