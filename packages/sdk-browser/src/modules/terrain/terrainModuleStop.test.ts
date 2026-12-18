// The terrain module's stop and start: switched off, every terrain of the world lets go of all it
// built and stays in the scene, declared, whatever a page's listener throws; switched on again, it
// is built as a terrain made then is.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { reportsIn } from '../../session/thrown.fixture.ts'
import { stateOf } from './terrain.ts'
import { createTerrain } from './terrainCode.ts'
import { moduleWorld, OPTIONS, written, built } from './terrainModule.fixture.ts'

test('stopped, every terrain lets go of all it built and stays in the scene, declared', () => {
  const { world, scene, modules, steps, frame } = moduleWorld()
  const land = createTerrain(world, OPTIONS)
  const sign = new Group()
  land.add(sign)
  written(land)
  const events: boolean[] = []
  land.onStreaming(({ loaded }) => events.push(loaded))
  frame(4)
  assert.ok(stateOf(land).held.every((held) => held && held.level >= 0 && held.collider))
  assert.ok(land.children.length > 4, 'drawn, kept and solid meshes under it')
  modules.page.set('terrain', false)
  const state = stateOf(land)
  assert.equal(state.held.filter(Boolean).length, 0, 'no component held')
  assert.equal(land.children.length, 1, 'no mesh, keeper or collider left')
  assert.ok(land.children[0] === sign, "the page's child alone")
  assert.equal(steps.size, 0, 'no frame step, no budget')
  assert.ok(state.detach === null, 'bound to no world')
  assert.equal(events.filter((loaded) => !loaded).length, 4, 'each component told let go')
  assert.ok(land.parent === scene, 'its node in the scene')
  assert.equal(land.readHeights({ x: 10, z: 10, width: 3, depth: 1 }).join(), '2,2.5,2')
  frame(4)
  assert.equal(stateOf(land).held.filter(Boolean).length, 0, 'and nothing built while off')
  land.dispose()
  modules.page.set('terrain', true)
  assert.equal(steps.size, 0, 'disposed: never built again')
  assert.ok(stateOf(land).detach === null, 'bound to no world')
})

test('a streaming listener that throws as the module stops is reported, and every terrain is released', (t) => {
  const report = reportsIn(t)
  const { world, modules, steps, frame } = moduleWorld()
  const first = createTerrain(world, OPTIONS),
    second = createTerrain(world, OPTIONS)
  const thrown = new Error('a page’s listener')
  first.onStreaming(({ loaded }) => {
    if (!loaded) throw thrown
  })
  frame(4)
  modules.page.set('terrain', false)
  for (const land of [first, second]) {
    assert.equal(stateOf(land).held.filter(Boolean).length, 0, 'no component held')
    assert.ok(stateOf(land).detach === null, 'bound to no world')
  }
  assert.equal(steps.size, 0, 'no frame step, no budget')
  assert.equal(modules.page.state('terrain').enabled, false)
  assert.equal(report.reported.length, 4, "each of the first terrain's components' throw reported")
  assert.ok(report.reported.every((error) => error === thrown))
  modules.page.set('terrain', true)
  assert.equal(steps.size, 3, 'each terrain bound once again, and their one budget')
  for (const land of [first, second]) land.dispose()
})

test('a streaming listener that throws as the world ends lets the end go on', (t) => {
  const report = reportsIn(t)
  const { world, modules, frame } = moduleWorld()
  const first = createTerrain(world, OPTIONS),
    second = createTerrain(world, OPTIONS)
  first.onStreaming(() => {
    throw new Error('World disposed')
  })
  frame(4)
  report.reported.length = 0
  // What follows the modules' end in the world's (the session's, the device's) runs after this call.
  assert.doesNotThrow(() => modules.dispose())
  for (const land of [first, second])
    assert.ok(stateOf(land).detach === null, 'every terrain released')
  assert.equal(report.reported.length, 4, 'each throw reported')
})

test('started again, a terrain is built as one made then is: heights, levels and collision', () => {
  const again = moduleWorld()
  const land = createTerrain(again.world, OPTIONS)
  written(land)
  again.frame(4)
  again.modules.page.set('terrain', false)
  // A write while off is kept, and built at the start.
  land.writeHeights({ x: 20, z: 20, width: 2, depth: 1 }, [-1, -1.5])
  again.modules.page.set('terrain', true)
  assert.equal(again.steps.size, 2, 'its frame step and its budget again')
  again.frame(4)
  const direct = moduleWorld()
  const made = createTerrain(direct.world, OPTIONS)
  written(made)
  made.writeHeights({ x: 20, z: 20, width: 2, depth: 1 }, [-1, -1.5])
  direct.frame(4)
  const all = { x: 0, z: 0, width: 33, depth: 33 }
  assert.deepEqual(land.readHeights(all), made.readHeights(all), 'the same heights')
  assert.ok(built(made).every(Boolean), 'every component built')
  assert.deepEqual(built(land), built(made), 'the same levels, meshes and collision')
  for (const one of [land, made]) one.dispose()
})

/** Whether `promise` settled at the next turn, and how. */
async function settled(promise: Promise<void>) {
  let state = 'pending'
  promise.then(
    () => (state = 'resolved'),
    () => (state = 'rejected'),
  )
  await new Promise((resolve) => setTimeout(resolve, 0))
  return state
}

test('a wait for the collision outlives the module stopped and is kept as it starts again', async () => {
  const { world, modules, frame } = moduleWorld()
  const land = createTerrain(world, OPTIONS)
  const waiting = land.solidAt(1, 1)
  modules.page.set('terrain', false)
  assert.equal(await settled(waiting), 'pending', 'stopped: its collision comes back at its start')
  modules.page.set('terrain', true)
  frame(4)
  assert.equal(await settled(waiting), 'resolved')
  land.dispose()
})

test('the world disposed refuses every wait for its terrains’ collision, and every one asked after', async () => {
  for (const on of [true, false]) {
    const { world, modules } = moduleWorld()
    const land = createTerrain(world, OPTIONS)
    if (!on) modules.page.set('terrain', false)
    const waiting = land.solidAt(1, 1)
    modules.dispose()
    const refused = { code: 'INVALID_TERRAIN', message: /disposed before its collision was loaded/ }
    await assert.rejects(waiting, refused, on ? 'module on' : 'module off')
    await assert.rejects(land.solidAt(1, 1), refused, 'asked after')
  }
})
