// What an action's tracks write, bound once: each track's target, the blend of that property and
// whether it is a node's pose value; and their sample into the blends of the base pose
// (`sampleTracks`). Read by the mixer's two writes — the plain one (`mixer.ts`) and the one of
// layers, masks and root motion (`mixerRich.ts`).
import type { Blend, Blends } from './blend.ts'
import { placeInClip, type Track, type TrackBinding } from './clip.ts'
import type { Action } from './mixer.ts'
import type { RootTake } from './rootTake.ts'
import { difference, sampleAt } from './sample.ts'
import { CLIP_AT, WEIGHED, handed } from './handOver.ts'
import type { Object3D } from '../object/object3d.ts'

/** A track of an action bound once: what it writes and the node that holds it, the blend of that
 *  property, and whether the property is a node's pose value its samples fill whole
 *  (`Blend.pose`). */
export type Slot = {
  track: Track
  binding: TrackBinding
  node: Object3D
  blend: Blend
  pose: boolean
}
/** An action's slots, by the track's place in its clip, read by an update with no lookup;
 *  `alone` once known: whether every track is bound and no two write one property. */
export type Bound = {
  slots: (Slot | undefined)[]
  alone?: boolean
  writes?: Writes
}

/** A node's position or scale, or its quaternion: what a pose track sets, number by number. */
type PoseValue = { set(x: number, y: number, z: number, w?: number): unknown }

/** How each track of a lone action writes its property, in flat arrays read in track order:
 *  through its blend (`Blend.writeAlone`), or straight into the node's pose value (`values`). */
export type Writes = {
  widths: Uint8Array
  values: (PoseValue | undefined)[]
  blends: Blend[]
}

/** The flat write arrays of `slots`, every one bound. */
export function writesOf(slots: (Slot | undefined)[], n: number): Writes {
  const writes: Writes = { widths: new Uint8Array(n), values: [], blends: [] }
  for (let t = 0; t < n; t++) {
    const { binding, blend, pose } = slots[t]!
    writes.widths[t] = binding.value.length
    writes.values.push(pose ? (binding.owner[binding.field] as PoseValue) : undefined)
    writes.blends.push(blend)
  }
  return writes
}
export const boundOf = new WeakMap<Action, Bound>()

/** `action`'s slots, made empty on its first update. */
export function boundFor(action: Action): Bound {
  let bound = boundOf.get(action)
  if (!bound) boundOf.set(action, (bound = { slots: [] }))
  return bound
}

/** The slot of `action`'s track `t`, bound on the first update that finds its target; a track
 *  moved in the clip binds again. `undefined` while the target is not under the root. A slot made
 *  reads the action's mask again (`actionMask.ts`): its node is new to it. */
export function slotOf(action: Action, bound: Bound, t: number, blends: Blends) {
  const tr = action.clip.tracks[t],
    slots = bound.slots
  let slot = slots[t]
  if (slot?.track === tr) return slot
  const target = action.bindingOf(tr, t)
  if (!target) return undefined
  const blend = blends.of(target, tr.kind === 'quaternion')
  slots[t] = slot = {
    track: tr,
    binding: target,
    node: action._nodeOf(tr)!,
    blend,
    pose: target.value.length === blend.size && blend.pose,
  }
  bound.alone = undefined
  bound.writes = undefined
  action._mask = undefined
  return slot
}

/** Whether `bound`'s slots hold every track of `tracks`, each on a property of its own. */
export function aloneOf(bound: Bound, tracks: readonly Track[]) {
  if (!allBound(bound, tracks)) return false
  const { slots } = bound
  if (bound.alone === undefined) {
    const blends = new Set<Blend>()
    for (let t = 0; t < tracks.length; t++) blends.add(slots[t]!.blend)
    bound.alone = blends.size === tracks.length
  }
  return bound.alone
}

/** Whether `bound`'s slots hold every track of `tracks`, in its place. */
function allBound(bound: Bound, tracks: readonly Track[]) {
  for (let t = 0; t < tracks.length; t++) if (bound.slots[t]?.track !== tracks[t]) return false
  return true
}

/** A clip at a time, by a loop: an action, as its clip time is read (`clockOf`) — its time the
 *  plain field (`Action._time`), never its accessor. */
export type Clocked = Pick<Action, 'clip' | 'loop' | '_time'>

/** Writes where in its clip `action` stands (`Action.clipTime`) into `handed[CLIP_AT]`, for its
 *  samples to read (`sampleAt`) and the graph's clocks (`syncMarkers.ts`). */
export function clockOf(action: Clocked) {
  handed[CLIP_AT] = action._time
  placeInClip(action.clip, action.loop)
}

/** Track `t` of a clip, `track`, at clip time `handed[CLIP_AT]` through `binding`: its first key
 *  for a root bone's track `take` holds — Unreal's root lock (`Action.rootMotion`) —, else its
 *  sample. What every write of a pose reads, masked or not (`sampleTracks`, `mixerRich.ts`). */
export const trackValue = (
  take: RootTake | null,
  t: number,
  track: Track,
  binding: TrackBinding,
) =>
  take !== null && (t === take.position || t === take.quaternion)
    ? binding.reference!
    : sampleAt(track, binding)

/**
 * Samples `action`'s clip at its clip time into `blends`, each track bound weighed
 * `handed[WEIGHED]` as the call starts (`handOver.ts`); an additive action adds its motion from its
 * first key. The root bone's tracks of `take` stay at their first key, Unreal's root lock
 * (`Action.rootMotion`). One sample of an action of the base pose with no mask for every write that
 * lays one — the plain update, the core's while the rich update is on its way and that update
 * (`mixerRich.ts`) —, so each writes the same pose.
 */
export function sampleTracks(action: Action, blends: Blends, take: RootTake | null) {
  const weight = handed[WEIGHED]
  clockOf(action)
  const time = handed[CLIP_AT],
    additive = action.blendMode === 'additive',
    tracks = action.clip.tracks,
    bound = boundFor(action)
  for (let t = 0; t < tracks.length; t++) {
    // A slot made samples its reference (`Action.bindingOf`) through `handed`: written after it.
    const slot = slotOf(action, bound, t, blends)
    if (!slot) continue
    const { binding, blend } = slot
    handed[CLIP_AT] = time
    const value = trackValue(take, t, tracks[t], binding)
    handed[WEIGHED] = weight
    if (additive) blends.addDifference(blend, difference(tracks[t], value, binding.reference!))
    else blends.add(blend, value)
  }
}
