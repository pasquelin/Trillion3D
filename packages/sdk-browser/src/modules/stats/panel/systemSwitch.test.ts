// The systems' switches on a real world's registry and modules (`worldSwitches`,
// `createWorldModules`, registered as `createWorld` registers a world): turned off, a system's word
// is written at the page's priority over what the page held; turned on again, the page's own word
// comes back as it was — its value, its module's word, its effects' parts —, never a scene's copied
// into it; a system off by default or held off by the quality is turned on by its value on, and
// turned off again gives the page's layer back as it was.
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerWorld } from '../../../session/world/session.ts'
import { worldSwitches } from '../../../session/world/switches.ts'
import { createWorldModules } from '../../../session/world/worldModules.ts'
import { countingRuntime } from '../../../session/world/switches.fixture.ts'
import type { World } from '../../../session/world/world.ts'
import type { WorldParts } from '../../../session/world/worldParts.ts'
import { pageWordsOf } from '../../../session/world/pageWords.ts'
import { switchSystem } from './systemSwitch.ts'
import { PANEL_SYSTEMS, systemOn, type SystemsWorld } from './systems.ts'

/** A world as `createWorld` registers one: its switches, which carry the families' accessors and
 *  the level, and its modules, `world.modules` the page's words on them. */
function realWorld() {
  const switches = worldSwitches({}, () => countingRuntime().runtime as never, { last: null })
  const modules = createWorldModules({ canvas: {} as never, changed: () => {} })
  const world = switches as unknown as SystemsWorld
  Object.defineProperty(world, 'modules', { value: modules.page })
  const parts = { switches, modules } as unknown as WorldParts
  registerWorld(world as unknown as World, {
    ...{ session: () => null, last: () => null, awaitPages: async () => {} },
    parts,
  })
  return { world, settings: switches.settings, modules, page: pageWordsOf(world)! }
}

const system = (id: string) => PANEL_SYSTEMS.find((one) => one.id === id)!

/** The viewer's click on the switch of `id`: the system turned the other way. */
const click = (world: SystemsWorld, id: string) =>
  switchSystem(system(id), world, !systemOn(system(id), world))

test("a module turned off and on again: the page's own word comes back, or none", () => {
  const { world, modules, page } = realWorld()
  click(world, 'shadows')
  assert.equal(page.module('shadows'), false, 'off at the page')
  click(world, 'shadows')
  assert.equal(page.module('shadows'), undefined, 'the page held none: none again')
  assert.equal(modules.page.state('shadows').by, 'default')
  modules.page.set('fog', true)
  click(world, 'fog')
  click(world, 'fog')
  assert.equal(page.module('fog'), true, "the page's own word, kept")
})

test("the effects' parts are written into the page's own word, which comes back whole", () => {
  const { world, modules, page } = realWorld()
  modules.page.set('effects', { outline: false })
  click(world, 'bloom')
  click(world, 'motionBlur')
  assert.deepEqual(page.module('effects'), { outline: false, bloom: false, motionBlur: false })
  click(world, 'bloom')
  assert.deepEqual(page.module('effects'), { outline: false, motionBlur: false })
  click(world, 'motionBlur')
  assert.deepEqual(page.module('effects'), { outline: false }, "the page's own word, whole")
})

test("another source's parts are never copied into the page's word", () => {
  const { world, modules, page } = realWorld()
  modules.page.editor.set('effects', { depthOfField: false })
  click(world, 'bloom')
  assert.deepEqual(page.module('effects'), { bloom: false }, "the page's word holds its own part")
  click(world, 'bloom')
  assert.equal(page.module('effects'), undefined, 'none again')
  assert.equal(modules.page.state('effects').parts.depthOfField, false, "the editor's kept")
})

test('the parts of a page that held no word give it back none, whichever part comes back first', () => {
  const { world, page } = realWorld()
  click(world, 'bloom')
  click(world, 'motionBlur')
  click(world, 'motionBlur')
  assert.deepEqual(page.module('effects'), { bloom: false })
  click(world, 'bloom')
  assert.equal(page.module('effects'), undefined)
})

test("a setting turned off and on again: the page's own value comes back, or none", () => {
  const { world, settings, page } = realWorld()
  click(world, 'lights')
  assert.equal(page.setting('directLights'), false)
  click(world, 'lights')
  assert.equal(page.setting('directLights'), undefined, 'the page held none')
  settings.set('localExposure', true, 'page')
  click(world, 'localExposure')
  click(world, 'localExposure')
  assert.equal(page.setting('localExposure'), true, "the page's own value, kept")
})

test('a system off by default is turned on by its value on; off again, the page holds none', () => {
  const { world, page } = realWorld()
  assert.equal(systemOn(system('tracedTranslucency'), world), false, 'the raster by default')
  click(world, 'tracedTranslucency')
  assert.equal(systemOn(system('tracedTranslucency'), world), true, 'traced, as asked')
  assert.equal(page.setting('rayTracedTranslucency'), 'on')
  click(world, 'tracedTranslucency')
  assert.equal(systemOn(system('tracedTranslucency'), world), false)
  assert.equal(page.setting('rayTracedTranslucency'), undefined)
})

test('a system the quality holds off is turned on over it; off again, the quality decides', () => {
  const { world, settings, page } = realWorld()
  settings.set('antialiasing', 'off', 'quality')
  assert.equal(systemOn(system('antialiasing'), world), false)
  click(world, 'antialiasing')
  assert.equal(systemOn(system('antialiasing'), world), true, "the engine's own level")
  click(world, 'antialiasing')
  assert.equal(page.setting('antialiasing'), undefined)
  assert.equal(systemOn(system('antialiasing'), world), false, "the quality's off again")
})
