// What the tests of a tick's contact records (`contacts.ts`, `emitContacts`) tell them through: the
// records written as a tick's result buffer holds them, and the parts of bodies no object, part
// nor ragdoll names.
import { EVENT_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import { emitContacts, type Touching } from './contacts.ts'

/** What a tick's events are told through (`emitContacts`). */
type ContactParts = Parameters<typeof emitContacts>[3]

/** `records` — kind, two engine ids, and an impulse (N·s, none where left out) — told through
 *  `parts` as a tick's events, then the step of each (all 0), as its result buffer holds them; the
 *  leaves queued told first. */
export function tell(
  parts: ContactParts,
  ...records: (readonly [number, number, number, number?])[]
) {
  const out = new Uint32Array(records.length * (EVENT_WORDS + 1))
  const floats = new Float32Array(out.buffer)
  records.forEach(([type, a, b, impulse = 0], r) => {
    out.set([type, a, b], r * EVENT_WORDS)
    floats[r * EVENT_WORDS + 3] = impulse
  })
  emitContacts(out, 0, records.length, parts, records.length * EVENT_WORDS, 0)
}

/** The parts of bodies `physicsOf` names by engine id, their pairs open in `touching`: no object,
 *  part nor ragdoll is any of them, no leave is queued. */
export const bodiesOnly = (
  physicsOf: ContactParts['physicsOf'],
  touching: Touching = new Map(),
): ContactParts => ({
  physicsOf,
  objectOf: () => null,
  partOf: () => null,
  struck: () => {},
  touching,
  left: [],
})
