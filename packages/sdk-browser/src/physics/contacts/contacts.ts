import { EVENT, EVENT_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import type { ContactEvent, ContactEventName } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Bodied } from '../bodies/bodied.ts'
import type { RagdollPartControl } from '../ragdoll/ragdollTypes.ts'

/** The pairs each listening body touches, by the engine id of the other side: those its handlers
 *  heard `enter` of and no `leave` yet, each told `leave` when its session ends (`leaveAll`). A
 *  body none listens to is never listed; one that touched, until then, with none open. */
export type Touching = Map<Bodied, Set<number>>

/** Lists `self`'s pair with `other` as `name` opens or closes it: a body's set kept, empty, until
 *  its session ends (`leaveAll`), so one that touches and leaves again makes none anew. */
function track(touching: Touching, self: Bodied, other: number, name: ContactEventName) {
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
const toldOf = (self: Bodied | null, other: number, c: ContactParts, into: Told): Told | null => {
  if (!self?.physics.listens) return null
  into.object = c.objectOf(other)
  into.part = c.partOf(other)
  return into
}

/** Hands the event to `self`'s handlers, built only when it has one (`told`): the other side, of
 *  engine id `other`, as `told` names it; its pair listed open or closed (`touching`). */
const emit = (
  self: Bodied | null,
  other: number,
  told: Told | null,
  touching: Touching,
  name: ContactEventName,
  floats: Float32Array,
  at: number,
) => {
  if (!self || !told) return
  if (name !== 'contact') track(touching, self, other, name)
  const point = { x: floats[at + 4], y: floats[at + 5], z: floats[at + 6] }
  const event: ContactEvent = { other: told.object, impulse: floats[at + 3], point }
  if (told.part) event.part = told.part
  self.physics._emit(name, event)
}

/** What a session's contacts are told through: `meshOf` names the mesh of an engine id, whose
 *  handlers hear it; `objectOf` what the other side is told, `partOf` the ragdoll's part it is
 *  (`BodySlots.partOf`); `struck` tells the ragdoll whose part an engine id is the blow `by`
 *  struck it with (`BodySlots.struck`); `touching` the pairs open. */
type ContactParts = {
  meshOf: (id: number) => Bodied | null
  objectOf: (id: number) => Object3D | null
  partOf: (id: number) => RagdollPartControl | null
  struck: (part: number, by: Object3D | null) => void
  touching: Touching
}

/** Every pair still open told `leave` — at rest, no impulse, as the module's own leave —, before
 *  its session ends: a session opened again on new envelopes tells `enter` again of each pair it
 *  finds, so the handlers hear each pair open and close in turn, never twice open. */
export function leaveAll({ objectOf, touching }: Pick<ContactParts, 'objectOf' | 'touching'>) {
  for (const [self, others] of touching)
    for (const other of others)
      self.physics._emit('leave', {
        other: objectOf(other),
        impulse: 0,
        point: { x: 0, y: 0, z: 0 },
      })
  touching.clear()
}

/**
 * Hands a tick's `count` contact records, from word `first` of `words`, to both bodies' listeners
 * (`ContactParts`): `objectOf` names what the other side is told, as a scene query names it — the model of a cooked or a ragdoll's body, as Unreal's hit
 * names the skeletal mesh component a physics asset's body is of, the camera the character carries
 * for its inner capsule —; either `null` once that body left. A blow a ragdoll's reflexes answered
 * goes to that ragdoll (`EVENT.struck`, `struck`).
 */
export function emitContacts(words: Uint32Array, first: number, count: number, c: ContactParts) {
  const { meshOf } = c
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  for (let r = 0; r < count; r++) {
    const at = first + r * EVENT_WORDS
    const type = words[at],
      ia = words[at + 1],
      ib = words[at + 2]
    if (type === EVENT.struck) {
      c.struck(ia, c.objectOf(ib))
      continue
    }
    const a = meshOf(ia),
      b = meshOf(ib)
    const name: ContactEventName = type === EVENT.end ? 'leave' : 'enter'
    const toA = toldOf(a, ib, c, TOLD[0]),
      toB = toldOf(b, ia, c, TOLD[1])
    emit(a, ib, toA, c.touching, name, floats, at)
    emit(b, ia, toB, c.touching, name, floats, at)
    // `contact` joins `enter` when the two touch for real (`EVENT.begin`): a pair that passes
    // through each other — a sensor, or channels that overlap — only reports presence.
    if (type !== EVENT.begin) continue
    emit(a, ib, toA, c.touching, 'contact', floats, at)
    emit(b, ia, toB, c.touching, 'contact', floats, at)
  }
}
