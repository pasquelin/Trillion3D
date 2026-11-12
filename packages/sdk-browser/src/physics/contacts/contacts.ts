import { EVENT, EVENT_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import type { ContactEventName } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Bodied } from '../bodies/bodied.ts'

/** The pairs each listening body touches, by the engine id of the other side: those its handlers
 *  heard `enter` of and no `leave` yet, each told `leave` when its body leaves the session
 *  (`leaveOf`, as `createPhysicsBodies` releases its slot) or the session ends (`leaveAll`). A
 *  body none listens to is never listed; one that touched, until then, with none open. */
export type Touching = Map<Bodied, Set<number>>

/** Lists `self`'s pair with `other` as `name` opens or closes it: a body's set kept, empty, while
 *  its body is in the session, so one that touches and leaves again makes none anew. */
function track(touching: Touching, self: Bodied, other: number, name: ContactEventName) {
  const pairs = touching.get(self)
  if (name !== 'enter') pairs?.delete(other)
  else if (pairs) pairs.add(other)
  else touching.set(self, new Set([other]))
}

/** Hands the event to `self`'s handlers, built only when it has one: the other side named by
 *  `objectOf` from its engine id `other`; its pair listed open or closed (`touching`). */
const emit = (
  self: Bodied | null,
  other: number,
  c: Pick<ContactParts, 'objectOf' | 'touching'>,
  name: ContactEventName,
  floats: Float32Array,
  at: number,
) => {
  if (!self?.physics.listens) return
  if (name !== 'contact') track(c.touching, self, other, name)
  const point = { x: floats[at + 4], y: floats[at + 5], z: floats[at + 6] }
  self.physics._emit(name, { other: c.objectOf(other), impulse: floats[at + 3], point })
}

/** What a session's contacts are told through: `meshOf` names the mesh of an engine id, whose
 *  handlers hear it; `objectOf` what the other side is told; `touching` the pairs open. */
type ContactParts = {
  meshOf: (id: number) => Bodied | null
  objectOf: (id: number) => Object3D | null
  touching: Touching
}

/** Each pair `self` still has open told `leave` — at rest, no impulse, as the module's own
 *  leave —, its list let go of: its body leaves the session, and the module's own leaves will name
 *  an engine id that names no mesh. Put back and met again, it hears `enter` once. */
export function leaveOf(
  self: Bodied,
  { objectOf, touching }: Pick<ContactParts, 'objectOf' | 'touching'>,
) {
  const others = touching.get(self)
  if (!others) return
  touching.delete(self)
  for (const other of others)
    self.physics._emit('leave', { other: objectOf(other), impulse: 0, point: { x: 0, y: 0, z: 0 } })
}

/** Every pair still open told `leave` (`leaveOf`) before its session ends: a session opened again
 *  on new envelopes tells `enter` again of each pair it finds, so the handlers hear each pair open
 *  and close in turn, never twice open. */
export function leaveAll(c: Pick<ContactParts, 'objectOf' | 'touching'>) {
  for (const self of c.touching.keys()) leaveOf(self, c)
}

/**
 * Hands a tick's `count` contact records, from word `first` of `words`, to both bodies' listeners
 * (`ContactParts`): `objectOf` names what the other side is told, as a scene query names it — the model of a cooked or a ragdoll's body, as Unreal's hit
 * names the skeletal mesh component a physics asset's body is of, the camera the character carries
 * for its inner capsule —; either `null` once that body left.
 */
export function emitContacts(words: Uint32Array, first: number, count: number, c: ContactParts) {
  const { meshOf } = c
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  for (let r = 0; r < count; r++) {
    const at = first + r * EVENT_WORDS
    const ia = words[at + 1],
      ib = words[at + 2]
    const a = meshOf(ia),
      b = meshOf(ib)
    const name: ContactEventName = words[at] === EVENT.begin ? 'enter' : 'leave'
    // `contact` joins `enter` when the two touch for real: a sensor only reports presence.
    const solid = name === 'enter' && !a?.physics.sensor && !b?.physics.sensor
    emit(a, ib, c, name, floats, at)
    emit(b, ia, c, name, floats, at)
    if (!solid) continue
    emit(a, ib, c, 'contact', floats, at)
    emit(b, ia, c, 'contact', floats, at)
  }
}
