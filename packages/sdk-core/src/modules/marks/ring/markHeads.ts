import { cutTracks, TREAD_PERIOD } from './layMarks.ts'
import { MARK_NODE, MARK_NODE_WORDS } from './markLayout.ts'
import {
  nodeHeld,
  TRACK,
  TRACK_SAMPLE,
  TRACK_WORDS,
  type MarkStore,
  type VehicleTracks,
} from './markStore.ts'

/** The vehicles the physics took out (`Vehicle._host` none): their strips cut, their tracks let go. */
function forgetGone(store: MarkStore) {
  const { tracks } = store
  for (let v = tracks.length - 1; v >= 0; v--) {
    const gone = tracks[v]
    if (gone.owner._host) continue
    cutTracks(store, gone)
    store.byOwner.delete(gone.owner)
    tracks.splice(v, 1)
  }
}

/** Writes wheel `w`'s head at node `at` of `into`: under its wheel as drawn — the wheel's centre
 *  brought down along its last sample's normal onto that sample's ground —, with that sample's
 *  normal, shares and its strip's half width, born now, after its strip's last node. */
function writeHead(
  store: MarkStore,
  tracks: VehicleTracks,
  w: number,
  into: Float32Array,
  at: number,
) {
  const { state } = tracks,
    k = w * TRACK_WORDS,
    s = k + TRACK.sample,
    n = s + TRACK_SAMPLE.normal
  const e = tracks.wheels[w].matrixWorld.elements
  const above =
    (e[12] - state[s]) * state[n] +
    (e[13] - state[s + 1]) * state[n + 1] +
    (e[14] - state[s + 2]) * state[n + 2]
  let reach = 0
  for (let c = 0; c < 3; c++) {
    const point = e[12 + c] - state[n + c] * above
    into[at + MARK_NODE.x + c] = point
    into[at + MARK_NODE.normalX + c] = state[n + c]
    reach += (point - state[k + TRACK.x + c]) ** 2
  }
  into[at + MARK_NODE.halfWidth] = tracks.halfWidths[w]
  into[at + MARK_NODE.rubber] = state[s + TRACK_SAMPLE.rubber]
  into[at + MARK_NODE.print] = state[s + TRACK_SAMPLE.print]
  // The time read in place (`markTime`): a fractional number a call gives back is boxed.
  const { clock } = store
  into[at + MARK_NODE.birth] = clock ? clock[0] : 0
  const phase = state[k + TRACK.tread] + Math.sqrt(reach) / tracks.marks.treadPitch
  into[at + MARK_NODE.tread] = phase % TREAD_PERIOD
  into[at + MARK_NODE.previous] = state[k + TRACK.last]
}

/**
 * THE HEADS OF THE STRIPS UNDER WAY, one a wheel that marks now: the segment from its strip's last
 * node to the tyre as the frame draws it (`writeHead`), written each frame into `into` from its
 * start, `most` of them at most — a vehicle the physics took out let go first, its strips cut.
 * How many there are, written or not: the copy that holds fewer grows to it.
 */
export function writeMarkHeads(store: MarkStore, into: Float32Array, most: number) {
  forgetGone(store)
  let heads = 0
  for (const tracks of store.tracks)
    for (let w = 0; w < tracks.wheels.length; w++) {
      const k = w * TRACK_WORDS,
        { state } = tracks
      if (!state[k + TRACK.marking] || state[k + TRACK.last] < 0) continue
      if (!nodeHeld(store, state[k + TRACK.lastSeq])) continue
      if (heads < most) writeHead(store, tracks, w, into, heads * MARK_NODE_WORDS)
      heads++
    }
  return heads
}
