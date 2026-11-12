import { EVENT, EVENT_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import type {
  ContactEventName,
  ObjectPhysics,
} from '../../../../sdk-core/src/physics/objectPhysics.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { reportThrown } from '../pageThrown.ts'

/** The pairs each listening body touches, by the engine id of the other side, under the `physics`
 *  its body was made with — the one that heard `enter`, whatever its mesh holds since —: those its
 *  handlers heard `enter` of and no `leave` yet, each told `leave` when its body leaves the session
 *  (`leaveOf`, as `createPhysicsBodies` releases its slot) or the session ends (`leaveAll`). A
 *  body none listens to is never listed; one that touched, until then, with none open. */
export type Touching = Map<ObjectPhysics, Set<number>>

/** A pair whose body left the session, the other side named as it left: told `leave` by
 *  `tellLeft`. */
export type Left = { physics: ObjectPhysics; other: Object3D | null }

/** Lists `self`'s pair with `other` as `name` opens or closes it: a body's set kept, empty, while
 *  its body is in the session, so one that touches and leaves again makes none anew. */
function track(touching: Touching, self: ObjectPhysics, other: number, name: ContactEventName) {
  const pairs = touching.get(self)
  if (name !== 'enter') pairs?.delete(other)
  else if (pairs) pairs.add(other)
  else touching.set(self, new Set([other]))
}

/** Hands the event to `self`'s handlers, built only when it has one: the other side named by
 *  `objectOf` from its engine id `other`; its pair listed open or closed (`touching`). What a
 *  handler throws is reported (`reportThrown`): the tick's other handlers and records, its rest and
 *  its results are read all the same. */
const emit = (
  self: ObjectPhysics | null,
  other: number,
  c: Pick<ContactParts, 'objectOf' | 'touching'>,
  name: ContactEventName,
  floats: Float32Array,
  at: number,
) => {
  if (!self?.listens) return
  if (name !== 'contact') track(c.touching, self, other, name)
  const point = { x: floats[at + 4], y: floats[at + 5], z: floats[at + 6] }
  self._emit(name, { other: c.objectOf(other), impulse: floats[at + 3], point }, reportThrown)
}

/** What a session's contacts are told through: `physicsOf` names the `physics` an engine id's body
 *  was made with, whose handlers hear it — whatever its mesh holds since, `null` or another —;
 *  `objectOf` what the other side is told; `touching` the pairs open; `left` the leaves of the
 *  bodies let go of, waiting to be told (`tellLeft`). */
type ContactParts = {
  physicsOf: (id: number) => ObjectPhysics | null
  objectOf: (id: number) => Object3D | null
  touching: Touching
  left: Left[]
}

/** The parts a body's leaves go through (`leaveOf`, `leaveAll`). */
type LeaveParts = Pick<ContactParts, 'objectOf' | 'touching' | 'left'>

/** Each pair `self` still has open queued in `left`, the other side named now, its list let go of:
 *  its body leaves the session, and the module's own leaves will name an engine id that names no
 *  body. Told by `tellLeft`, never inside the walk or the page's write that lets the body go. Put
 *  back and met again, it hears `enter` once. */
export function leaveOf(self: ObjectPhysics, c: LeaveParts) {
  const others = c.touching.get(self)
  if (!others) return
  c.touching.delete(self)
  for (const other of others) c.left.push({ physics: self, other: c.objectOf(other) })
}

/** The leaves `leaveOf` queued told, in order — at rest, no impulse, as the module's own leave —:
 *  at the end of the frame (`sessionFrame.ts`), at the next tick before its events
 *  (`emitContacts`), or as the session ends (`leaveAll`). A handler may change the scene, or end
 *  the session, safely; what one throws is reported, the rest told and the frame done. */
export function tellLeft(left: Left[]) {
  // Each taken off before it is told: a handler that ends the session tells the rest itself.
  for (let next = left.shift(); next; next = left.shift()) {
    const event = { other: next.other, impulse: 0, point: { x: 0, y: 0, z: 0 } }
    next.physics._emit('leave', event, reportThrown)
  }
}

/** Every pair still open told `leave` before its session ends, after the leaves queued already: a
 *  session opened again on new envelopes tells `enter` again of each pair it finds, so the
 *  handlers hear each pair open and close in turn, never twice open. */
export function leaveAll(c: LeaveParts) {
  for (const self of c.touching.keys()) leaveOf(self, c)
  tellLeft(c.left)
}

/**
 * Hands a tick's `count` contact records, from word `first` of `words`, to both bodies' listeners
 * (`ContactParts`): `objectOf` names what the other side is told, as a scene query names it — the model of a cooked or a ragdoll's body, as Unreal's hit
 * names the skeletal mesh component a physics asset's body is of, the camera the character carries
 * for its inner capsule —; either `null` once that body left.
 */
export function emitContacts(words: Uint32Array, first: number, count: number, c: ContactParts) {
  // The leaves queued since — a body let go of by this tick's poses, a rescale — first: put back
  // and met again, a body hears its `leave` before its `enter`.
  tellLeft(c.left)
  const { physicsOf } = c
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  for (let r = 0; r < count; r++) {
    const at = first + r * EVENT_WORDS
    const ia = words[at + 1],
      ib = words[at + 2]
    const a = physicsOf(ia),
      b = physicsOf(ib)
    const name: ContactEventName = words[at] === EVENT.begin ? 'enter' : 'leave'
    // `contact` joins `enter` when the two touch for real: a sensor only reports presence.
    const solid = name === 'enter' && !a?.sensor && !b?.sensor
    emit(a, ib, c, name, floats, at)
    emit(b, ia, c, name, floats, at)
    if (!solid) continue
    emit(a, ib, c, 'contact', floats, at)
    emit(b, ia, c, 'contact', floats, at)
  }
}
