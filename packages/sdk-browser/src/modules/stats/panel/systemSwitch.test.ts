// The systems' switches on a real world's registry and modules (`worldSwitches`,
// `createWorldModules`, registered as `createWorld` registers a world): turned off, a system's word
// is written at the page's priority over what the page held; turned on again, the page's own word
// comes back as it was — its value, its module's word, its effects' parts —, never a scene's copied
// into it; a system off by default or held off by the quality is turned on by its value on, and
// turned off again gives the page's layer back as it was; a word the page wrote while the panel held
// a system stands, and is the one given back; the panel's close gives every word back but those.
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerWorld } from '../../../session/world/session.ts'
import { worldSwitches } from '../../../session/world/switches.ts'
import { createWorldModules } from '../../../session/world/worldModules.ts'
import { countingRuntime } from '../../../session/world/switches.fixture.ts'
import type { World } from '../../../session/world/world.ts'
import type { WorldParts } from '../../../session/world/worldParts.ts'
import { pageWordsOf } from '../../../session/world/pageWords.ts'
import { createSystemKeeps } from './systemSwitch.ts'
import { systemApplies, systemOn, type SystemsWorld } from './systems.ts'
import { systemNamed } from './systems.fixture.ts'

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
  const keeps = createSystemKeeps()
  /** The viewer's click on the switch of `id`: the system turned the other way. */
  const click = (id: string) =>
    keeps.switch(systemNamed(id), world, !systemOn(systemNamed(id), world))
  return { world, settings: switches.settings, modules, page: pageWordsOf(world)!, keeps, click }
}

test("a module turned off and on again: the page's own word comes back, or none", () => {
  const { modules, page, click } = realWorld()
  click('shadows')
  assert.equal(page.module('shadows'), false, 'off at the page')
  click('shadows')
  assert.equal(page.module('shadows'), undefined, 'the page held none: none again')
  assert.equal(modules.page.state('shadows').by, 'default')
  modules.page.set('fog', true)
  click('fog')
  click('fog')
  assert.equal(page.module('fog'), true, "the page's own word, kept")
})

test('a world whose every word is given back is no longer held', () => {
  const { world, keeps, click } = realWorld()
  click('shadows')
  assert.equal(keeps.holds(world), true, 'its word held')
  click('shadows')
  assert.equal(keeps.holds(world), false, 'given back: nothing held')
  click('fog')
  click('fog')
  assert.equal(keeps.holds(world), false, 'nor after another')
})

test("the effects' parts are written into the page's own word, which comes back whole", () => {
  const { modules, page, click } = realWorld()
  modules.page.set('effects', { outline: false })
  click('bloom')
  click('motionBlur')
  assert.deepEqual(page.module('effects'), { outline: false, bloom: false, motionBlur: false })
  click('bloom')
  assert.deepEqual(page.module('effects'), { outline: false, motionBlur: false })
  click('motionBlur')
  assert.deepEqual(page.module('effects'), { outline: false }, "the page's own word, whole")
})

test("another source's parts are never copied into the page's word", () => {
  const { modules, page, click } = realWorld()
  modules.page.editor.set('effects', { depthOfField: false })
  click('bloom')
  assert.deepEqual(page.module('effects'), { bloom: false }, "the page's word holds its own part")
  click('bloom')
  assert.equal(page.module('effects'), undefined, 'none again')
  assert.equal(modules.page.state('effects').parts.depthOfField, false, "the editor's kept")
})

test('the parts of a page that held no word give it back none, whichever part comes back first', () => {
  const { page, click } = realWorld()
  click('bloom')
  click('motionBlur')
  click('motionBlur')
  assert.deepEqual(page.module('effects'), { bloom: false })
  click('bloom')
  assert.equal(page.module('effects'), undefined)
})

test("a setting turned off and on again: the page's own value comes back, or none", () => {
  const { settings, page, click } = realWorld()
  click('lights')
  assert.equal(page.setting('directLights'), false)
  click('lights')
  assert.equal(page.setting('directLights'), undefined, 'the page held none')
  settings.set('localExposure', true, 'page')
  click('localExposure')
  click('localExposure')
  assert.equal(page.setting('localExposure'), true, "the page's own value, kept")
})

test('a system off by default is turned on by its value on; off again, the page holds none', () => {
  const { world, page, click } = realWorld()
  assert.equal(systemOn(systemNamed('tracedTranslucency'), world), false, 'the raster by default')
  click('tracedTranslucency')
  assert.equal(systemOn(systemNamed('tracedTranslucency'), world), true, 'traced, as asked')
  assert.equal(page.setting('rayTracedTranslucency'), 'on')
  click('tracedTranslucency')
  assert.equal(systemOn(systemNamed('tracedTranslucency'), world), false)
  assert.equal(page.setting('rayTracedTranslucency'), undefined)
})

test('a system the quality holds off is turned on over it; off again, the quality decides', () => {
  const { world, settings, page, click } = realWorld()
  settings.set('antialiasing', 'off', 'quality')
  assert.equal(systemOn(systemNamed('antialiasing'), world), false)
  click('antialiasing')
  assert.equal(systemOn(systemNamed('antialiasing'), world), true, "the engine's own level")
  click('antialiasing')
  assert.equal(page.setting('antialiasing'), undefined)
  assert.equal(systemOn(systemNamed('antialiasing'), world), false, "the quality's off again")
})

test('the page writes while the panel holds a system off: its newer word stands and comes back', () => {
  const { world, modules, settings, page, click } = realWorld()
  click('shadows')
  modules.page.set('shadows', true)
  click('shadows')
  assert.equal(page.module('shadows'), false, "off again over the page's own on")
  click('shadows')
  assert.equal(page.module('shadows'), true, "the page's newer word, not the one before it")
  click('lights')
  settings.set('directLights', true, 'page')
  click('lights')
  click('lights')
  assert.equal(page.setting('directLights'), true, "the page's newer value")
  click('bloom')
  modules.page.set('effects', { bloom: true, outline: false })
  click('bloom')
  assert.deepEqual(page.module('effects'), { bloom: false, outline: false })
  click('bloom')
  assert.deepEqual(page.module('effects'), { bloom: true, outline: false }, "the page's newer word")
  assert.equal(systemOn(systemNamed('bloom'), world), true)
})

test("as the panel closes, each world gets back the page's words it held, but where the page wrote since", () => {
  const { modules, page, keeps, click } = realWorld()
  modules.page.set('fog', true)
  click('fog')
  click('shadows')
  click('lights')
  click('bloom')
  click('motionBlur')
  modules.page.set('shadows', true)
  keeps.giveBack()
  assert.equal(page.module('fog'), true, "the page's own word back")
  assert.equal(page.setting('directLights'), undefined, 'none held: none')
  assert.equal(page.module('effects'), undefined, 'none held: none')
  assert.equal(page.module('shadows'), true, 'written since: it stands')
})

test('two parts held, the page writes the effects between: its word stands, and comes back', () => {
  const { modules, page, click } = realWorld()
  click('bloom')
  click('motionBlur')
  const written = { bloom: false, motionBlur: false, outline: false }
  modules.page.set('effects', written)
  click('bloom')
  assert.deepEqual(page.module('effects'), { ...written, bloom: true }, 'on over the page’s word')
  click('bloom')
  assert.deepEqual(page.module('effects'), written, "the page's word, not the panel's old copy")
  click('motionBlur')
  click('motionBlur')
  assert.deepEqual(page.module('effects'), written)
})

test('the page writes the effects, then another system is clicked: the effects stay the page’s', () => {
  const { modules, page, keeps, click } = realWorld()
  click('bloom')
  modules.page.set('effects', { bloom: true })
  click('shadows')
  keeps.giveBack()
  assert.deepEqual(page.module('effects'), { bloom: true }, "the page's word stands at the close")
  assert.equal(page.module('shadows'), undefined)
})

test("two parts held, the page writes its effects on whole: a part turned off and on gives the page's word back, not a held part's old one", () => {
  const { modules, page, click } = realWorld()
  click('bloom')
  click('motionBlur')
  modules.page.set('effects', true)
  click('bloom')
  click('bloom')
  assert.equal(page.module('effects'), true, "the page's own word, whole")
})

test("the page turned the effects off: a part turned on runs alone, and off again gives the page's off back", () => {
  const { world, modules, page, click, keeps } = realWorld()
  modules.page.set('effects', false)
  click('bloom')
  assert.equal(systemOn(systemNamed('bloom'), world), true, 'the bloom on')
  for (const other of ['motionBlur', 'depthOfField'])
    assert.equal(systemOn(systemNamed(other), world), false, `${other} still off`)
  assert.equal(modules.page.state('effects').parts.outline, false, 'the outline still off')
  click('bloom')
  assert.equal(page.module('effects'), false, "the page's off, whole")
  click('bloom')
  click('motionBlur')
  click('bloom')
  assert.equal(systemOn(systemNamed('motionBlur'), world), true, 'the motion blur on')
  assert.equal(systemOn(systemNamed('bloom'), world), false, 'the bloom off again')
  assert.equal(systemOn(systemNamed('depthOfField'), world), false, 'the depth of field still off')
  keeps.giveBack()
  assert.equal(page.module('effects'), false, "the page's off at the close")
})

test('the page writes the very word the panel left: it is the page’s own, and stands at the close', () => {
  const { modules, settings, page, keeps, click } = realWorld()
  click('shadows')
  modules.page.set('shadows', false)
  click('lights')
  settings.set('directLights', false, 'page')
  click('bloom')
  modules.page.set('effects', { bloom: false })
  keeps.giveBack()
  assert.equal(page.module('shadows'), false, "the page's off stands")
  assert.equal(page.setting('directLights'), false, "the page's value stands")
  assert.deepEqual(page.module('effects'), { bloom: false }, "the page's effects stand")
})

test('a system the editor decides is refused: its module, its part, its setting, the others left', () => {
  const { world, modules, settings } = realWorld()
  const applies = (id: string) => systemApplies(systemNamed(id), world)
  assert.equal(applies('shadows'), true, 'the page decides')
  modules.page.editor.set('shadows', true)
  assert.equal(applies('shadows'), false, "the editor's module")
  modules.page.editor.set('effects', { depthOfField: false })
  assert.equal(applies('depthOfField'), false, "the editor's part")
  assert.equal(applies('bloom'), true, 'a part the editor leaves')
  modules.page.editor.set('effects', false)
  assert.equal(applies('bloom'), false, 'the effects the editor turned off')
  settings.set('directLights', true, 'editor')
  assert.equal(applies('lights'), false, "the editor's setting")
  assert.equal(applies('localExposure'), true, 'a setting the editor leaves')
})

test('the lights the editor turns off grey the light shafts they draw, as the page turning them off does', () => {
  const { world, settings } = realWorld()
  const applies = (id: string) => systemApplies(systemNamed(id), world)
  assert.equal(applies('lightShafts'), true, 'the lights on')
  settings.set('directLights', false, 'editor')
  assert.equal(applies('lights'), false, "the editor's setting")
  assert.equal(applies('lightShafts'), false, 'no lights to draw them')
  settings.set('directLights', true, 'editor')
  assert.equal(applies('lightShafts'), true, 'the editor turns the lights on again')
})

test('the bounced light runs while its module and its setting are both on, and is switched by both', () => {
  const { world, settings, page, keeps, click } = realWorld()
  const on = () => systemOn(systemNamed('bounce'), world)
  assert.equal(on(), true, 'both on by default')
  settings.set('bounce', false, 'page')
  assert.equal(on(), false, 'its setting off: no bounce, the module on')
  click('bounce')
  assert.equal(on(), true, 'both on, as asked')
  assert.equal(page.setting('bounce'), true)
  click('bounce')
  assert.equal(page.setting('bounce'), false, "the page's off back")
  assert.equal(page.module('bounce'), undefined, 'the page held no word on the module: none')
  settings.clear('bounce', 'page')
  click('bounce')
  assert.equal(page.module('bounce'), false, 'the module off')
  assert.equal(page.setting('bounce'), false, 'its setting off')
  keeps.giveBack()
  assert.equal(page.module('bounce'), undefined, 'none held: none')
  assert.equal(page.setting('bounce'), undefined, 'none held: none')
})
