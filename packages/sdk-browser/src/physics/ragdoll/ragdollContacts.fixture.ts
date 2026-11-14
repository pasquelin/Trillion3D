/**
 * A test world's contacts told as a page's session tells them (`sessionMessages.ts`), which its
 * frames do not do by themselves: each step's records handed to the bodies that listen, and a blow a
 * ragdoll's reflexes answered to that ragdoll (`emitContacts`, `Ragdoll.on('struck')`).
 */
import { EVENT_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import { emitContacts, type Left } from '../contacts/contacts.ts'
import type { ragdollWorld } from './ragdoll.fixture.ts'

type World = Awaited<ReturnType<typeof ragdollWorld>>

/** What `world`'s contacts are told through, as a session hands them (`../bodies/bodies.ts`): the
 *  `physics` an engine id's body tells, what it is and the ragdoll's part it is, the ragdoll a blow
 *  struck, the pairs open and the leaves queued. */
export const contactsOf = (world: World) => ({
  physicsOf: world.bodies.slots.physicsOf,
  objectOf: world.bodies.slots.objectOf,
  partOf: world.bodies.slots.partOf,
  struck: world.bodies.slots.struck,
  touching: new Map(),
  left: [] as Left[],
})

/** Tells `world`'s last step's records through `contacts` (`emitContacts`), at step 0. */
export function tellContacts(world: World, contacts: ReturnType<typeof contactsOf>) {
  const events = world.jolt.events(),
    count = events.length / EVENT_WORDS
  // The records, then the step of each, as a tick's result buffer holds them.
  const words = new Uint32Array(events.length + count)
  words.set(events)
  emitContacts(words, 0, count, contacts, events.length, 0)
}
