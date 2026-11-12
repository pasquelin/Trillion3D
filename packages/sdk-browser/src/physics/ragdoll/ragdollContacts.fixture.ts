/**
 * A test world's contacts told as a page's session tells them (`sessionMessages.ts`), which its
 * frames do not do by themselves: each step's records handed to the bodies that listen, and a blow a
 * ragdoll's reflexes answered to that ragdoll (`emitContacts`, `Ragdoll.on('struck')`).
 */
import { EVENT_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import { emitContacts } from '../contacts/contacts.ts'
import type { ragdollWorld } from './ragdoll.fixture.ts'

type World = Awaited<ReturnType<typeof ragdollWorld>>

/** What `world`'s contacts are told through, as a session hands them: the mesh of an engine id,
 *  what it is and the ragdoll's part it is, the ragdoll a blow struck, the pairs open. */
export const contactsOf = (world: World) => ({
  meshOf: world.bodies.meshOf,
  objectOf: world.bodies.slots.objectOf,
  partOf: world.bodies.slots.partOf,
  struck: world.bodies.slots.struck,
  touching: new Map(),
})

/** Tells `world`'s last step's records through `contacts` (`emitContacts`). */
export function tellContacts(world: World, contacts: ReturnType<typeof contactsOf>) {
  const words = world.jolt.events()
  emitContacts(words, 0, words.length / EVENT_WORDS, contacts)
}
