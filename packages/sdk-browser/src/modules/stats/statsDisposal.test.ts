// A world disposed while a stats panel on it holds a system's word (`createWorld`, its stats module
// and the panel's code on the kit's document): the dispose completes and throws nothing, the panel
// gives back no word into the world gone — whose settings refuse a write — and no panel is left or
// mounted again on it. A panel that held words in two worlds, one of them disposed, gives the other
// its words back.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { statsParts } from '../../../../sdk-core/src/modules/stats/descriptor.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { canvasOf } from '../../session/world/engineWorld.fixture.ts'
import { createWorld } from '../../session/world/world.ts'
import { worldPartsOf } from '../../session/world/session.ts'
import { pageWordsOf } from '../../session/world/pageWords.ts'
import { findAll, installDocument } from './panel/dom.fixture.ts'
import { createSystemKeeps } from './panel/systemSwitch.ts'
import { type SystemsWorld } from './panel/systems.ts'
import { systemNamed } from './panel/systems.fixture.ts'

/** Some turns of the event loop: a panel's code asked lands in them, and the panel mounts. */
async function turns() {
  for (let k = 0; k < 20; k++) await new Promise((resolve) => setImmediate(resolve))
}

/** A world `createWorld` makes on the kit's device, its canvas in `parent` where given — where the
 *  stats module's own panel would stand —, disposed after `t` where the test did not. */
function worldOf(t: TestContext, parent?: object) {
  installGpuGlobals()
  const gpu = fakeDevice(BACKEND)
  const canvas = canvasOf(gpu.device)
  if (parent) Object.defineProperty(canvas, 'parentElement', { value: parent })
  const world = createWorld(canvas, { interactive: false, device: gpu.device })
  t.after(() => world.dispose())
  return world
}

/** The page's panel opened on a world under the kit's document: its panels counted, a system's
 *  switch clicked by its label. */
async function panelOn(t: TestContext) {
  t.mock.method(console, 'warn', () => {})
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const page = installDocument()
  t.after(page.restore)
  const world = worldOf(t, page.body)
  const handle = worldPartsOf(world)!.modules.openStats({
    parts: statsParts(undefined),
    parent: page.body as unknown as HTMLElement,
  })
  await handle.ready
  const panels = () => findAll(page.body, (element) => element.className === 't3s').length
  const click = (label: string) =>
    findAll(
      page.body,
      (element) =>
        element.className.split(' ').includes('t3s-field') &&
        element.children[0]?.textContent === label,
    )[0].children[1].children[0].dispatch('click')
  return { world, panels, click }
}

test('a world disposed while its panel holds a setting and a module off: the dispose throws nothing, no panel is left', async (t) => {
  const { world, panels, click } = await panelOn(t)
  assert.equal(panels(), 1)
  click('Lights')
  click('Shadows')
  assert.equal(pageWordsOf(world)!.setting('directLights'), false, 'held off')
  assert.doesNotThrow(() => world.dispose())
  await turns()
  assert.equal(panels(), 0, 'no panel left nor mounted again on the world gone')
})

test('the modules disposed while the panel holds a module off: no panel is left', async (t) => {
  const { world, panels, click } = await panelOn(t)
  click('Shadows')
  worldPartsOf(world)!.modules.dispose()
  await turns()
  assert.equal(panels(), 0)
})

test('words held in two worlds, one disposed: the other gets its words back, nothing throws', (t) => {
  const keeps = createSystemKeeps()
  const lights = systemNamed('lights')
  const [gone, kept] = [worldOf(t), worldOf(t)]
  keeps.switch(lights, gone as unknown as SystemsWorld, false)
  keeps.switch(lights, kept as unknown as SystemsWorld, false)
  gone.dispose()
  assert.doesNotThrow(() => keeps.giveBack())
  assert.equal(pageWordsOf(kept)!.setting('directLights'), undefined, 'given back')
})

test('a world disposed is let go as the rows are drawn, not held till the next click or the close', (t) => {
  const keeps = createSystemKeeps()
  const world = worldOf(t)
  keeps.switch(systemNamed('lights'), world as unknown as SystemsWorld, false)
  assert.equal(keeps.holds(world as unknown as SystemsWorld), true, 'held while it stands')
  world.dispose()
  keeps.forgetGone()
  assert.equal(keeps.holds(world as unknown as SystemsWorld), false, 'let go once gone')
})
