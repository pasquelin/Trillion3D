import { MARK_NODE, MARK_NODE_WORDS, TREAD_PERIOD } from './markLayout.ts'
import {
  nodeHeld,
  TRACK,
  TRACK_SAMPLE,
  TRACK_WORDS,
  type MarkStore,
  type VehicleTracks,
} from './markStore.ts'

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
  const e = tracks.owner.wheels[w].matrixWorld.elements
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
 * start, `most` of them at most; a vehicle the physics took out holds none, its tracks let go as it
 * left (`dropVehicleMarks`). How many there are, written or not: the copy that holds fewer grows to
 * it.
 */
export function writeMarkHeads(store: MarkStore, into: Float32Array, most: number) {
  let heads = 0
  for (const tracks of store.tracks) {
    const { state } = tracks
    for (let w = 0; w < tracks.owner.wheels.length; w++) {
      const k = w * TRACK_WORDS
      if (!state[k + TRACK.marking] || state[k + TRACK.last] < 0) continue
      if (!nodeHeld(store, state[k + TRACK.lastSeq])) continue
      if (heads < most) writeHead(store, tracks, w, into, heads * MARK_NODE_WORDS)
      heads++
    }
  }
  return heads
}

/**
 * Whether a node of `store` fades now on the world's clock: the oldest one still alive — younger
 * than `lifetime` seconds — is past `lifetime − fadeTime`. The births grow with the sequence
 * numbers, so that node is found by halving the held range (`laid − count` to `laid`): two bursts
 * apart, a quiet view is drawn again while the older fades, not while the younger waits for its
 * fade. None held or every one gone, none fades. Allocation-free.
 */
export function marksFadeNow(store: MarkStore, lifetime: number, fadeTime: number) {
  const { nodes, capacity } = store
  if (!nodes || !store.count) return false
  const now = store.clock ? store.clock[0] : 0
  let lo = store.laid - store.count,
    hi = store.laid
  // The first held sequence number whose node is younger than its lifetime.
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (now - nodes[(mid % capacity) * MARK_NODE_WORDS + MARK_NODE.birth] >= lifetime) lo = mid + 1
    else hi = mid
  }
  if (lo === store.laid) return false
  const age = now - nodes[(lo % capacity) * MARK_NODE_WORDS + MARK_NODE.birth]
  return age > lifetime - fadeTime
}

/** Whether every node `store` holds is past `lifetime` seconds on the world's clock: the newest's
 *  birth read in the ring (the births grow with the sequence numbers), as the program fades it.
 *  None held, all gone. Allocation-free. */
export function marksAllGone(store: MarkStore, lifetime: number) {
  const { nodes } = store
  if (!nodes || !store.count) return true
  const now = store.clock ? store.clock[0] : 0
  const newest = ((store.laid - 1) % store.capacity) * MARK_NODE_WORDS + MARK_NODE.birth
  return now - nodes[newest] >= lifetime
}
