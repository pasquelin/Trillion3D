// What the page makes into an event of a tick's contact records (`contacts.ts` `emit`): a contact
// lighter than the least impulse its body's handlers ask (`ObjectPhysics.on`'s `leastImpulse`,
// `_contactLeast`) and an event of a name no handler of the body hears (`_hears`) reach no handler
// and build no event; the pair is listed open all the same.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EVENT, EVENT_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import {
  ObjectPhysics,
  type ContactEventName,
} from '../../../../sdk-core/src/physics/objectPhysics.ts'
import { emitContacts, type Touching } from './contacts.ts'

/** `records` — kind, two engine ids, impulse (N·s) — told through `parts` as a tick's events, then
 *  the step of each (all 0), as its result buffer holds them. */
function tell(
  parts: Parameters<typeof emitContacts>[3],
  ...records: [number, number, number, number][]
) {
  const out = new Uint32Array(records.length * (EVENT_WORDS + 1))
  const floats = new Float32Array(out.buffer)
  records.forEach(([type, a, b, impulse], r) => {
    out.set([type, a, b], r * EVENT_WORDS)
    floats[r * EVENT_WORDS + 3] = impulse
  })
  emitContacts(out, 0, records.length, parts, records.length * EVENT_WORDS, 0)
}

/** A dynamic body whose events handed to its handlers are listed by name (`_emit`). */
function listed() {
  const physics = new ObjectPhysics('dynamic')
  const names: ContactEventName[] = []
  const emit = physics._emit.bind(physics)
  physics._emit = (name, event, report) => {
    names.push(name)
    emit(name, event, report)
  }
  return { physics, names }
}

test('a contact lighter than its handlers ask, and an event no handler hears, are made into none', () => {
  const a = listed(),
    b = listed()
  const impulses: number[] = []
  a.physics.on('contact', (event) => impulses.push(event.impulse), { leastImpulse: 50 })
  b.physics.on('enter', () => {})
  assert.equal(a.physics._contactLeast, 50)
  const touching: Touching = new Map()
  const parts = {
    physicsOf: (id: number) => (id === 1 ? a.physics : id === 2 ? b.physics : null),
    ...{ objectOf: () => null, partOf: () => null, struck: () => {} },
    ...{ touching, left: [] },
  }
  tell(parts, [EVENT.begin, 1, 2, 100])
  tell(parts, [EVENT.end, 1, 2, 0], [EVENT.begin, 1, 2, 10])
  assert.deepEqual(impulses, [100], 'the heavy contact alone')
  assert.deepEqual(a.names, ['contact'], 'a: no enter nor leave it does not hear, no light contact')
  assert.deepEqual(b.names, ['enter', 'enter'], 'b: its enters alone, no contact')
  assert.deepEqual([...touching.get(a.physics)!], [2], 'the pair listed open all the same')
})
