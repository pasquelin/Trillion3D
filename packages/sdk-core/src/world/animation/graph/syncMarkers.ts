// MARKER SYNC: where a follower clip stands when its leader stands at a time, by the sync markers
// they share — Unreal's marker-based sync (`FMarkerSyncAnimPosition`): the leader's position is
// the marker it last passed, the one it heads to and how far between them it is; the follower takes
// the same fraction between its own markers of those two names, the pair nearest where it stood.
// Clips that loop only: a marker passed at the end of a lap is the one before the next lap's
// first. Nothing is made: the markers are read where they lie.
import type { Clip, ClipMoment } from '../clip.ts'
import { clockOf, type Clocked } from '../actionSlots.ts'
import { CLIP_AT, handed } from '../handOver.ts'

/** Refuses `clip` when its markers are not by time: a lap is read in their order. `what` names
 *  the state that plays it. */
export function markersByTime(clip: Clip, what: string) {
  const markers = clip.markers ?? []
  for (let i = 1; i < markers.length; i++)
    if (markers[i].time < markers[i - 1].time)
      throw new RangeError(`${what} plays the clip '${clip.name}', whose markers are not by time.`)
}

/** Which marker names count: those every clip of the blend holds. */
export type MarkerNames = (name: string) => boolean

/** Where a lap of `clip` stands at its time `out.at` by its markers `valid` names: the time of the
 *  marker before (`from`, one lap back if none), of the one after (`to`, one lap on if none) and
 *  their ranks; `false` when no marker counts. The time handed in the record, never as a number a
 *  call takes, which V8 would box where it does not inline the call. */
function between(clip: Clip, valid: MarkerNames, out: Span) {
  const markers = clip.markers ?? [],
    d = clip.duration,
    t = out.at
  let before = -1,
    after = -1,
    first = -1,
    last = -1
  for (let i = 0; i < markers.length; i++) {
    if (!valid(markers[i].name)) continue
    if (first < 0) first = i
    last = i
    if (markers[i].time <= t) before = i
    else if (after < 0) after = i
  }
  if (first < 0) return false
  out.before = before >= 0 ? before : last
  out.from = before >= 0 ? markers[before].time : markers[last].time - d
  out.after = after >= 0 ? after : first
  out.to = after >= 0 ? markers[after].time : markers[first].time + d
  return true
}
type Span = { at: number; before: number; after: number; from: number; to: number }
const leading: Span = { at: 0, before: 0, after: 0, from: 0, to: 0 }

/** The next marker of `markers` after rank `i` whose name counts, its rank; laps round. */
function nextValid(markers: readonly ClipMoment[], i: number, valid: MarkerNames) {
  for (let k = 1; k <= markers.length; k++) {
    const j = (i + k) % markers.length
    if (valid(markers[j].name)) return j
  }
  return i
}

/** Where `markerSync` puts the follower: a number kept, never one a call returns, which V8 would
 *  box each update. */
export const synced = { time: 0 }

/**
 * Whether `follower` has a time matching where `leader` stands, by the markers `valid` names — put
 * in `synced.time`; `false` when they share none, or the follower holds no pair of the leader's two.
 * Of several pairs, the one nearest where the follower stands. Each clip time read in place
 * (`clockOf`), never one a call returns.
 */
export function markerSync(leaderAt: Clocked, followerAt: Clocked, valid: MarkerNames): boolean {
  const leader = leaderAt.clip,
    follower = followerAt.clip
  clockOf(leaderAt)
  const t = handed[CLIP_AT]
  clockOf(followerAt)
  const at = handed[CLIP_AT]
  leading.at = t
  if (!between(leader, valid, leading)) return false
  const lead = leader.markers!,
    fraction = leading.to > leading.from ? (t - leading.from) / (leading.to - leading.from) : 0
  const markers = follower.markers ?? [],
    d = follower.duration,
    from = lead[leading.before].name,
    to = lead[leading.after].name
  let nearest = Infinity
  for (let i = 0; i < markers.length; i++) {
    if (markers[i].name !== from) continue
    const j = nextValid(markers, i, valid)
    if (markers[j].name !== to) continue
    const span = markers[j].time - markers[i].time
    const time = markers[i].time + fraction * (span > 0 ? span : span + d)
    // The pair whose matching time lies nearest where the follower stood, round the lap.
    const forward = (((time - at) % d) + d) % d,
      away = Math.min(forward, d - forward)
    if (away < nearest) {
      nearest = away
      synced.time = ((time % d) + d) % d
    }
  }
  return nearest < Infinity
}
