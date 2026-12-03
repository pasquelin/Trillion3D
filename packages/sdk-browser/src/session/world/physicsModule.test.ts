// The physics is a module, and its module is its one switch: the module's start and stop are the
// physics' life, `world.physics.enabled` writes the page's word on the module as
// `world.modules.set('physics', …)` does, and `createWorld`'s `physics` writes that word at the
// world's creation. A simulation a fatal failure ended reads off while its module stands on, and
// switched on again — by the page or by the editor — it is asked again. `world.modules.list()`
// names every module of the engine.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { ENGINE_MODULES } from '../../../../sdk-core/src/modules/table.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { families } from '../host/families.ts'
import { canvasOf } from './engineWorld.fixture.ts'
import type { WorldOptions } from './options.ts'
import { createWorld } from './world.ts'
import { createWorldModules } from './worldModules.ts'

const turn = () => new Promise((wake) => setImmediate(wake))

/** A world on a mock device, its physics' code a load that never ends (`load`, counted): no worker
 *  and no module are made, and a simulation switched on stays on its way. */
function worldOf(t: TestContext, options: WorldOptions = {}, load = () => new Promise(() => {})) {
  t.mock.method(console, 'warn', () => {})
  t.mock.method(console, 'error', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const loads = t.mock.method(families.physics, 'load', load as never)
  const gpu = fakeDevice(BACKEND)
  const world = createWorld(canvasOf(gpu.device), {
    interactive: false,
    device: gpu.device,
    ...options,
  })
  t.after(() => world.dispose())
  return { world, loads }
}

/** What `world.modules.state('physics')` says, its parts left out (it has none). */
const said = (world: ReturnType<typeof createWorld>) => {
  const { enabled, by } = world.modules.state('physics')
  return { enabled, by }
}

test('the physics module starts and stops the life bound to it, and stops it with the modules', () => {
  let changes = 0
  const modules = createWorldModules({ canvas: {} as never, changed: () => void changes++ })
  let running = false
  const switchTo = modules.bindPhysics({
    start: () => void (running = true),
    stop: () => void (running = false),
  })
  assert.equal(running, false, 'off by default: nothing started')
  switchTo(true)
  assert.deepEqual([running, modules.page.state('physics').by], [true, 'page'], 'the page’s word')
  switchTo(false)
  assert.equal(running, false, 'the page’s word off: stopped')
  modules.page.set('physics', true)
  assert.equal(running, true, 'the same word, through world.modules')
  modules.page.clear('physics')
  assert.deepEqual([running, modules.page.state('physics').by], [false, 'default'], 'back to off')
  modules.page.set('physics', true)
  modules.page.set('physics', true)
  assert.equal(changes, 0, 'the physics draws nothing: no light written again')
  modules.page.set('sky', true)
  modules.page.set('sky', true)
  assert.equal(changes, 1, 'a module drawn, once it starts; a word that changes nothing, none')
  modules.page.set('sky', { clouds: false })
  modules.page.set('sky', false)
  assert.equal(changes, 3, 'and once each time its parts change and it stops')
  modules.dispose()
  assert.equal(running, false, 'the modules disposed: stopped')
  switchTo(true)
  modules.page.set('stats', true)
  assert.equal(running, false, 'a word written on a world let go of starts nothing')
  assert.deepEqual(
    modules.page.list().map(({ state }) => state.enabled),
    ENGINE_MODULES.map(() => false),
    'and every module reads off',
  )
})

test('the modules list every module of the table, in its order, as they stand now', () => {
  const modules = createWorldModules({ canvas: {} as never, changed: () => {} })
  modules.bindPhysics({ start() {}, stop() {} })
  modules.page.set('sky', { clouds: false })
  modules.page.set('physics', true)
  const list = modules.page.list()
  assert.deepEqual(
    list.map(({ name }) => name),
    ENGINE_MODULES.map(({ name }) => name),
  )
  for (const [index, info] of list.entries()) {
    const { name, summary, parts, requires, enabledByDefault } = ENGINE_MODULES[index]!
    assert.deepEqual(
      { ...info, state: undefined },
      { name, summary, parts, requires, enabledByDefault, state: undefined },
    )
    assert.deepEqual(info.state, modules.page.state(name), `${name}: its state now`)
    assert.ok(Object.isFrozen(info) && Object.isFrozen(info.state), `${name}: a snapshot`)
    const { parts: merged } = info.state
    assert.ok(Object.isFrozen(merged), `${name}: its parts, frozen`)
    for (const fields of Object.values(merged))
      assert.ok(!fields || Object.isFrozen(fields), `${name}: a part's fields, frozen`)
  }
  assert.ok(Object.isFrozen(list))
  const [sky, stats, physics] = list
  assert.deepEqual(
    [sky!.state.enabled, sky!.state.parts.clouds, stats!.state.enabled, physics!.state.by],
    [true, false, false, 'page'],
  )
  modules.dispose()
})

test('world.physics.enabled is the page’s word on the physics module, both ways', (t) => {
  const { world } = worldOf(t)
  assert.deepEqual(said(world), { enabled: false, by: 'default' })
  world.physics.enabled = true
  assert.deepEqual(said(world), { enabled: true, by: 'page' })
  world.physics.enabled = false
  assert.deepEqual(said(world), { enabled: false, by: 'page' })
  world.modules.set('physics', true)
  assert.equal(world.physics.enabled, true, 'world.modules switches the physics on')
  world.modules.set('physics', false)
  assert.equal(world.physics.enabled, false, 'and off')
  world.modules.set('physics', true)
  world.modules.clear('physics')
  assert.deepEqual([world.physics.enabled, said(world)], [false, { enabled: false, by: 'default' }])
})

test('createWorld with physics writes the page’s word on its module', (t) => {
  const { world, loads } = worldOf(t, { physics: true })
  assert.deepEqual(said(world), { enabled: true, by: 'page' })
  assert.deepEqual([world.physics.enabled, loads.mock.callCount()], [true, 1], 'on its way')
  assert.equal(world.modules.list().find(({ name }) => name === 'physics')!.state.by, 'page')
})

/** The fatal failure of the physics' load, which stops the simulation, its module on. */
const REFUSED = new EngineError('FAMILY_LOAD_FAILED', 'the physics family did not load', {
  family: 'physics',
})

/** The word that switches the physics on, by who says it: the page's, or the editor's over it. */
const SWITCHED_ON = {
  page: (world: ReturnType<typeof createWorld>) => void (world.physics.enabled = true),
  editor: (world: ReturnType<typeof createWorld>) => world.modules.editor.set('physics', true),
} as const

for (const [by, switchOn] of Object.entries(SWITCHED_ON))
  test(`a simulation a fatal failure ended starts again when the ${by} switches it on, its module on all along`, async (t) => {
    let asked = 0
    const load = () => (++asked === 1 ? Promise.reject(REFUSED) : new Promise(() => {}))
    const { world } = worldOf(t, { physics: true }, load)
    await turn()
    assert.equal(world.physics.error, REFUSED)
    assert.deepEqual(
      [world.physics.enabled, said(world)],
      [false, { enabled: true, by: 'page' }],
      'stopped by its failure, its module still on',
    )
    switchOn(world)
    assert.deepEqual(
      [world.physics.enabled, said(world).by, asked],
      [true, by, 2],
      'asked again, whoever said the word',
    )
  })

// Behaviour: a clear is a word too — the editor's "on" cleared, the page's "on" beneath it leaves
// the module on, and a simulation a fatal failure ended starts again.
test('a clear that leaves the physics on starts again a simulation a fatal failure ended', async (t) => {
  let asked = 0
  const load = () => (++asked <= 2 ? Promise.reject(REFUSED) : new Promise(() => {}))
  const { world } = worldOf(t, { physics: true }, load)
  await turn()
  world.modules.editor.set('physics', true)
  await turn()
  assert.deepEqual(
    [world.physics.enabled, said(world), asked],
    [false, { enabled: true, by: 'editor' }, 2],
    'the page and the editor say on, and the simulation failed twice',
  )
  world.modules.editor.clear('physics')
  assert.deepEqual(
    [world.physics.enabled, said(world), asked],
    [true, { enabled: true, by: 'page' }, 3],
    'the page’s word holds: asked again',
  )
})

// Behaviour: the editor's word holds over the page's — a game's `world.physics.enabled = true` and
// `world.modules.set` kept beneath it, reading off and fetching nothing —, and cleared, gives the
// word back to the page's, which starts the simulation.
test('the editor’s off holds over the page’s on, and cleared lets the page’s word start it', (t) => {
  const { world, loads } = worldOf(t)
  world.modules.editor.set('physics', false)
  world.physics.enabled = true
  world.modules.set('physics', true)
  assert.deepEqual(
    [world.physics.enabled, said(world), loads.mock.callCount()],
    [false, { enabled: false, by: 'editor' }, 0],
    'off under the editor’s word: nothing started, nothing fetched',
  )
  assert.equal(world.modules.list().find(({ name }) => name === 'physics')!.state.by, 'editor')
  world.modules.editor.clear('physics')
  assert.deepEqual(
    [world.physics.enabled, said(world), loads.mock.callCount()],
    [true, { enabled: true, by: 'page' }, 1],
    'the page’s word holds again, and the simulation is on its way',
  )
})

test('the editor’s off on the sky holds over the scene’s word, and gives it back cleared', () => {
  let changes = 0
  const modules = createWorldModules({ canvas: {} as never, changed: () => void changes++ })
  modules.page.editor.set('sky', false)
  modules.scene(true)
  assert.deepEqual(
    [modules.sky.lights.length, modules.page.state('sky').by, changes],
    [0, 'editor', 0],
    'no sky lights, nothing drawn asked',
  )
  modules.page.editor.clear('sky')
  assert.equal(modules.page.state('sky').by, 'scene')
  assert.ok(modules.sky.lights.length > 0, 'the scene’s sky, its lights made')
  assert.equal(changes, 1, 'the lights asked once, as the sky started')
  modules.dispose()
})

test('a sky option the editor gives that no source could hold is refused and changes nothing', () => {
  let changes = 0
  const modules = createWorldModules({ canvas: {} as never, changed: () => void changes++ })
  modules.page.editor.set('sky', { clouds: false })
  const before = modules.page.state('sky')
  assert.throws(() => modules.page.editor.set('sky', { rain: true } as never), {
    code: 'INVALID_MODULE_OPTION',
  })
  // A field the sun does not have: refused by the sky's own check, before the manager holds it.
  assert.throws(() => modules.page.editor.set('sky', { sun: { nope: 1 } } as never), /sun/)
  assert.deepEqual([modules.page.state('sky'), changes], [before, 1])
  modules.dispose()
})
