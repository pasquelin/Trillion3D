import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createWebgpuBindIdentity } from './bindIdentity.ts'
import { entriesIdentity } from './entriesIdentity.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'

test('a family moves when one of the resources it names changes identity, and only then', () => {
  const identity = createWebgpuBindIdentity()
  const cache = {},
    table = {},
    pool = {}
  identity.next[0] = cache
  identity.next[1] = table
  identity.next[2] = pool
  assert.equal(identity.moved(), true, 'the first reading moves from nothing to the resources')
  assert.equal(identity.moved(), false, 'the same resources move nothing')
  // A resized pool: another object, same place.
  identity.next[2] = {}
  assert.equal(identity.moved(), true)
  assert.equal(identity.moved(), false, 'and the replacement is now what is held')
  // A resource that is gone moves the family as much as one that arrived.
  identity.next[0] = undefined
  assert.equal(identity.moved(), true)
})

/** `table` named beside `lights` as the family's next set of `identity`: whether the family moved. */
const naming =
  (identity: ReturnType<typeof createWebgpuBindIdentity>, lights: object) => (table: object) => {
    identity.next[0] = lights
    identity.next[1] = table
    return identity.moved()
  }

test('a family holding two identities finds both again when its resources take turns', () => {
  const identity = createWebgpuBindIdentity(2)
  const lights = {},
    even = {},
    odd = {}
  const name = naming(identity, lights)
  assert.equal(name(even), true, 'the first frame set is new')
  const evenSlot = identity.slot
  assert.equal(name(odd), true, 'so is the second')
  const oddSlot = identity.slot
  assert.notEqual(oddSlot, evenSlot, 'each in a slot of its own')
  for (let frame = 0; frame < 4; frame++) {
    assert.equal(name(even), false, 'the sets take turns: nothing moves')
    assert.equal(identity.slot, evenSlot)
    assert.equal(name(odd), false)
    assert.equal(identity.slot, oddSlot)
  }
  // A third set takes the slot named longest ago: the even one, the odd set named last.
  assert.equal(name(even), false)
  assert.equal(name({}), true)
  assert.equal(identity.slot, oddSlot, 'the odd set, named before the even one, gives its slot')
  assert.equal(name(even), false, 'the set named last is still held')
  assert.equal(name(odd), true, 'the set given up is new again')
})

test('an identity left unnamed for two rounds of turns lets go of what it named', async () => {
  const identity = createWebgpuBindIdentity(2)
  const lights = {}
  const name = naming(identity, lights)
  const before = new WeakRef(
    (() => {
      // The targets of the size before a resize: named in turn with the other set, then never again.
      const replaced = {}
      name(replaced)
      return replaced
    })(),
  )
  const current = {}
  assert.equal(name(current), true)
  for (let frame = 0; frame < 4; frame++)
    assert.equal(name(current), false, 'the set now named is held')
  assert.ok(
    await collectUntil(() => !before.deref()),
    'the set no longer named is no longer reached',
  )
  assert.equal(name(current), false)
  assert.equal(name({}), true, 'a new set takes the slot forgotten')
  assert.equal(name(current), false, 'beside the one still named')
})

test('a family cleared lets go of what it named last, its next reading moving', async () => {
  const identity = createWebgpuBindIdentity()
  const named = new WeakRef(
    (() => {
      // A target about to be given back, named by the family's last reading.
      const target = {}
      identity.next[0] = target
      identity.moved()
      return target
    })(),
  )
  identity.clear()
  assert.ok(await collectUntil(() => !named.deref()), 'what it named is no longer reached')
  identity.next[0] = {}
  assert.equal(identity.moved(), true)
})

test('a new identity takes the first slot holding none: the slots fill from 0, after a clear too', () => {
  const identity = createWebgpuBindIdentity(3)
  const name = (resource: object) => {
    identity.next.length = 0
    identity.next.push(resource)
    return identity.moved()
  }
  const [a, b, c, d] = [{}, {}, {}, {}]
  name(a)
  assert.equal(identity.slot, 0, 'the first identity named at the first slot')
  name(b)
  assert.equal(identity.slot, 1)
  identity.clear()
  name(c)
  assert.equal(identity.slot, 0, 'all forgotten, the slots fill from 0 again')
  name(d)
  name(a)
  assert.deepEqual([name(c), name(a), name(d)], [false, false, false], 'all three held')
  assert.equal(identity.slot, 1)
  identity.forget()
  assert.equal(name(b), true)
  assert.equal(identity.slot, 1, 'the slot forgotten, before the one named longest ago')
  assert.equal(name(c), false, 'which is still held')
})

test('entry membership, binding numbers and buffer ranges all invalidate without a second resource list', () => {
  const identity = createWebgpuBindIdentity()
  const binding = { buffer: {} as GPUBuffer, offset: 0, size: 16 }
  const entries: GPUBindGroupEntry[] = [{ binding: 0, resource: binding }]
  const moved = () => {
    identity.next.length = entriesIdentity(entries, identity.next)
    return identity.moved()
  }
  assert.equal(moved(), true)
  assert.equal(moved(), false)
  entries.push({ binding: 1, resource: {} as GPUSampler })
  assert.equal(moved(), true, 'only the entry list gained a resource')
  assert.equal(moved(), false)
  binding.offset = 8
  assert.equal(moved(), true)
  binding.size = 8
  assert.equal(moved(), true)
  entries[0].binding = 2
  assert.equal(moved(), true)
  entries.pop()
  assert.equal(moved(), true, 'removing an entry also invalidates')
  assert.equal(moved(), false)
})

test('a binding is whatever holds a `buffer`, even none or by inheritance; anything else is its own identity', () => {
  const buffer = {} as GPUBuffer
  const read = (resource: unknown) => {
    const next: unknown[] = []
    next.length = entriesIdentity([{ binding: 7, resource: resource as GPUBindingResource }], next)
    return next
  }
  assert.deepEqual(read({ buffer, offset: 4, size: 8 }), [7, buffer, 4, 8])
  assert.deepEqual(read({ buffer }), [7, buffer, 0, undefined], 'no offset reads as zero')
  assert.deepEqual(read({ buffer: undefined, size: 8 }), [7, undefined, 0, 8])
  assert.deepEqual(read(Object.create({ buffer, size: 2 })), [7, buffer, 0, 2])
  const view = {}
  assert.equal(read(view)[1], view)
  assert.deepEqual(read(undefined), [7, undefined])
  assert.throws(() => read(5), TypeError, 'a number holds nothing: refused as `in` refuses it')
})
