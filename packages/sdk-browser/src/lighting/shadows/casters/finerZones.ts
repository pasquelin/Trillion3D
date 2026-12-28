/**
 * THE ZONES THE PLACEMENTS OF A LARGE SHARE ARE KEPT IN, from one arrival of a finer group to the next
 * (`shadowsFollowFiner`, `finerBoxes.ts`): a forest's trees by the cells of a grid (`placementZones.ts`),
 * `ZONES` at most. An arrival reads the zones, never the placements.
 *
 * A placement is read when its share is first zoned, or at the first arrival after it joins, `VISITS` a
 * frame. The ones that changed since — the roots' journal names them (`rootWritten`: a world, a parked
 * flag, a mark, a reach) — are read at the next arrival, each once, `VISITS` a frame beside those: a thing that moves on every frame
 * costs the journal's walk, and holds back no first reading. An arrival is told once all are read.
 *
 * A placement that leaves a place leaves its zone as wide as it was: the share is read whole again once
 * as many were read again as it holds, once `VISITS` changed between two arrivals, or where the journal
 * names no one placement. A share with no caster in the scene keeps no zone, and is not read again.
 */
import { rootCasts } from '../pagedShadow/frame/pagedShadowCasters.ts'
import { worldStretch } from '../../../geometry/selection/rootWorld.ts'
import { ANY_RANK, rootsRevision, writtenRank } from '../../../geometry/selection/rootsRevision.ts'
import type { FinerShare } from '../../../geometry/dag/finerPages.ts'
import type { ClusterRoot, PageRec } from '../../../geometry/selection/types.ts'
import { createPlacementZones, ENTRY_BYTES, type PlacementZones } from './placementZones.ts'

/** The zones a share is kept in at most, and the placements past which it is: fewer are read one by one. */
export const ZONES = 1024
/** The placements read a frame at most for each of three things, all shares together: the first
 *  readings, the placements that changed, the small shares (`shadowsFollowFiner`). */
export const VISITS = 1024

type Roots = readonly ClusterRoot<PageRec>[]

/** A model's local box: its middle, which its placements are zoned by, and how long it is. */
export function pivotOf({ localBox: b }: Pick<ClusterRoot<PageRec>, 'localBox'>) {
  if (!b) return { middle: [0, 0, 0], size: 0 }
  return {
    middle: [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2],
    size: Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]),
  }
}

/** Placement `w`, which casts into the maps, entered in `zones`. */
export function zonePlacement(
  zones: PlacementZones,
  roots: Roots,
  w: number,
  { middle, size }: ReturnType<typeof pivotOf>,
) {
  const root = roots[w],
    stretch = worldStretch(root)
  zones.enter(root.world.elements, middle, stretch, root.reach ?? 0, size * stretch)
}

/** A share's zones and how far its placements are read. */
interface ShareZones {
  readonly pivot: ReturnType<typeof pivotOf>
  /** None where no placement read casts. */
  zones: PlacementZones | undefined
  /** The reading under way: the next placement to read, and the one it ends before (-1: the first is
   *  read too); then the share's last as it began, those packed since are read next. */
  at: number
  until: number
  last: number
  /** The placements that changed, not read yet; past `VISITS`, all are `stale`. */
  readonly changed: Set<number>
  /** All are to be read again; the whole readings the arrival that waits has asked. */
  stale: boolean
  wholes: number
  /** The placements read again since the last whole reading. */
  reread: number
}

/** The placements a frame may still read. */
interface Reading {
  roots: Roots
  first: number
  changed: number
}

/** Placement `w` of the share of `kept` changed. */
function note(kept: ShareZones, w: number) {
  if (kept.stale) return
  if (kept.changed.size < VISITS) kept.changed.add(w)
  else kept.stale = !kept.changed.has(w)
}

function read({ roots }: Reading, kept: ShareZones, w: number) {
  if (rootCasts(roots, w))
    zonePlacement((kept.zones ??= createPlacementZones(ZONES)), roots, w, kept.pivot)
}

/** The next reading of `share` begun, all of it where its placements are stale, else those that joined;
 *  whether there is one. An arrival waits for two whole readings at most: a placement that never rests has
 *  its pages drawn again by its moves. */
function begin(kept: ShareZones, share: FinerShare) {
  const whole = kept.stale && kept.wholes < 2
  if (!whole && share.last === kept.last) return false
  if (whole) {
    kept.zones?.settled()
    kept.changed.clear()
    kept.stale = false
    kept.wholes++
    kept.reread = 0
  }
  kept.until = whole ? -1 : kept.last
  kept.at = kept.last = share.last
  return true
}

/** The placements of `share` to read, read from the last down as far as the frame may; whether all are. */
function readAll(reading: Reading, kept: ShareZones, share: FinerShare) {
  do
    for (; kept.at !== kept.until; reading.first--) {
      if (reading.first <= 0) return false
      read(reading, kept, kept.at)
      kept.at = share.before(kept.at)
    }
  while (begin(kept, share))
  return true
}

/** The placements of the share that changed read again, as many as the frame may; whether all are. */
function readChanged(reading: Reading, kept: ShareZones, { placements }: FinerShare) {
  for (const w of kept.changed) {
    if (reading.changed <= 0) return false
    reading.changed--
    kept.reread++
    read(reading, kept, w)
    kept.changed.delete(w)
  }
  if (kept.reread > placements) kept.stale = true
  return true
}

/** The zones of `share`, none of its placements read. */
const unread = ({ first, last }: FinerShare, roots: Roots): ShareZones => ({
  ...{ pivot: pivotOf(roots[first]), zones: undefined, at: -1, until: -1, last },
  ...{ changed: new Set(), stale: true, wholes: 0, reread: 0 },
})

/** The zones of a share none of whose placements casts. */
const NONE = /* @__PURE__ */ createPlacementZones(0)

/** The zones of the large shares of `finer`, a cut's finer pages (`firstOf`: the share a placement reads). */
export function createFinerZones(finer: { firstOf(w: number): number }) {
  /** The zones by the share's first placement. */
  const shares = new Map<number, ShareZones>(),
    reading: Reading = { roots: [], first: VISITS, changed: VISITS }
  let revision = rootsRevision()
  return {
    /** A frame starts, an arrival waiting or not: what the journal names since the last one. */
    follow() {
      reading.first = reading.changed = VISITS
      const from = revision
      revision = rootsRevision()
      if (!shares.size) return
      for (let write = from; write < revision; write++) {
        const w = writtenRank(write)
        if (w === ANY_RANK) {
          for (const kept of shares.values()) kept.stale = true
          return
        }
        const kept = shares.get(finer.firstOf(w))
        if (kept) note(kept, w)
      }
    },
    /** The zones of `share`, once all its placements are read; undefined while some are not. */
    of(share: FinerShare, roots: Roots): PlacementZones | undefined {
      const kept = shares.get(share.first) ?? unread(share, roots)
      shares.set(share.first, kept)
      reading.roots = roots
      if (!readAll(reading, kept, share) || !readChanged(reading, kept, share)) return undefined
      kept.wholes = 0
      if (!kept.zones?.count()) kept.zones = undefined
      return kept.zones ?? NONE
    },
    get hostBytes() {
      let bytes = 0
      for (const { zones, changed } of shares.values())
        bytes += (zones?.hostBytes ?? 0) + changed.size * ENTRY_BYTES
      return bytes
    },
  }
}

export type FinerZones = ReturnType<typeof createFinerZones>
