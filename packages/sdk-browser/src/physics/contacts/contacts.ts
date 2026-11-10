import { EVENT, EVENT_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import type { ContactEventName } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Bodied } from '../bodies/bodied.ts'

/** Hands the event to `self`'s handlers, built only when it has one: the other side named by
 *  `objectOf` from its engine id `other`. */
const emit = (
  self: Bodied | null,
  other: number,
  objectOf: (id: number) => Object3D | null,
  name: ContactEventName,
  floats: Float32Array,
  at: number,
) => {
  if (!self?.physics.listens) return
  const point = { x: floats[at + 4], y: floats[at + 5], z: floats[at + 6] }
  self.physics._emit(name, { other: objectOf(other), impulse: floats[at + 3], point })
}

/**
 * Hands a tick's `count` contact records, from word `first` of `words`, to both bodies' listeners:
 * `meshOf` names the mesh of an engine id, whose handlers hear it; `objectOf` what the other side
 * is told, as a scene query names it — the model of a cooked or a ragdoll's body, as Unreal's hit
 * names the skeletal mesh component a physics asset's body is of, the camera the character carries
 * for its inner capsule —; either `null` once that body left.
 */
export function emitContacts(
  words: Uint32Array,
  first: number,
  count: number,
  meshOf: (id: number) => Bodied | null,
  objectOf: (id: number) => Object3D | null,
) {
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
    emit(a, ib, objectOf, name, floats, at)
    emit(b, ia, objectOf, name, floats, at)
    if (!solid) continue
    emit(a, ib, objectOf, 'contact', floats, at)
    emit(b, ia, objectOf, 'contact', floats, at)
  }
}
