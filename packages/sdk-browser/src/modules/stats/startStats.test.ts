// A stats module with a panel files its world's frames from its start; the report made of them is
// the panel family's code, which only a panel downloads (the CDN core holds none of it:
// `NOT_IN_CORE`). Without a panel nothing could read them, and nothing is filed.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { startStats } from './startStats.ts'
import { collectStats, type StatsSource } from './collect.ts'
import { families } from '../../session/host/families.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { registerWorld } from '../../session/world/session.ts'
import { statsParts } from '../../../../sdk-core/src/modules/stats/descriptor.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'

type PanelCode = Awaited<ReturnType<typeof families.statsPanel.load>>

/** A world whose frame hooks the test calls, with a frame time instrument that reads nothing. */
function hookedWorld() {
  const hooks: ((frame: { metrics: FrameMetrics }) => void)[] = []
  const world: StatsSource = {
    onFrame(hook) {
      hooks.push(hook)
      return () => void hooks.splice(hooks.indexOf(hook), 1)
    },
    diagnostic: {
      time: { open: async () => ({ read: () => null, flush: async () => {}, close() {} }) },
    },
  }
  const frame = () => {
    for (const hook of hooks) hook({ metrics: { cpuFrameMs: 2, frameHeld: false } as FrameMetrics })
  }
  return { world, hooks, frame }
}

test("a frame drawn before the panel's code arrives is its first report's", async (t) => {
  const reports: ((full?: boolean) => unknown)[] = []
  // The panel mounted over what the module filed, with the collector the real one builds.
  const mountStats: PanelCode['mountStats'] = (_parent, filed, parts, worlds) => {
    const collector = collectStats(filed, parts, worlds)
    reports.push(collector.report)
    return { stop: collector.stop }
  }
  const loads = t.mock.method(families.statsPanel, 'load', async () => ({ mountStats }))
  const { world, hooks, frame } = hookedWorld()
  const stats = startStats(world, { parts: statsParts(undefined), parent: {} as HTMLElement })
  // A still world draws this one frame, and holds its image after: no frame comes again.
  frame()
  await stats.ready
  assert.equal(loads.mock.callCount(), 1)
  assert.equal(reports.length, 1, 'the panel mounted, over the frames filed')
  assert.ok(reports[0](true), 'the report of the frame filed before its code')
  stats.stop()
  assert.equal(hooks.length, 0, 'the stop takes the frame hook off')
})

test('a stats module with no panel downloads no report and files nothing', (t) => {
  const loads = t.mock.method(families.statsPanel, 'load')
  const { world, hooks } = hookedWorld()
  const stats = startStats(world, { parts: statsParts(undefined) })
  assert.equal(hooks.length, 0, 'no frame hook: nothing could read what it filed')
  assert.equal(loads.mock.callCount(), 0, "the panel family's code is never asked")
  stats.stop()
})

// The panel family is the stats module's alone (`scripts/build/module-files.ts`): a world whose
// module is off — by default, by the page's word or under the editor's — never asks for it.
test("a world whose stats module is off never asks for the panel's code; switched on, it does", (t) => {
  const panel = async () => ({ mountStats: () => ({ stop() {} }) })
  const loads = t.mock.method(families.statsPanel, 'load', panel as never)
  // A canvas in a page element, where the panel stands.
  const modules = createWorldModules({ canvas: { parentElement: {} } as never, changed: () => {} })
  modules.bind(hookedWorld().world)
  modules.page.set('stats', false)
  modules.page.editor.set('stats', false)
  modules.page.set('stats', true)
  assert.equal(loads.mock.callCount(), 0, 'off: never asked')
  modules.page.editor.clear('stats')
  assert.equal(loads.mock.callCount(), 1, 'on: asked')
  modules.dispose()
})

/** A world made with its modules, as `createWorld` registers it, whose panel's code mounts a panel
 *  the test reads: where it stands, and whether it was taken off. */
function switchedWorld(t: TestContext) {
  const mounts: { parent: HTMLElement; stopped: boolean }[] = []
  const mountStats: PanelCode['mountStats'] = (parent) => {
    const mount = { parent, stopped: false }
    mounts.push(mount)
    return { stop: () => void (mount.stopped = true) }
  }
  t.mock.method(families.statsPanel, 'load', async () => ({ mountStats }))
  const canvasParent = {} as HTMLElement
  const modules = createWorldModules({
    canvas: { parentElement: canvasParent } as never,
    changed: () => {},
  })
  const { world } = hookedWorld()
  modules.bind(world)
  registerWorld(world, {
    session: () => null,
    last: () => null,
    awaitPages: async () => {},
    parts: { modules } as never,
  })
  const shown = () => mounts.filter((mount) => !mount.stopped)
  return { world, page: modules.page, shown, canvasParent }
}

/** The panel's code arrived, and what it mounts mounted. */
const arrived = () => new Promise((done) => setImmediate(done))

// The switch tells what shows (#1527): a panel a page opens with `startStats` (the site's kit, the
// editor's view) is the stats module running, by the page's word, and its close gives that word
// back.
test("a panel opened on a world turns its stats module on by the page's word; closed, the module is off again", async (t) => {
  const { world, page, shown } = switchedWorld(t)
  const parent = {} as HTMLElement
  const stats = startStats(world, { parts: statsParts(undefined), parent })
  assert.deepEqual(
    [page.state('stats').enabled, page.state('stats').by],
    [true, 'page'],
    'open: the module runs',
  )
  await stats.ready
  assert.deepEqual(
    shown().map((mount) => mount.parent),
    [parent],
    "one panel, in the page's parent",
  )
  stats.stop()
  assert.equal(page.state('stats').enabled, false, 'closed: off, as before')
  assert.equal(shown().length, 0, 'no panel')
})

test('a module the page switched on stays on once a panel opened over it closes, its own panel shown again', async (t) => {
  const { world, page, shown, canvasParent } = switchedWorld(t)
  page.set('stats', true)
  await arrived()
  const parent = {} as HTMLElement
  const stats = startStats(world, { parts: statsParts(undefined), parent })
  await stats.ready
  assert.deepEqual(
    shown().map((mount) => mount.parent),
    [parent],
    "the module's one panel, in the page's parent",
  )
  stats.stop()
  assert.deepEqual([page.state('stats').enabled, page.state('stats').by], [true, 'page'])
  await arrived()
  assert.deepEqual(
    shown().map((mount) => mount.parent),
    [canvasParent],
    "the module's own panel again",
  )
})

test('the module switched off while a panel shows closes it, for good', async (t) => {
  const { world, page, shown } = switchedWorld(t)
  const stats = startStats(world, { parts: statsParts(undefined), parent: {} as HTMLElement })
  await stats.ready
  page.editor.set('stats', false)
  assert.equal(shown().length, 0, 'switched off: the panel closed')
  assert.equal(stats.instruments, null)
  page.editor.clear('stats')
  await arrived()
  assert.equal(page.state('stats').enabled, false, "the page's word before the panel holds")
  assert.equal(shown().length, 0, 'nothing shown again')
  stats.stop()
  assert.equal(page.state('stats').enabled, false)
})

test("the page's own word written while a panel shows holds once it closes", async (t) => {
  const { world, page, shown, canvasParent } = switchedWorld(t)
  const stats = startStats(world, { parts: statsParts(undefined), parent: {} as HTMLElement })
  await stats.ready
  page.set('stats', { gpu: false })
  stats.stop()
  const { enabled, by, parts } = page.state('stats')
  assert.deepEqual([enabled, by, parts.gpu], [true, 'page', false], "the page's word, kept")
  await arrived()
  assert.deepEqual(
    shown().map((mount) => mount.parent),
    [canvasParent],
    "the module's own panel",
  )
})
