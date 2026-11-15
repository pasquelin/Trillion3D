import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { Camera } from '../../../sdk-core/src/world/camera/camera.ts'
import { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { fields, type Fields } from '../api/fieldsFamily.ts'
import { registerWorld } from '../session/world/session.ts'
import type { World } from '../session/world/world.ts'
import type { WorldParts } from '../session/world/worldParts.ts'
import { worldPhysicsAlone } from './worldPhysics.fixture.ts'

/** The fields by name, loaded once: every call below checked and written at once. */
let byName: Fields
before(async () => {
  byName = await fields()
})

/** A world registered as `createWorld` registers one, its physics off — `handle` what
 *  `world.physics` holds —, the frames it asked; `state.disposed` makes its liveness check throw. */
function physics() {
  const asked = { frames: 0 }
  const runtime = { invalidate: () => void asked.frames++, explorer: null }
  const made = worldPhysicsAlone(runtime, new Object3D(), () => new Camera('perspective'))
  const state = { disposed: false }
  const live = () => {
    if (state.disposed) throw new Error('World disposed')
  }
  const world = {} as World
  const parts = { physics: made, live } as unknown as WorldParts
  registerWorld(
    world,
    { session: () => null, last: () => null, awaitPages: async () => {}, parts },
    {
      particles: [],
    },
  )
  return { world, handle: made.handle, asked, state }
}

test('a physics field written by name is its member’s write: same value, same frames asked', () => {
  const typed = physics()
  const named = physics()
  typed.handle.timeScale = 0.5
  byName.physics.set(named.world, 'timeScale', 0.5)
  typed.handle.simulationRange = 120
  byName.physics.set(named.world, 'simulationRange', 120)
  typed.handle.paused = true
  byName.physics.set(named.world, 'paused', true)
  for (const field of ['timeScale', 'simulationRange', 'paused', 'enabled'] as const)
    assert.equal(byName.physics.get(named.world, field), typed.handle[field], field)
  assert.equal(named.asked.frames, typed.asked.frames)
  assert.ok(named.asked.frames > 0)
  byName.physics.set(named.world, 'simulationRange', null)
  assert.equal(named.handle.simulationRange, null, 'null follows the camera’s far plane')
})

test('a field or a value the running physics does not take is refused by name, nothing written', () => {
  const { world, handle, asked } = physics()
  const frames = asked.frames
  // Names and values as a form reads them from a file: checked at run time alone.
  const set = (field: string, value: unknown) => () => byName.physics.set(world, field, value)
  assert.throws(
    set('step', 0.01),
    /^TypeError: physics: no field step: one of enabled, paused, timeScale, simulationRange, fixedStep, restitutionThreshold, penetrationSlop, budget$/,
  )
  assert.throws(set('timeScale', '2'), /^TypeError: physics\.timeScale: must be a number/)
  assert.throws(set('paused', 1), /^TypeError: physics\.paused: must be a boolean/)
  assert.throws(set('simulationRange', true), /must be a number or null/)
  assert.throws(set('timeScale', -1), /^RangeError: physics\.timeScale/, 'its bounds')
  assert.throws(() => byName.physics.get(world, String('gravityScale')), /no field gravityScale/)
  assert.throws(() => byName.physics.get({} as World, 'paused'), /^TypeError: physics: no world/)
  assert.deepEqual([handle.timeScale, handle.paused, handle.simulationRange], [1, false, null])
  assert.equal(asked.frames, frames, 'no frame asked')
})

test('the last write wins, typed or by name, in either order: every write by name is immediate', () => {
  const { world, handle } = physics()
  byName.physics.set(world, 'timeScale', 0.25)
  handle.timeScale = 2
  assert.equal(byName.physics.get(world, 'timeScale'), 2, 'typed last')
  handle.paused = true
  byName.physics.set(world, 'paused', false)
  assert.equal(handle.paused, false, 'by name last')
})

test('a literal name and its value are checked by TypeScript, a name read at run time by the engine', () => {
  const { world, handle } = physics()
  const scale: number = byName.physics.get(world, 'timeScale')
  assert.equal(scale, 1)
  // @ts-expect-error -- the option `step` is the running physics' `fixedStep`
  assert.throws(() => byName.physics.set(world, 'step', 1 / 120))
  // @ts-expect-error -- a switch takes no number
  assert.throws(() => byName.physics.set(world, 'paused', 0))
  const read: Record<string, unknown> = JSON.parse('{"field":"simulationRange","value":80}')
  byName.physics.set(world, String(read.field), read.value)
  assert.equal(handle.simulationRange, 80)
})

test('the options a session starts with, by name, are their members’ writes, refused as they are; budget whole, read back a copy', () => {
  const typed = physics()
  const named = physics()
  typed.handle.fixedStep = 1 / 120
  byName.physics.set(named.world, 'fixedStep', 1 / 120)
  typed.handle.restitutionThreshold = 2
  byName.physics.set(named.world, 'restitutionThreshold', 2)
  typed.handle.budget = { bodies: 512 }
  byName.physics.set(named.world, 'budget', { bodies: 512 })
  for (const field of ['fixedStep', 'restitutionThreshold', 'budget'] as const)
    assert.deepEqual(byName.physics.get(named.world, field), typed.handle[field], field)
  const read = byName.physics.get(named.world, 'budget')
  assert.notEqual(read, named.handle.budget, 'a copy')
  read.bodies = 1
  assert.equal(named.handle.budget.bodies, 512, 'the copy writes nothing')
  const set = (field: string, value: unknown) => () => byName.physics.set(named.world, field, value)
  assert.throws(set('fixedStep', 0), /^RangeError: physics\.step must be/, 'its member’s bounds')
  assert.throws(set('restitutionThreshold', -1), /^RangeError: physics\.restitutionThreshold/)
  assert.throws(set('budget', 512), /^TypeError: physics\.budget: must be an object/)
  assert.throws(set('budget', [512]), /^TypeError: physics\.budget must be an object/, 'its member')
  assert.throws(set('budget', null), /^TypeError: physics\.budget must be an object/)
  assert.throws(
    set('budget', { bodies: '512' }),
    /^TypeError: Physics budget "bodies" must be a number/,
  )
  assert.throws(set('budget', { triangles: 8 }), /^TypeError: Physics budget "triangles" does not/)
  assert.throws(() => ((named.handle.budget as never as { triangles: 8 }).triangles = 8), TypeError)
  for (const wrong of [{ bodies: -1 }, { bodies: 1.5 }, { threads: 0 }, { memoryBytes: NaN }])
    assert.throws(set('budget', wrong), /^RangeError: Physics budget "\w+" must be a whole/)
  assert.deepEqual(
    [named.handle.fixedStep, named.handle.restitutionThreshold, named.handle.budget.bodies],
    [1 / 120, 2, 512],
    'nothing written',
  )
})

test('a disposed world’s running physics refuses a write by name at the call, as its settings do: no physics woken', () => {
  const { world, handle, state } = physics()
  state.disposed = true
  assert.throws(() => byName.physics.set(world, 'enabled', true), /World disposed/)
  assert.equal(handle.enabled, false, 'never enabled')
})
