import { createBodySlots } from '../bodies/bodySlots.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PHYSICS_STEP,
  DEFAULT_MATTER,
  DEFAULT_PHYSICS_BUDGET,
} from '../../../../sdk-core/src/physics/options.ts'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { BODY_INDEX, FLAG, OP } from '../../../../sdk-core/src/physics/layout.ts'
import { ObjectPhysics, type PhysicsHost } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import { SOFT_VERTEX_WORDS, SOFT_WORDS } from '../../../../sdk-core/src/physics/soft/softLayout.ts'
import { type SoftBodyOptions, SOFT_DAMPING } from '../../../../sdk-core/src/physics/soft/soft.ts'

import { plane } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { pastTheLast } from '../../../../sdk-core/src/world/geometry/corners.fixture.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createPhysicsBodies } from '../bodies/bodies.ts'
import type { Bodied } from '../bodies/bodied.ts'
import { createSessionHost } from '../session/sessionHost.ts'
import { createPendingPushes } from '../session/sessionPushes.ts'
import { createPhysicsPoses } from '../poses.ts'
import { createSoftVertices } from './softVertices.ts'
import { createSoftTick } from '../recordTick.ts'

/** A scene whose bodies are written to `writer`, `softVertices` soft vertices allowed. */
function sceneOf(softVertices: number, host = {} as PhysicsHost) {
  const scene = new Group(),
    writer = new CommandWriter()
  const budget = { ...DEFAULT_PHYSICS_BUDGET, bodies: 4, softVertices }
  const state = createPhysicsPoses(4, scene).state
  const bodies = createPhysicsBodies(writer, budget, host, scene, state, {
    fixedStep: PHYSICS_STEP,
  })
  const cloth = (segments: number, options: Partial<SoftBodyOptions> = {}) => {
    const mesh = new Mesh(plane(1, 1, segments, segments), new Material('meshStandard'))
    mesh.physics = { type: 'cloth', ...options } as SoftBodyOptions
    scene.add(mesh)
    return mesh as Bodied
  }
  return { scene, writer, bodies, cloth }
}

test('soft-body vertices past their budget are refused with PHYSICS_BUDGET, and freed on removal', () => {
  const { writer, bodies, cloth } = sceneOf(100)
  const small = cloth(5),
    large = cloth(10)
  const refused: { code: string; details: object }[] = []
  bodies.reconcile(new Set(), (error) => refused.push(error as (typeof refused)[number]))
  assert.equal(refused[0]?.code, 'PHYSICS_BUDGET', '121 vertices past 100')
  assert.deepEqual(refused[0].details, { budget: 'softVertices', limit: 100, requested: 157 })
  assert.equal(large.physics._host, null)
  assert.equal(bodies.count.softVertices, 36, 'the 6 × 6 cloth is counted')
  assert.equal(writer.take()[0], OP.soft)
  bodies.removeAt(small.physics._index)
  assert.equal(bodies.count.softVertices, 0)
})

/** A cloth of `geometry` in its slot, its geometry vertices mapped to the simulated vertices `map`
 *  names; its engine `id`, and the soft vertices drawn of its records (`createSoftVertices`). */
function drawnCloth(geometry = plane(), map = Uint32Array.of(1, 0, 0)) {
  const mesh = new Mesh(geometry, new Material('meshStandard'))
  const physics = new ObjectPhysics({ type: 'cloth' })
  mesh.physics = physics
  const slots = createBodySlots(10)
  const id = slots.take({ mesh: mesh as Bodied, physics })
  const bodies = { slots, softMap: (index: number) => (index === (id & BODY_INDEX) ? map : null) }
  return { mesh, physics, id, soft: createSoftVertices(bodies, 10) }
}

/** Records of body 9 (one vertex, gone) and body `id` (its vertices at `places`, three numbers
 *  each). */
function softRecords(id: number, places: number[]) {
  const words = new Uint32Array(2 + 3 + 2 + places.length)
  words.set([9, 1], 0)
  words.set([id, places.length / 3], 5)
  new Float32Array(words.buffer).set(places, 7)
  return words
}

test('a tick’s soft records reach physics.vertices, each geometry vertex from its simulated one', () => {
  const { physics, id, soft } = drawnCloth()
  const words = softRecords(id, [1, 2, 3, 4, 5, 6])
  assert.equal(soft.receive({ words, befores: null }, 1), 1, 'the body that left is skipped')
  assert.equal(soft.apply(1, false), false, 'drawn on its newest state')
  assert.deepEqual([...physics.vertices!], [4, 5, 6, 1, 2, 3, 1, 2, 3])
  assert.equal(soft.receive(null, 1), 0)
})

test('a soft body whose mesh’s physics is cleared or replaced before its tick is drawn into the physics it was made with: nothing throws, the new one holds nothing of it', () => {
  for (const next of [null, new ObjectPhysics({ type: 'cloth' })]) {
    const { mesh, physics, id, soft } = drawnCloth()
    mesh.physics = next
    const how = next ? 'replaced' : 'cleared'
    const words = softRecords(id, [1, 2, 3, 4, 5, 6])
    assert.equal(soft.receive({ words, befores: null }, 1), 1, `${how}: kept`)
    soft.apply(1, false)
    assert.deepEqual([...physics.vertices!], [4, 5, 6, 1, 2, 3, 1, 2, 3], how)
    assert.equal(next?.vertices ?? null, null, how)
  }
})

// Drawn where the simulation leaves it, a soft body's normals are made again from every triangle
// that names a vertex.
test('a soft body’s normals leave out a triangle naming a vertex past its positions', () => {
  const geometry = pastTheLast()
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(12), 3))
  const { id, soft } = drawnCloth(geometry, Uint32Array.of(0, 1, 2, 3))
  soft.receive({ words: softRecords(id, [1, 1, 1, 4, 1, 1, 4, 5, 1, 9, 9, 9]), befores: null }, 1)
  soft.apply(1, false)
  assert.deepEqual([...geometry.attributes.normal.array], [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0])
})

test('a soft body is drawn at the bodies’ time, between its states of the two steps that bracket it', () => {
  const { physics, id, soft } = drawnCloth()
  soft.receive({ words: softRecords(id, [0, 0, 0, 2, 0, 0]), befores: null }, 1)
  soft.receive({ words: softRecords(id, [0, 4, 0, 4, 0, 0]), befores: null }, 1)
  // Half a step on: half way from its record of the step before to its newest.
  assert.equal(soft.apply(0.5, false), true, 'on its way')
  assert.deepEqual([...physics.vertices!], [3, 0, 0, 0, 2, 0, 0, 2, 0])
  // A tick of two steps brings its record of the step before: drawn from there, not from the last.
  const befores = softRecords(id, [0, 8, 0, 6, 0, 0])
  soft.receive({ words: softRecords(id, [0, 12, 0, 8, 0, 0]), befores }, 2)
  soft.apply(0.25, true)
  assert.deepEqual([...physics.vertices!], [6.5, 0, 0, 0, 9, 0, 0, 9, 0])
  // Late, it is moved on along that step; on time again, landed on its newest.
  soft.apply(1.5, true)
  assert.deepEqual([...physics.vertices!].slice(0, 2), [9, 0])
  assert.equal(soft.apply(1, false), false)
  assert.deepEqual([...physics.vertices!].slice(0, 2), [8, 0])
})

test('a second soft body in the geometry another draws itself into is refused by name', () => {
  const { bodies, cloth } = sceneOf(100)
  const [left, right] = [cloth(2), cloth(2)]
  ;[left.name, right.name, right.geometry] = ['left', 'right', left.geometry]
  const refused: { code: string; details: object }[] = []
  bodies.reconcile(new Set(), (error) => refused.push(error as (typeof refused)[number]))
  const named = refused.map(({ code, details }) => [code, details])
  assert.deepEqual(named, [['PHYSICS_FAILED', { name: 'right', shares: 'left' }]])
  right.geometry = left.geometry.clone()
  bodies.reconcile(new Set(), (error) => assert.fail(String(error)))
  assert.equal(bodies.count.bodies, 2, 'its own geometry, it is made')
})

test('a tick keeps each soft body once, where its last step left it, and a step before', () => {
  const tick = createSoftTick()
  tick.gather(Uint32Array.of(5, 1, 1, 1, 1, 6, 1, 2, 2, 2), true)
  tick.gather(Uint32Array.of(5, 1, 3, 3, 3), true)
  // A run of no step that left it as it was keeps its step before.
  tick.gather(Uint32Array.of(5, 1, 3, 3, 3), false)
  const { words, befores } = tick.take()!
  assert.deepEqual([...words], [5, 1, 3, 3, 3, 6, 1, 2, 2, 2])
  assert.deepEqual([...befores!.subarray(0, 6)], [5, 1, 1, 1, 1, ~6 >>> 0], 'met once: no body')
  assert.equal(tick.take(), null)
  // One that moved it in place leaves no step to draw it over; none written twice, none sent.
  tick.gather(Uint32Array.of(5, 1, 1, 1, 1), true)
  tick.gather(Uint32Array.of(5, 1, 4, 4, 4), false)
  assert.deepEqual([...tick.take()!.befores!], [5, 1, 4, 4, 4])
  tick.gather(Uint32Array.of(5, 1, 1, 1, 1), true)
  assert.equal(tick.take()!.befores, null)
})

/** The SOFT words `obj.physics = options` writes for a 1 × 1 cloth scaled 2, 3, 4, as floats. */
function softWords(options: Partial<SoftBodyOptions>, then = (_: Bodied) => {}) {
  const { writer, bodies, cloth } = sceneOf(100)
  const mesh = cloth(1, options)
  mesh.scale.set(2, 3, 4)
  then(mesh)
  bodies.reconcile(new Set(), (e) => assert.fail(String(e)))
  return new Float32Array(writer.take().buffer)
}

test('obj.physics gives a soft body its friction, restitution, pull and damping, else defaults', () => {
  const own = { friction: 0.25, restitution: 0.75, gravityScale: 0.5, damping: { linear: 0.625 } }
  // Scale, then friction, restitution, gravity scale, linear damping (softCommands.ts).
  assert.deepEqual([...softWords(own).subarray(9, 16)], [2, 3, 4, 0.25, 0.75, 0.5, 0.625])
  // Left out, any soft body loses a hundredth of its speed a step; declared, even none, its own.
  assert.deepEqual(
    [...softWords({}).subarray(12, 16)],
    [DEFAULT_MATTER.friction, DEFAULT_MATTER.restitution, 1, SOFT_DAMPING].map(Math.fround),
  )
  assert.equal(softWords({ damping: { linear: 0 } })[15], 0, 'none declared, none kept')
  assert.equal(softWords({ type: 'volume' })[15], Math.fround(SOFT_DAMPING), 'a volume alike')
})

test('obj.physics gives a soft body its stretch, bend, pressure, pins and mass, set or written', () => {
  const words = softWords({ type: 'volume', stretch: 0.25, bend: 0.5, pressure: 0.5, pins: [0] })
  assert.deepEqual([...words.subarray(16, 19)], [0.25, 0.5, 0.5], 'stretch, bend, pressure')
  // The cloth's four vertices, `x, y, z, mass` each, follow the fixed words.
  const mass = (w: Float32Array) =>
    w.subarray(SOFT_WORDS, SOFT_WORDS + 4 * SOFT_VERTEX_WORDS).filter((_, i) => i % 4 === 3)
  assert.equal(mass(words)[0], 0, 'the pin weighs nothing')
  const sum = (w: Float32Array) => mass(w).reduce((a, b) => a + b)
  assert.ok(Math.abs(sum(softWords({ mass: 2 })) - 2) < 1e-6, 'given')
  assert.ok(Math.abs(sum(softWords({ mass: 2 }, (m) => (m.physics.mass = 3))) - 3) < 1e-6, 'set')
})

test('a soft body with a contact handler asks for its events when made, and as handlers come and go', () => {
  let session: PhysicsHost | null = null
  const host = { flagged: (body: ObjectPhysics) => session!.flagged(body) } as PhysicsHost
  const { writer, bodies, cloth } = sceneOf(100, host)
  session = createSessionHost(
    writer,
    () => bodies.meshes,
    () => {},
    () => {},
    createPendingPushes(),
  )
  const mesh = cloth(1)
  const stop = mesh.physics.on('enter', () => {})
  bodies.reconcile(new Set(), (e) => assert.fail(String(e)))
  const made = writer.take(),
    flags = SOFT_WORDS + 4 * SOFT_VERTEX_WORDS + 6
  assert.equal(made[0], OP.soft)
  assert.deepEqual([...made.subarray(flags)], [OP.flags, 0, FLAG.events], 'made, then listened to')
  stop()
  assert.deepEqual([...writer.take()], [OP.flags, 0, 0], 'no handler left, no events')
})
