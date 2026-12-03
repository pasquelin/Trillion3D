// The sweeps of the possessed avatars' arms a session answers, on its own body slots and without a
// worker: the bodies under an avatar — a page's meshes, a model's cooked bodies, a ragdoll's parts —
// read again only when the slots make or let go of one of them, or its tree changes; its set written
// before the sweep that names it, given back emptied when it holds one body again or is let go of;
// the slots heard only while an avatar is in hand.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { BODY_INDEX, CAST_AT } from '../../../../sdk-core/src/physics/layout.ts'
import { createBodySlots, type SlotOwner } from '../bodies/bodySlots.ts'
import type { SessionParts } from '../session/sessionParts.ts'
import { createAvatarProbes } from './avatarProbes.ts'

/** The probes of a session over its own body slots: what they post to the worker (`posted`), the
 *  sweeps they ask (`swept`: the one body passed through, the set), each read of the bodies under an
 *  avatar and each tree change handed on (`told`). */
function probing() {
  const slots = createBodySlots(16)
  const posted: { set: number; ids: number[] }[] = [],
    swept: number[][] = [],
    told = { reads: 0, structure: 0 }
  const worker = {
    postMessage: (m: { set: number; ids: Uint32Array }) => posted.push({ ...m, ids: [...m.ids] }),
  }
  const { bodiesOf } = slots
  slots.bodiesOf = (nodes, out) => (told.reads++, bodiesOf(nodes, out))
  const parts = { s: { ready: true }, worker, bodies: { slots } } as unknown as SessionParts
  const probes = createAvatarProbes(parts, {
    castTo: (query) => void swept.push([query[CAST_AT.ignored], query[CAST_AT.ignoredSet]]),
    structure: () => void told.structure++,
  })
  /** A body made for `owner`: its engine id. */
  const take = (owner: object) => slots.take(owner as SlotOwner)
  const page = (node: Object3D) => take({ mesh: node, physics: { type: 'dynamic' } })
  return { slots, posted, swept, told, probes, take, page }
}

/** Sorted, as the page sends a set. */
const sorted = (...ids: number[]) => ids.sort((a, b) => a - b)

test('an avatar’s sweep follows the bodies the session’s slots make and let go of under it', () => {
  const { slots, posted, swept, told, probes, page } = probing()
  const avatar = new Object3D(),
    wheel = new Object3D()
  avatar.add(wheel)
  const own = page(avatar)
  assert.equal(slots.heard, null, 'no avatar: no slot heard')
  const probe = probes.armProbe(avatar)
  const sweep = () => (probe([0, 0, 0], [0, 0, 1], 0.1, 'camera', () => {}), swept.at(-1))
  assert.deepEqual(sweep(), [own, 0], 'one body, by itself')
  // A body made under it: both by the first set, written before the sweep.
  const second = page(wheel)
  assert.deepEqual(sweep(), [NO_INDEX, 1])
  assert.deepEqual(posted.at(-1), { type: 'ignore', set: 1, ids: sorted(own, second) })
  // A body made elsewhere, the tree changed elsewhere: nothing read again, the controls told.
  const reads = told.reads
  page(new Object3D())
  probes.structure(new Object3D())
  for (let i = 0; i < 5; i++) sweep()
  assert.equal(told.reads, reads, 'no read of the bodies')
  assert.equal(posted.length, 1)
  assert.equal(told.structure, 1)
  // One let go of by the slots: one left, by itself, the set given back emptied.
  slots.release(second & BODY_INDEX)
  assert.deepEqual(sweep(), [own, 0])
  assert.deepEqual(posted.at(-1), { type: 'ignore', set: 1, ids: [] })
  // A body moved under it, made long before: heard through the tree's change.
  const visitor = new Object3D(),
    third = page(visitor)
  wheel.add(visitor)
  probes.structure(wheel)
  assert.deepEqual(sweep(), [NO_INDEX, 1])
  assert.deepEqual(posted.at(-1), { type: 'ignore', set: 1, ids: sorted(own, third) })
  // Let go of: its set emptied, the slots no more heard.
  probes.unprobe(avatar)
  assert.deepEqual(posted.at(-1), { type: 'ignore', set: 1, ids: [] })
  assert.equal(slots.heard, null)
})

test('an avatar’s sweep passes through a model’s cooked bodies and a ragdoll’s parts under it', () => {
  const { posted, swept, probes, take, page } = probing()
  const avatar = new Object3D(),
    car = new Object3D(),
    rider = new Object3D()
  avatar.add(car, rider)
  const own = page(avatar)
  // A loaded model's cooked collision, its soft body, a ragdoll whose root rides on the avatar.
  const chassis = take({ model: car, body: {} }),
    tile = take({ model: car, tile: {} }),
    cloth = take({ model: car, soft: {} }),
    limb = take({ model: rider, ragdoll: {} })
  // Elsewhere, another model's: not the avatar's.
  take({ model: new Object3D(), body: {} })
  const probe = probes.armProbe(avatar)
  probe([0, 0, 0], [0, 0, 1], 0.1, 'camera', () => {})
  assert.deepEqual(swept.at(-1), [NO_INDEX, 1])
  assert.deepEqual(posted.at(-1), {
    type: 'ignore',
    set: 1,
    ids: sorted(own, chassis, tile, cloth, limb),
  })
})
