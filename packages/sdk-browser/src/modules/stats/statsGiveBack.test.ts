// A stats panel the page opened on a world (`world.modules` and its stats module, the panel's code
// as the page loads it) whose systems' switches hold a system off: its stop gives the page's word
// back from inside the stats module's stop, a write into the modules while they are applied. The
// modules take it once their apply is done (`createWorldModules`' settle): no panel is mounted again
// over the one that stops, none is left behind, and no module runs that its words switch off.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { statsParts } from '../../../../sdk-core/src/modules/stats/descriptor.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createWorldSettings } from '../../session/world/settings.ts'
import { registerWorld } from '../../session/world/session.ts'
import type { StatsSource } from './collect.ts'
import { findAll, installDocument } from './panel/dom.fixture.ts'

/** Some turns of the event loop: a panel's code asked lands in them, and the panel mounts. */
async function turns() {
  for (let k = 0; k < 20; k++) await new Promise((resolve) => setImmediate(resolve))
}

/** A world's modules under a page of the kit's document, their stats watching a world registered as
 *  `createWorld` registers one, that draws when the test asks, whose `modules` are the page's words
 *  on them. */
async function opened(t: TestContext) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const page = installDocument()
  t.after(page.restore)
  const modules = createWorldModules({
    canvas: { parentElement: page.body } as never,
    changed: () => {},
  })
  t.after(() => modules.dispose())
  const hooks: ((frame: { metrics: FrameMetrics }) => void)[] = []
  const world = {
    onFrame(hook: (frame: { metrics: FrameMetrics }) => void) {
      hooks.push(hook)
      return () => void hooks.splice(hooks.indexOf(hook), 1)
    },
    diagnostic: {
      time: { open: async () => ({ read: () => null, flush: async () => {}, close() {} }) },
    },
    modules: modules.page,
  } as unknown as StatsSource
  // Registered as `createWorld` registers a world: the page's own words are read from its parts.
  const parts = { modules, switches: { settings: createWorldSettings() } } as never
  const live = { session: () => null, last: () => null, awaitPages: async () => {}, parts }
  registerWorld(world, live)
  modules.bind(world)
  const handle = modules.openStats({
    parts: statsParts(undefined),
    parent: page.body as unknown as HTMLElement,
  })
  await handle.ready
  /** The panels mounted on the page now. */
  const panels = () => findAll(page.body, (element) => element.className === 't3s').length
  /** The switch of the system row `label`. */
  const switchOf = (label: string) =>
    findAll(
      page.body,
      (element) =>
        element.className.split(' ').includes('t3s-field') &&
        element.children[0]?.textContent === label,
    )[0].children[1].children[0]
  return { modules, handle, panels, switchOf }
}

test("the panel's stop with a system held off: its word given back, no panel left, none mounted again", async (t) => {
  const { modules, handle, panels, switchOf } = await opened(t)
  assert.equal(panels(), 1, 'the page’s panel')
  switchOf('Shadows').dispatch('click')
  assert.equal(modules.page.word('shadows'), false, 'held off at the page')
  assert.equal(modules.runs('shadows'), false)
  handle.stop()
  await turns()
  assert.equal(panels(), 0, 'no panel mounted after the stop')
  assert.equal(modules.page.word('shadows'), undefined, "the page's word given back")
  assert.equal(
    modules.runs('shadows'),
    modules.page.state('shadows').enabled,
    'runs as its word says',
  )
  assert.equal(modules.runs('shadows'), true)
})

test('the stats switched off at the page with a system held off: no panel left, the modules as their words say', async (t) => {
  const { modules, panels, switchOf } = await opened(t)
  switchOf('Shadows').dispatch('click')
  modules.page.set('stats', false)
  await turns()
  assert.equal(panels(), 0)
  assert.equal(modules.runs('shadows'), modules.page.state('shadows').enabled)
})

test("the panel's stop gives back a page's off: the module stops, and no apply started over it runs it again", async (t) => {
  const { modules, handle, panels, switchOf } = await opened(t)
  modules.page.set('shadows', false)
  switchOf('Shadows').dispatch('click')
  assert.equal(modules.runs('shadows'), true, 'turned on over the page’s off')
  handle.stop()
  await turns()
  assert.equal(modules.page.word('shadows'), false, "the page's off given back")
  assert.equal(modules.page.state('shadows').enabled, false)
  assert.equal(modules.runs('shadows'), false, 'stopped, as its words say')
  assert.equal(panels(), 0)
})
