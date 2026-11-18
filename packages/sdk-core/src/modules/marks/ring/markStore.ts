import type { Object3D } from '../../../world/object/object3d.ts'
import { topOf } from '../../../world/object/hangsUnder.ts'
import { MARKS_RULES } from '../../../contracts/marksOptions.ts'
import { MARK_NODE, MARK_NODE_WORDS, NO_PREVIOUS } from './markLayout.ts'
import type { BodyNamer } from './groundMarks.ts'
import type { VehicleMarks } from './vehicleMarks.ts'

/**
 * THE WORDS OF A WHEEL'S TRACK, what a world's marks keep of each wheel between two steps
 * (`VehicleTracks.state`, `TRACK_WORDS` a wheel): the ring index of the last node its strip laid
 * (−1 for no strip) and its sequence number (`MarkStore.laid` as it was laid), that node's point and
 * the direction of the segment that reached it (0 for a strip's first), its tread's phase there;
 * whether the wheel marks now, and whether its last sample is owed to the ring — laid as a node
 * once the next sample shows how far it went, so the strip never runs ahead of the drawn tyre —;
 * that sample — the contact point, the ground's normal, the strip's half width, the shares of rubber
 * and print and the tread's phase there — in a row, as a node holds them (`writeNode`); and the
 * ground it touches: its body's engine id, its terrain
 * rank (−1 for none), the shares of rubber and print it keeps and whether it moves (a body not
 * static), read again only where the body or the rank changes.
 */
export const TRACK = {
  last: 0,
  lastSeq: 1,
  x: 2,
  y: 3,
  z: 4,
  dirX: 5,
  dirY: 6,
  dirZ: 7,
  tread: 8,
  marking: 9,
  owed: 10,
  /** x, y, z, then the normal's, the half width, the rubber, the print and the tread's phase
   *  (`TRACK_SAMPLE`). */
  sample: 11,
  body: 21,
  rank: 22,
  groundRubber: 23,
  groundPrint: 24,
  moving: 25,
} as const
/** Words of a wheel's track. */
export const TRACK_WORDS = 26
/** The sample's words, after its point: the normal, the strip's half width, the rubber, the print —
 *  a node's order up to its birth (`MARK_NODE`) —, then the tread's phase. */
export const TRACK_SAMPLE = {
  normal: MARK_NODE.normalX,
  halfWidth: MARK_NODE.halfWidth,
  rubber: MARK_NODE.rubber,
  print: MARK_NODE.print,
  tread: MARK_NODE.birth,
} as const
/** Words of a sample (`TRACK_SAMPLE`). */
export const TRACK_SAMPLE_WORDS = 10

/** What owns a vehicle's tracks: the vehicle, its wheels, and its host while the physics holds it
 *  (`Vehicle._host`), which names its bodies, none once it is taken out. */
export interface TrackOwner {
  readonly wheels: readonly Object3D[]
  readonly _host: BodyNamer
}

/** A vehicle's tracks, one a wheel of its owner's: its options as last read (`spec`, the one they
 *  were read from), whether its prints are a track's links, each wheel's width as the physics was
 *  given it (`widths`, the vehicle's as it was made) and its strip's half width, and the wheels'
 *  tracks (`TRACK`). */
export interface VehicleTracks {
  readonly owner: TrackOwner
  spec: object | undefined
  marks: VehicleMarks
  links: boolean
  widths: Float64Array
  halfWidths: Float64Array
  readonly state: Float64Array
}

/**
 * A world's tyre marks: the module's word (`drawn`, the gate every session reads, `SlotGate`), the
 * world's clock a node's birth is read from (its slot, `EngineContext.worldClock`), the settings
 * the vehicles lay by (`marksCapacity`, `marksSegmentLength`, the cosine of `marksTurnAngle`), the
 * ring of nodes (`MARK_NODE`, made at the first node laid), the nodes ever laid since the last clear
 * (`laid`, a node's sequence number: its ring index is it modulo the capacity), those the ring holds
 * (`count`), the clears (`revision`), and every vehicle's tracks, listed for the frame's heads and
 * by their vehicle. Every word a step writes is a whole number: the times live in the ring and the
 * clock, never in a field, where V8 boxes a fractional number at each write once the store's shape
 * holds it tagged.
 */
export interface MarkStore {
  drawn: boolean
  clock: Float64Array | undefined
  capacity: number
  segmentLength: number
  turnCos: number
  nodes: Float32Array<ArrayBuffer> | undefined
  laid: number
  count: number
  revision: number
  tracks: VehicleTracks[]
  byOwner: WeakMap<object, VehicleTracks>
}

/** A world's marks at the settings' defaults, empty, on. Its word (`drawn`) turned off lets every
 *  mark go at once (`releaseMarks`): the ring is the world's and outlives its sessions, so the
 *  module's stop alone empties it — never a session's close, nor a device's loss. */
export function createMarkStore(): MarkStore {
  let drawn = true
  const store: MarkStore = {
    get drawn() {
      return drawn
    },
    set drawn(on: boolean) {
      drawn = on
      if (!on) releaseMarks(store)
    },
    clock: undefined,
    capacity: MARKS_RULES.marksCapacity.default,
    segmentLength: MARKS_RULES.marksSegmentLength.default,
    turnCos: Math.cos(MARKS_RULES.marksTurnAngle.default),
    nodes: undefined,
    laid: 0,
    count: 0,
    revision: 0,
    tracks: [],
    byOwner: new WeakMap(),
  }
  return store
}

/** Each world's marks, by its scene: what a vehicle's step finds them by (`markStoreOf`). */
const stores = new WeakMap<object, MarkStore>()

/** `store` is the marks of the world whose scene is `scene`. */
export const holdMarkStore = (scene: object, store: MarkStore) => void stores.set(scene, store)

/** The marks of the world whose scene is the top of `node`'s tree, none out of a world. */
export const markStoreOf = (node: Object3D) => stores.get(topOf(node))

/** A wheel's track reset: no strip, not marking, nothing owed, its ground read again. */
export function resetTrack(state: Float64Array, at: number) {
  state.fill(0, at, at + TRACK_WORDS)
  state[at + TRACK.last] = NO_PREVIOUS
  state[at + TRACK.body] = -1
  state[at + TRACK.rank] = Number.NaN
}

/** Every mark let go: the ring emptied in place, each wheel's strip cut. A new revision, which the
 *  GPU's copy hears. */
export function clearMarks(store: MarkStore) {
  store.laid = store.count = 0
  store.revision++
  for (const { state } of store.tracks)
    for (let at = 0; at < state.length; at += TRACK_WORDS) resetTrack(state, at)
}

/** All the marks hold given back: the ring, every vehicle's tracks — the module stopped, or the
 *  capacity changed. */
export function releaseMarks(store: MarkStore) {
  clearMarks(store)
  store.nodes = undefined
  store.tracks = []
  store.byOwner = new WeakMap()
}

/** The settings the vehicles lay by, written: a new capacity lets the marks go (`releaseMarks`),
 *  the ring made again at its size by the next node. */
export function writeMarkSettings(
  store: MarkStore,
  capacity: number,
  segmentLength: number,
  turnAngle: number,
) {
  if (capacity !== store.capacity) {
    releaseMarks(store)
    store.capacity = capacity
  }
  store.segmentLength = segmentLength
  store.turnCos = Math.cos(turnAngle)
}

/** The nodes `store` holds while its module runs, 0 while it is off or none: what the engine stats
 *  count (`tyreMarks`). */
export const marksHeldIn = (store: MarkStore | undefined) => (store?.drawn ? store.count : 0)

/** The world's time now, seconds; 0 where the marks read no clock. */
export const markTime = (store: MarkStore) => store.clock?.[0] ?? 0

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

/** Whether the node of sequence number `seq` is still in the ring: none written over it. */
export const nodeHeld = (store: MarkStore, seq: number) =>
  seq >= 0 && seq < store.laid && store.laid - seq <= store.capacity

/**
 * Lays a node in the ring — the ring made at the first —: the sample at `at` of `from` (point,
 * normal, its strip's half width, rubber, print, its tread's phase: `TRACK_SAMPLE`'s order), born
 * now, after the node of ring index `previous` (−1 for a strip's first). The oldest node is written
 * over once the ring is full. Its ring index. Nothing is allocated past the ring: no number but a
 * whole one goes into it or comes out of it, as V8 boxes a fractional one where it does not inline
 * the call (`../../../world/animation/handOver.ts`), the time read in place (`markTime`).
 */
export function writeNode(store: MarkStore, from: Float64Array, at: number, previous: number) {
  const { capacity } = store
  const nodes = (store.nodes ??= new Float32Array(capacity * MARK_NODE_WORDS))
  const index = store.laid % capacity,
    to = index * MARK_NODE_WORDS
  // The point, the normal, the half width, the rubber and the print: the node's words up to its birth.
  for (let k = 0; k < MARK_NODE.birth; k++) nodes[to + k] = from[at + k]
  const { clock } = store,
    birth = clock ? clock[0] : 0
  nodes[to + MARK_NODE.birth] = birth
  nodes[to + MARK_NODE.tread] = from[at + TRACK_SAMPLE.tread]
  nodes[to + MARK_NODE.previous] = previous
  store.laid++
  store.count = Math.min(store.count + 1, capacity)
  return index
}
