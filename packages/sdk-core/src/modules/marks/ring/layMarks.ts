import {
  WHEEL_AT,
  WHEEL_TYRE_AT,
  WHEEL_TYRE_WORDS,
  wheelsOf,
  type Vehicle,
} from '../../../physics/vehicle/engine.ts'
import { readGround, type BodyNamer } from './groundMarks.ts'
import { NO_PREVIOUS } from './markLayout.ts'
import {
  markStoreOf,
  nodeHeld,
  releaseMarks,
  resetTrack,
  TRACK,
  TRACK_SAMPLE,
  TRACK_SAMPLE_WORDS,
  TRACK_WORDS,
  writeNode,
  type MarkStore,
  type VehicleTracks,
} from './markStore.ts'
import { resolveVehicleMarks } from './vehicleMarks.ts'

/**
 * THE TYRE MARKS LAID AFTER A STEP: each wheel of a vehicle read from the words the physics wrote of
 * it (`WHEEL_TYRE_AT`) — on the ground or not, the contact point and normal, the load, the sliding
 * speed along and across the tyre, the body and the terrain rank it touches — and its strip carried
 * on in its world's ring (`MarkStore`). A tyre lays rubber as it slides (a smooth step from
 * `slideStart` to `slideFull` m/s), times the share its load gives (`2k / (1 + k)` of `k` its load
 * over the rest load: 1 on it, rising slower past it, none without load) and the share the ground
 * keeps (`PhysicsMatter.rubber`); on soft ground it presses a print by its load alone
 * (`PhysicsMatter.print`), a track's links where the vehicle is tracked. Its strip is cut where it
 * leaves the ground, lays nothing, touches another body, touches a body that moves, or jumps
 * farther than a step can go. Each sample is owed to the ring until the next one shows how far it
 * went: laid where it stands `marksSegmentLength` from the last node or turns past `marksTurnAngle`,
 * dropped else; the strip's end is the frame's head (`markHeads`), drawn up to the tyre as drawn,
 * so it never runs ahead of it. A strip's first sample is laid at once. Nothing is allocated past
 * a vehicle's first marks and each `vehicle.set`: a step's functions hand each other no fractional
 * number, which V8 boxes where it does not inline the call (`../../../world/animation/handOver.ts`)
 * — the sample in `fresh`, the reach in `reached`, the rest load in `tyre` —, and compute their
 * lengths, shares and steps as expressions.
 */

/** A tread's phase is kept modulo it: a 32-bit float holds it to a thousandth of a pitch, and the
 *  pattern repeats every pitch. */
export const TREAD_PERIOD = 4096
/** The most segments a strip goes in one step: farther, the vehicle was placed elsewhere and a new
 *  strip begins. */
const MOST_SEGMENTS = 64

/** A sample made before it is held: point, normal, rubber, print, half width, tread's phase
 *  (`TRACK.sample`'s order). */
const fresh = new Float64Array(TRACK_SAMPLE_WORDS)
/** The distance from a wheel's last node to its held sample, as `owedReach` wrote it. */
const reached = new Float64Array(1)

/** Each wheel's width, m, as the physics was given it (`WHEEL_AT.width`): its spec's, else its
 *  bounds'. Read at a vehicle's first step — its wheels as the page placed them, unsteered — and
 *  again only where its wheels' sizes are set (`wheelWidth`, `wheelSpecs`). */
const widthsOf = (vehicle: Vehicle) =>
  Float64Array.from(wheelsOf(vehicle).words, (wheel) => wheel[WHEEL_AT.width])

/** `vehicle`'s tracks in `store` as its spec last read (`readTracks`), none while its marks are
 *  off. Nothing is allocated where its spec is the one they were read from: the step's path, kept
 *  apart from `readTracks`, whose closure would make the context it captures at every call. */
function tracksOf(store: MarkStore, vehicle: Vehicle): VehicleTracks | undefined {
  const held = store.byOwner.get(vehicle)
  const tracks =
    held !== undefined && held.spec === vehicle.spec ? held : readTracks(store, vehicle, held)
  return tracks.marks.enabled ? tracks : undefined
}

/** `vehicle`'s tracks in `store`, `held` those it held: made at its first step and read again at
 *  each `vehicle.set` — its options (`VehicleSpec.marks`), whether it lays a track's links, each
 *  wheel's strip half width (`contactWidth` of its width, `widthsOf`) —, every strip they held cut
 *  where its marks are now off. */
function readTracks(store: MarkStore, vehicle: Vehicle, held: VehicleTracks | undefined) {
  const { spec } = vehicle
  const links = vehicle.kind === 'tracked'
  const marks = resolveVehicleMarks(spec.marks, links)
  const sized = held?.sizedBy === spec.wheelWidth && held.sizesBy === spec.wheelSpecs
  const widths = sized ? held.widths : widthsOf(vehicle)
  const halfWidths = widths.map((width) => (width * marks.contactWidth) / 2)
  const sizing = { widths, sizedBy: spec.wheelWidth, sizesBy: spec.wheelSpecs }
  if (held) {
    if (!marks.enabled) cutTracks(store, held)
    return Object.assign(held, { spec, marks, links, halfWidths, ...sizing })
  }
  const state = new Float64Array(vehicle.wheels.length * TRACK_WORDS)
  const { wheels } = vehicle
  const tracks = { owner: vehicle, spec, marks, links, wheels, halfWidths, state, ...sizing }
  for (let at = 0; at < state.length; at += TRACK_WORDS) resetTrack(state, at)
  store.tracks.push(tracks)
  store.byOwner.set(vehicle, tracks)
  return tracks
}

/** Writes into `reached` the distance from the last node of the wheel whose track is at `at` to its
 *  held sample. */
function owedReach(state: Float64Array, at: number) {
  const s = at + TRACK.sample,
    dx = state[s] - state[at + TRACK.x],
    dy = state[s + 1] - state[at + TRACK.y],
    dz = state[s + 2] - state[at + TRACK.z]
  reached[0] = Math.sqrt(dx * dx + dy * dy + dz * dz)
}

/** Lays wheel `w`'s held sample as its strip's next node, `reached` from its last: its tread's phase
 *  carried on by the reach in pitches, the direction that reached it kept. */
function layOwed(store: MarkStore, tracks: VehicleTracks, w: number) {
  const { state } = tracks,
    at = w * TRACK_WORDS,
    s = at + TRACK.sample,
    reach = reached[0]
  const tread = (state[at + TRACK.tread] + reach / tracks.marks.treadPitch) % TREAD_PERIOD
  state[s + TRACK_SAMPLE.halfWidth] = tracks.halfWidths[w]
  state[s + TRACK_SAMPLE.tread] = tread
  const last = writeNode(store, state, s, state[at + TRACK.last])
  for (let k = 0; k < 3; k++) {
    state[at + TRACK.dirX + k] = (state[s + k] - state[at + TRACK.x + k]) / reach
    state[at + TRACK.x + k] = state[s + k]
  }
  state[at + TRACK.tread] = tread
  state[at + TRACK.last] = last
  state[at + TRACK.lastSeq] = store.laid - 1
  state[at + TRACK.owed] = 0
}

/** Wheel `w`'s strip cut: its held sample laid where it went anywhere — the strip ends where the
 *  tyre last marked —, then no strip, nothing marked. */
function cutStrip(store: MarkStore, tracks: VehicleTracks, w: number) {
  const { state } = tracks,
    at = w * TRACK_WORDS
  if (state[at + TRACK.owed] && nodeHeld(store, state[at + TRACK.lastSeq])) {
    owedReach(state, at)
    if (reached[0] > 0) layOwed(store, tracks, w)
  }
  state[at + TRACK.last] = -1
  state[at + TRACK.marking] = state[at + TRACK.owed] = 0
}

/** Every strip of `tracks` cut (`cutStrip`). */
export function cutTracks(store: MarkStore, tracks: VehicleTracks) {
  for (let w = 0; w < tracks.wheels.length; w++) cutStrip(store, tracks, w)
}

/** Whether wheel `w`'s held sample is worth a node, `reached` from its last: `marksSegmentLength`
 *  from it, or turned from the segment that reached it past `marksTurnAngle`. */
function worthNode(store: MarkStore, state: Float64Array, at: number) {
  const reach = reached[0]
  if (reach >= store.segmentLength) return true
  if (!(reach > 0)) return false
  const s = at + TRACK.sample
  let along = 0
  for (let k = 0; k < 3; k++)
    along += (state[at + TRACK.dirX + k] * (state[s + k] - state[at + TRACK.x + k])) / reach
  // A strip's first segment has no direction: its first node is laid by the length alone.
  return along !== 0 && along < store.turnCos
}

/** Wheel `w`'s strip carried on by the sample `fresh` holds: its held one laid where worth a node
 *  (`worthNode`), then the fresh one held in its place; a strip begun — none before, its last node
 *  written over, or too far from it — lays the fresh one at once as its first node. */
function carryStrip(store: MarkStore, tracks: VehicleTracks, w: number) {
  const { state } = tracks,
    at = w * TRACK_WORDS
  let open = state[at + TRACK.last] >= 0 && nodeHeld(store, state[at + TRACK.lastSeq])
  const dx = fresh[0] - state[at + TRACK.x],
    dy = fresh[1] - state[at + TRACK.y],
    dz = fresh[2] - state[at + TRACK.z],
    jump = Math.sqrt(dx * dx + dy * dy + dz * dz)
  if (open && jump > MOST_SEGMENTS * store.segmentLength) {
    cutStrip(store, tracks, w)
    open = false
  }
  if (open && state[at + TRACK.owed]) {
    owedReach(state, at)
    if (worthNode(store, state, at)) layOwed(store, tracks, w)
  }
  // Copied word by word: the typed array's `set` is a call that allocates.
  for (let k = 0; k < TRACK_SAMPLE_WORDS; k++) state[at + TRACK.sample + k] = fresh[k]
  state[at + TRACK.marking] = 1
  state[at + TRACK.owed] = open ? 1 : 0
  if (open) return
  fresh[TRACK_SAMPLE.halfWidth] = tracks.halfWidths[w]
  fresh[TRACK_SAMPLE.tread] = 0
  const first = writeNode(store, fresh, 0, NO_PREVIOUS)
  for (let k = 0; k < 3; k++) {
    state[at + TRACK.x + k] = fresh[k]
    state[at + TRACK.dirX + k] = 0
  }
  state[at + TRACK.tread] = 0
  state[at + TRACK.last] = first
  state[at + TRACK.lastSeq] = store.laid - 1
}

/** The terrain rank of a word: −1 for none, a body that is no terrain's. */
const rankOf = (word: number) => (word >= 0 ? Math.round(word) : -1)

/** A wheel as `noteWheel` reads it: a step's state words (`floats` the same words, over any buffer,
 *  a shared one included), its tyre's at `t`, `rest` its full share's load (`writeRest`). */
type TyreRead = { words: Uint32Array; floats: Float32Array; t: number; rest: number }

/** Wheel `w` of `tracks` after a step, its tyre words at `t`, `rest` its full share's load:
 *  the sample it marks with made (`fresh`) and its strip carried on (`carryStrip`), or its strip
 *  cut where it marks nothing. */
function noteWheel(store: MarkStore, tracks: VehicleTracks, w: number, tyre: TyreRead) {
  const { words, floats, t, rest } = tyre,
    { state, marks } = tracks,
    at = w * TRACK_WORDS
  const nx = floats[t + WHEEL_TYRE_AT.normalX],
    ny = floats[t + WHEEL_TYRE_AT.normalY],
    nz = floats[t + WHEEL_TYRE_AT.normalZ]
  // The ground's normal, held upward whichever way the contact names it.
  const normal = Math.sqrt(nx * nx + ny * ny + nz * nz) * (ny < 0 ? -1 : 1)
  if (floats[t + WHEEL_TYRE_AT.onGround] !== 1 || !normal) return cutStrip(store, tracks, w)
  const body = words[t + WHEEL_TYRE_AT.contactBody],
    rank = rankOf(floats[t + WHEEL_TYRE_AT.groundMaterial])
  if (body !== state[at + TRACK.body]) cutStrip(store, tracks, w)
  if (body !== state[at + TRACK.body] || rank !== state[at + TRACK.rank])
    readGround(tracks.owner._host as BodyNamer, body, rank, state, at)
  if (state[at + TRACK.moving]) return cutStrip(store, tracks, w)
  // The load's share, `2k / (1 + k)` of `k = load / rest`; none without load or rest.
  const load = floats[t + WHEEL_TYRE_AT.load],
    k = load > 0 && rest > 0 ? load / rest : 0,
    share = (2 * k) / (1 + k)
  // The slide's smooth step from `slideStart` to `slideFull`.
  const along = floats[t + WHEEL_TYRE_AT.slideAlong],
    across = floats[t + WHEEL_TYRE_AT.slideAcross],
    slide = Math.sqrt(along * along + across * across),
    { slideStart, slideFull } = marks,
    u = Math.min(1, Math.max(0, (slide - slideStart) / (slideFull - slideStart)))
  const rubber = Math.min(1, state[at + TRACK.groundRubber] * u * u * (3 - 2 * u) * share)
  const print = Math.min(1, state[at + TRACK.groundPrint] * share)
  if (!(rubber > 0) && !(print > 0)) return cutStrip(store, tracks, w)
  for (let k = 0; k < 3; k++) fresh[k] = floats[t + WHEEL_TYRE_AT.contactPoint + k]
  fresh[TRACK_SAMPLE.normal] = nx / normal
  fresh[TRACK_SAMPLE.normal + 1] = ny / normal
  fresh[TRACK_SAMPLE.normal + 2] = nz / normal
  fresh[TRACK_SAMPLE.rubber] = rubber
  fresh[TRACK_SAMPLE.print] = tracks.links ? -print : print
  carryStrip(store, tracks, w)
}

/** Writes into `tyre` the load a wheel of `tracks` lays its full share on: its marks' `loadRest`,
 *  else the mean load of its wheels on the ground, their tyre words from `first`; 0 where none
 *  touches it. */
function writeRest(tracks: VehicleTracks, floats: Float32Array, first: number) {
  const given = tracks.marks.loadRest
  if (given !== null) {
    tyre.rest = given
    return
  }
  let sum = 0,
    on = 0
  for (let w = 0; w < tracks.wheels.length; w++) {
    const t = first + w * WHEEL_TYRE_WORDS
    if (floats[t + WHEEL_TYRE_AT.onGround] !== 1) continue
    sum += floats[t + WHEEL_TYRE_AT.load]
    on++
  }
  tyre.rest = on ? sum / on : 0
}

/** No words: what `tyre` holds between two steps, so it keeps no step's buffer. */
const NO_WORDS = new Uint32Array(0),
  NO_FLOATS = new Float32Array(0)
/** What a step's words of one wheel are read through, rewritten in place for each. */
const tyre: TyreRead = { words: NO_WORDS, floats: NO_FLOATS, t: 0, rest: 0 }

/**
 * The marks `vehicle`'s wheels leave after a step, read from its state's words (`words`, `floats`
 * the same words) whose tyres begin at `first` (`WHEEL_TYRE_AT`, `WHEEL_TYRE_WORDS` a wheel): laid in
 * its world's marks (`markStoreOf`, by its body's scene) while the marks module runs — off, all they
 * held let go —, none for a vehicle in no world or whose marks are off (`VehicleMarksOptions`).
 * Allocation-free but at a vehicle's first marks and after each `vehicle.set`.
 */
export function layVehicleMarks(
  vehicle: Vehicle,
  words: Uint32Array,
  floats: Float32Array,
  first: number,
) {
  const store = markStoreOf(vehicle.body)
  if (!store) return
  if (!store.drawn) {
    if (store.nodes || store.tracks.length) releaseMarks(store)
    return
  }
  const tracks = tracksOf(store, vehicle)
  if (!tracks) return
  const count = tracks.wheels.length
  tyre.words = words
  tyre.floats = floats
  writeRest(tracks, floats, first)
  for (let w = 0; w < count; w++) {
    tyre.t = first + w * WHEEL_TYRE_WORDS
    noteWheel(store, tracks, w, tyre)
  }
  tyre.words = NO_WORDS
  tyre.floats = NO_FLOATS
}
