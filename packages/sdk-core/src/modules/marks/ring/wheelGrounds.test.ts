// A vehicle's wheels' grounds and tyre's law, read once a step for its marks and its sounds
// (`wheelGrounds.ts`): the sounds hear the step its marks read without reading it again, and read it
// themselves where the marks read none. What the ground keeps of a tyre is read at every step, as it
// stands: a material's own rubber and print over its preset, a body's over its material's, a height
// field's quad material over the body's — a page's write marks from the next step —; a share past 0
// to 1 is refused where it is written, a material's as a write by name is, a body's as its other
// numbers are. The body itself is named once, where it changes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Material } from '../../../world/material/material.ts'
import type { Mesh } from '../../../world/object/mesh.ts'
import { PHYSICS_MATERIALS } from '../../../physics/index.ts'
import { dropVehicleMarks } from './layMarks.ts'
import { resolveVehicleMarks } from './vehicleMarksRead.ts'
import { carAt, GROUNDS, heldNodes, markRig } from './marks.fixture.ts'
import { groundsOf, heardWheelGrounds, WHEEL_GROUND } from './wheelGrounds.ts'

test('the sounds hear the step the marks read, unread again; then read their own', () => {
  const rig = markRig()
  const marks = resolveVehicleMarks(rig.made.spec.marks, false)
  rig.step((w) => ({ ...carAt(0)(w), along: 6, body: GROUNDS.asphalt }))
  const { state } = groundsOf(rig.made),
    laid = state[WHEEL_GROUND.rubber]
  assert.ok(laid > 0, 'a slide lays rubber')
  // A mark of the marks' read: a read again would write the rubber the words lay.
  state[WHEEL_GROUND.rubber] = 0.125
  const heard = heardWheelGrounds(rig.made, marks, rig.words, rig.floats, 0)
  assert.equal(heard.state[WHEEL_GROUND.rubber], 0.125, 'the marks’ read, heard as it stood')
  const again = heardWheelGrounds(rig.made, marks, rig.words, rig.floats, 0)
  assert.equal(again.state[WHEEL_GROUND.rubber], laid, 'heard once: the next read anew')
})

test('a record a run of no step rewrote after the step the marks read is heard as it stands', () => {
  const rig = markRig()
  const marks = resolveVehicleMarks(rig.made.spec.marks, false)
  rig.step((w) => ({ ...carAt(0)(w), along: 6, body: GROUNDS.asphalt }))
  assert.ok(groundsOf(rig.made).state[WHEEL_GROUND.rubber] > 0, 'the marks read a slide')
  // The newest record rewritten in place, no step taken: every wheel off the ground.
  const none = new Float32Array(rig.floats.length)
  const heard = heardWheelGrounds(rig.made, marks, new Uint32Array(none.buffer), none, 0)
  assert.equal(heard.state[WHEEL_GROUND.on], 0, 'off the ground, as the record stands')
  assert.equal(heard.state[WHEEL_GROUND.rubber], 0, 'no squeal of the step before')
})

test('marks off, the sounds read the grounds themselves', () => {
  const rig = markRig()
  rig.made.set({ marks: { enabled: false } })
  rig.step((w) => ({ ...carAt(0)(w), along: 6 }))
  assert.equal(groundsOf(rig.made).fresh, false, 'no marks read')
  const marks = resolveVehicleMarks(rig.made.spec.marks, false)
  const heard = heardWheelGrounds(rig.made, marks, rig.words, rig.floats, 0)
  assert.ok(heard.state[WHEEL_GROUND.rubber] > 0, 'read from the words')
})

/** The print of the last node `rig` lays rolling six steps from `from` along x on the body of engine
 *  id `body`, at terrain rank `rank`, its full share's load: the ground's own print. */
function lastPrint(rig: ReturnType<typeof markRig>, body: number, from: number, rank = -1) {
  const laid = rig.store.laid
  for (let k = 0; k < 6; k++) rig.step((w) => ({ ...carAt(from + k * 0.3)(w), body, rank }))
  assert.ok(rig.store.laid > laid + 1, 'a strip laid')
  return heldNodes(rig.store).at(-1)!.print
}

test('a material’s own print over its preset, then a body’s over it, each read by the next step', () => {
  const rig = markRig()
  const sand = rig.grounds[GROUNDS.sand] as Mesh
  const worn = sand.material as Material
  assert.equal(lastPrint(rig, GROUNDS.sand, 0), PHYSICS_MATERIALS.sand.print)
  worn.print = 0.75
  assert.equal(lastPrint(rig, GROUNDS.sand, 1.8), 0.75, 'the material’s, written live')
  sand.physics!.print = 0.25
  assert.equal(lastPrint(rig, GROUNDS.sand, 3.6), 0.25, 'the body’s over its material’s')
  sand.physics!.print = undefined
  worn.print = undefined
  assert.equal(lastPrint(rig, GROUNDS.sand, 5.4), PHYSICS_MATERIALS.sand.print, 'both let go')
})

test('a height field’s quad material over its body’s share, a quad that names none the body’s', () => {
  const rig = markRig()
  const field = rig.grounds[GROUNDS.sandField]!
  const heights = new Float32Array(9)
  field.physics = {
    type: 'static',
    print: 0.25,
    shape: {
      type: 'heightField',
      sampleCount: 3,
      quad: 1,
      heights,
      materials: [{}, { print: 0.75 }],
    },
  }
  assert.equal(lastPrint(rig, GROUNDS.sandField, 0, 0), 0.25, 'the body’s')
  assert.equal(lastPrint(rig, GROUNDS.sandField, 1.8, 1), 0.75, 'the quad’s')
})

test('a rubber or a print past 0 to 1 is refused, on a material and on a body', () => {
  const worn = new Material('meshStandard', { physics: 'sand', rubber: 0.5 })
  assert.equal(worn.rubber, 0.5)
  assert.throws(() => (worn.print = 1.5), TypeError)
  assert.throws(() => new Material('meshStandard', { rubber: -0.1 }), TypeError)
  const sand = markRig().grounds[GROUNDS.sand]!
  assert.throws(() => (sand.physics!.rubber = 2), RangeError)
  assert.throws(() => (sand.physics = { type: 'static', print: -1 }), RangeError)
  assert.equal(sand.physics!.print, undefined, 'the body as it was')
})

test('a wheel’s ground is named once a body: no step hands its id to the host', () => {
  const rig = markRig()
  const host = rig.made._host!,
    named = host.meshOf.bind(host)
  let calls = 0
  host.meshOf = (id) => {
    calls++
    return named(id)
  }
  for (let k = 0; k < 6; k++) rig.step(carAt(k * 0.3))
  assert.equal(calls, rig.wheels.length, 'once a wheel, at its first step on the asphalt')
  rig.step((w) => ({ ...carAt(1.8)(w), body: GROUNDS.sand }))
  assert.equal(calls, 2 * rig.wheels.length, 'again where the body changes')
})

test('a wheel off the ground holds no ground: one the page takes out meanwhile is let go', () => {
  const rig = markRig()
  rig.step(carAt(0))
  const { meshes } = groundsOf(rig.made)
  assert.ok(
    meshes.every((mesh) => mesh === rig.grounds[GROUNDS.asphalt]),
    'named on the road',
  )
  rig.step(() => null)
  assert.deepEqual(meshes, [null, null, null, null], 'let go in the air')
})

test('a vehicle taken out lets its grounds go: made again elsewhere, its wheels read the body the same id names there', () => {
  const rig = markRig()
  rig.step(carAt(0))
  const { meshes } = groundsOf(rig.made)
  assert.ok(
    meshes.every((mesh) => mesh === rig.grounds[GROUNDS.asphalt]),
    'named on the road',
  )
  dropVehicleMarks(rig.made)
  // Made again in another world, its wheels never off the ground: the same engine id names another
  // body there.
  const elsewhere = rig.grounds[GROUNDS.sand]
  rig.made._host!.meshOf = () => elsewhere
  rig.step(carAt(0.3))
  assert.ok(
    groundsOf(rig.made).meshes.every((mesh) => mesh === elsewhere),
    'the body there, not the mesh of the world it left',
  )
})

test('a wheel landing on the body it left names its mesh again alone: the host is not asked whether it moves', () => {
  const rig = markRig()
  const host = rig.made._host!,
    named = host.meshOf.bind(host),
    moves = host.moves.bind(host)
  let meshes = 0,
    asked = 0
  host.meshOf = (id) => {
    meshes++
    return named(id)
  }
  host.moves = (id) => {
    asked++
    return moves(id)
  }
  rig.step(carAt(0))
  rig.step(() => null)
  rig.step(carAt(0.3))
  const { length } = rig.wheels
  assert.equal(asked, length, 'asked once a wheel, at its first step on the asphalt')
  assert.equal(meshes, 2 * length, 'its mesh named again at the landing')
  assert.ok(
    groundsOf(rig.made).meshes.every((mesh) => mesh === rig.grounds[GROUNDS.asphalt]),
    'on the road again',
  )
  rig.step(() => null)
  rig.step((w) => ({ ...carAt(0.6)(w), body: GROUNDS.sand }))
  assert.equal(asked, 2 * length, 'landing on another body, asked again')
})
