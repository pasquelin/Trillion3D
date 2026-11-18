// The world's ring of tyre marks: full, it writes its oldest node over, a strip whose last node went
// beginning anew; the heads of the strips under way stand under the wheels as drawn; a clear lets
// every mark go, the module off holds nothing; a vehicle's own marks are set live; a step allocates
// nothing once a vehicle's tracks are made.
import test from 'node:test'
import assert from 'node:assert/strict'
import { leastHeapGrowth } from '../../../runtime/collect.fixture.ts'
import { PHYSICS_MATERIALS } from '../../../physics/index.ts'
import { WHEEL_TYRE_AT, WHEEL_TYRE_WORDS } from '../../../physics/vehicle/engine.ts'
import { MARKS_MODULE } from '../descriptor.ts'
import { layVehicleMarks } from './layMarks.ts'
import { MARK_NODE, MARK_NODE_WORDS } from './markLayout.ts'
import { writeMarkHeads } from './markHeads.ts'
import { clearMarks, nodeHeld, TRACK, TRACK_WORDS } from './markStore.ts'
import { carAt, heldNodes, markRig } from './marks.fixture.ts'
import { vehicleMarksFault } from './vehicleMarks.ts'

test('the marks module is on by default, with no part nor requirement', () => {
  const { name, enabledByDefault, requires, parts } = MARKS_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['marks', true, [], []])
})

test('a full ring writes its oldest node over; a strip whose last node went begins anew', () => {
  const { store, step } = markRig('car', 3)
  for (let k = 0; k < 40; k++) step((w) => ({ ...carAt(k * 0.3)(w), along: 6 }))
  assert.equal(store.count, 3, 'the ring full')
  assert.ok(store.laid > 40, `${store.laid} nodes laid`)
  const nodes = heldNodes(store)
  assert.deepEqual(
    nodes.map((n) => n.index).sort((a, b) => a - b),
    [0, 1, 2],
    'every index held once',
  )
  for (const { previous } of nodes)
    assert.ok(previous === -1 || (previous >= 0 && previous < 3), `previous ${previous}`)
  // Four wheels lay four nodes a step in a ring of three: a wheel's last node is written over by
  // the others before its next, and each of its nodes begins a strip again.
  assert.ok(
    nodes.every((n) => n.previous < 0),
    'strips begun again',
  )
  assert.equal(nodeHeld(store, store.laid - 4), false, 'four back is gone')
  assert.equal(nodeHeld(store, store.laid - 3), true, 'three back is held')
})

test('a head stands under its wheel as drawn, on its last sample’s ground, after its strip’s last node', () => {
  const { store, step, made, root } = markRig()
  for (let k = 0; k < 6; k++) step((w) => ({ ...carAt(k * 0.3)(w), along: 6, y: 0.02 }))
  root.updateMatrixWorld()
  const into = new Float32Array(8 * MARK_NODE_WORDS)
  assert.equal(writeMarkHeads(store, into, 8), 4, 'one a wheel that marks')
  const { state } = store.byOwner.get(made)!
  for (let w = 0; w < 4; w++) {
    const at = w * MARK_NODE_WORDS,
      e = made.wheels[w].matrixWorld.elements
    const head = [...into.subarray(at + MARK_NODE.x, at + MARK_NODE.x + 3)]
    assert.ok(Math.abs(head[0] - e[12]) < 1e-5 && Math.abs(head[2] - e[14]) < 1e-5, 'under it')
    assert.ok(Math.abs(head[1] - 0.02) < 1e-6, 'on its ground')
    assert.equal(into[at + MARK_NODE.previous], state[w * TRACK_WORDS + TRACK.last])
    assert.equal(into[at + MARK_NODE.birth], Math.fround(store.clock![0]), 'born now')
  }
  assert.equal(writeMarkHeads(store, into, 2), 4, 'how many, whatever the room')
  made._host = null
  assert.equal(writeMarkHeads(store, into, 8), 0, 'a vehicle taken out marks no more')
  assert.equal(store.tracks.length, 0, 'its tracks let go')
})

test('a clear lets every mark go and cuts each strip; the module off holds nothing at the next step', () => {
  const { store, step } = markRig()
  for (let k = 0; k < 10; k++) step((w) => ({ ...carAt(k * 0.3)(w), along: 6 }))
  const revision = store.revision
  clearMarks(store)
  assert.deepEqual([store.count, store.laid, store.revision], [0, 0, revision + 1])
  step((w) => ({ ...carAt(3)(w), along: 6 }))
  assert.equal(heldNodes(store).filter((n) => n.previous < 0).length, 4, 'each wheel anew')
  store.drawn = false
  step((w) => ({ ...carAt(3.3)(w), along: 6 }))
  assert.deepEqual([store.nodes, store.count, store.tracks.length], [undefined, 0, 0])
  step((w) => ({ ...carAt(3.6)(w), along: 6 }))
  assert.equal(store.laid, 0, 'nothing laid while off')
})

test('a vehicle’s own marks are set while it drives: off, its strips cut; a narrower contact, narrower strips', () => {
  const { store, step, made } = markRig()
  for (let k = 0; k < 6; k++) step((w) => ({ ...carAt(k * 0.3)(w), along: 6 }))
  made.set({ marks: { contactWidth: 0.5 } })
  step((w) => ({ ...carAt(1.8)(w), along: 6 }))
  const newest = store.nodes!
  assert.ok(
    Math.abs(
      newest[((store.laid - 1) % store.capacity) * MARK_NODE_WORDS + MARK_NODE.halfWidth] - 0.05,
    ) < 1e-6,
  )
  made.set({ marks: { enabled: false } })
  const laid = store.laid
  for (let k = 7; k < 12; k++) step((w) => ({ ...carAt(k * 0.3)(w), along: 6 }))
  assert.ok(store.laid <= laid + 4, 'at most each strip’s last sample, then nothing')
  const settled = store.laid
  step((w) => ({ ...carAt(4)(w), along: 6 }))
  assert.equal(store.laid, settled)
  assert.match(vehicleMarksFault({ slideStart: 5, slideFull: 2 }) ?? '', /slideStart/)
  assert.match(vehicleMarksFault({ contactWidth: 0 }) ?? '', /contactWidth/)
  assert.match(vehicleMarksFault({ tread: 1 } as never) ?? '', /no field tread/)
  assert.equal(vehicleMarksFault({ loadRest: null, treadPitch: 0.05 }), undefined)
})

test('a step allocates nothing once the vehicle’s tracks are made', () => {
  const { store, step, made, words, floats } = markRig()
  step((w) => ({ ...carAt(0)(w), along: 8 }))
  const ahead = 10 / 60
  const once = () => {
    store.clock![0] += 1 / 60
    for (let w = 0; w < 4; w++) floats[w * WHEEL_TYRE_WORDS + WHEEL_TYRE_AT.contactPoint] += ahead
    layVehicleMarks(made, words, floats, 0)
  }
  const grown = leastHeapGrowth(once)
  assert.ok(grown < 50_000, `${grown} bytes over ten thousand steps`)
  assert.ok(store.count > 0)
})

test('the grounds a tyre marks: a road keeps its rubber, soft ones take its print', () => {
  const { asphalt, sand, snow, grass, mud, ice } = PHYSICS_MATERIALS
  assert.deepEqual([asphalt.rubber, asphalt.print], [1, 0])
  for (const soft of [sand, snow, grass, mud]) assert.ok(soft.print > 0 && soft.rubber < 0.2)
  assert.ok(mud.print > snow.print && snow.print > sand.print && sand.print > grass.print)
  assert.ok(ice.friction < snow.friction && snow.friction < asphalt.friction)
})
