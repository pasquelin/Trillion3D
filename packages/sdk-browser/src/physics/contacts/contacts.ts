import { EVENT, EVENT_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import type {
  ContactEvent,
  ContactEventName,
  ObjectPhysics,
} from '../../../../sdk-core/src/physics/objectPhysics.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { reportThrown } from '../pageThrown.ts'
import type { RagdollPartControl } from '../ragdoll/ragdollTypes.ts'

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

/** What a body its handlers listen to is told of the other side of a record, engine id `other`,
 *  read once for all its events into `into`, its side's own (`TOLD`, read before the next record):
 *  what it is (`objectOf`) and, a ragdoll's, the part it met (`partOf`); none for a body none
 *  listens to. */
type Told = { object: Object3D | null; part: RagdollPartControl | null }
const TOLD: readonly [Told, Told] = [
  { object: null, part: null },
  { object: null, part: null },
]
const toldOf = (
  self: ObjectPhysics | null,
  other: number,
  c: ContactParts,
  into: Told,
): Told | null => {
  if (!self?.listens) return null
  into.object = c.objectOf(other)
  into.part = c.partOf(other)
  return into
}

/** Hands the event to `self`'s handlers, built only when one of `name` takes it (`told`, `_hears`;
 *  a `contact` as heavy as `_contactLeast` at least: `ObjectPhysics.on`'s `leastImpulse`): the
 *  other side, of engine id `other`, as `told` names it, at the page's `step`; its pair listed
 *  open or closed (`touching`) all the same. What a handler throws is reported (`reportThrown`):
 *  the tick's other handlers and records, its rest and its results are read all the same. */
const emit = (
  self: ObjectPhysics | null,
  other: number,
  told: Told | null,
  touching: Touching,
  name: ContactEventName,
  floats: Float32Array,
  at: number,
  step: number,
) => {
  if (!self || !told) return
  if (name !== 'contact') track(touching, self, other, name)
  if ((name === 'contact' && floats[at + 3] < self._contactLeast) || !self._hears(name)) return
  const point = { x: floats[at + 4], y: floats[at + 5], z: floats[at + 6] }
  const event: ContactEvent = { other: told.object, impulse: floats[at + 3], point, step }
  if (told.part) event.part = told.part
  self._emit(name, event, reportThrown)
}

/** What a session's contacts are told through: `physicsOf` names the `physics` an engine id's body
 *  was made with, whose handlers hear it — whatever its mesh holds since, `null` or another —;
 *  `objectOf` what the other side is told, `partOf` the ragdoll's part it is (`BodySlots.partOf`);
 *  `struck` tells the ragdoll whose part an engine id is the blow `by` struck it with, what its
 *  handlers throw handed to `report` (`BodySlots.struck`); `touching` the pairs open; `left` the
 *  leaves of the bodies let go of, waiting to be told (`tellLeft`). */
type ContactParts = {
  physicsOf: (id: number) => ObjectPhysics | null
  objectOf: (id: number) => Object3D | null
  partOf: (id: number) => RagdollPartControl | null
  struck: (part: number, by: Object3D | null, report: (error: unknown) => void) => void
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

/** The leaves `leaveOf` queued told, in order — at rest, no impulse, as the module's own leave —,
 *  at the page's `step` the world was sent to: at the end of the frame (`sessionFrame.ts`), at
 *  the next tick before its events (`emitContacts`), or as the session ends (`leaveAll`). A handler
 *  may change the scene, or end the session, safely; what one throws is reported, the rest told
 *  and the frame done. */
export function tellLeft(left: Left[], step: number) {
  // Each taken off before it is told: a handler that ends the session tells the rest itself.
  for (let next = left.shift(); next; next = left.shift()) {
    const event = { other: next.other, impulse: 0, point: { x: 0, y: 0, z: 0 }, step }
    next.physics._emit('leave', event, reportThrown)
  }
}

/** Every pair still open told `leave` at the page's `step` before its session ends, after the
 *  leaves queued already: a session opened again on new envelopes tells `enter` again of each pair
 *  it finds, so the handlers hear each pair open and close in turn, never twice open. */
export function leaveAll(c: LeaveParts, step: number) {
  for (const self of c.touching.keys()) leaveOf(self, c)
  tellLeft(c.left, step)
}

/**
 * Hands a tick's `count` contact records, from word `first` of `words`, to both bodies' listeners
 * (`ContactParts`), each at its page's step, one word each from word `steps` (`eventStepsAt`):
 * `objectOf` names what the other side is told, as a scene query names it — the model of a cooked
 * or a ragdoll's body, the camera the character carries for its inner capsule —; either `null` once that body left.
 * A blow a ragdoll's reflexes answered goes to that ragdoll (`EVENT.struck`, `struck`). The leaves
 * queued before it are told at `step`, the page's step the tick left the world at.
 */
export function emitContacts(
  words: Uint32Array,
  first: number,
  count: number,
  c: ContactParts,
  steps: number,
  step: number,
) {
  // The leaves queued since — a body let go of by this tick's poses, a rescale — first: put back
  // and met again, a body hears its `leave` before its `enter`.
  tellLeft(c.left, step)
  if (count === 0) return
  const { physicsOf } = c
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  for (let r = 0; r < count; r++) {
    const at = first + r * EVENT_WORDS
    const type = words[at],
      ia = words[at + 1],
      ib = words[at + 2],
      found = words[steps + r]
    if (type === EVENT.struck) {
      c.struck(ia, c.objectOf(ib), reportThrown)
      continue
    }
    const a = physicsOf(ia),
      b = physicsOf(ib)
    const name: ContactEventName = type === EVENT.end ? 'leave' : 'enter'
    const toA = toldOf(a, ib, c, TOLD[0]),
      toB = toldOf(b, ia, c, TOLD[1])
    emit(a, ib, toA, c.touching, name, floats, at, found)
    emit(b, ia, toB, c.touching, name, floats, at, found)
    // `contact` joins `enter` when the two touch for real (`EVENT.begin`): a pair that passes
    // through each other — a sensor, or channels that overlap — only reports presence.
    if (type !== EVENT.begin) continue
    emit(a, ib, toA, c.touching, 'contact', floats, at, found)
    emit(b, ia, toB, c.touching, 'contact', floats, at, found)
  }
}
