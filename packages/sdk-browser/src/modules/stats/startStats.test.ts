// A stats module with a panel files its world's frames from its start; the report made of them is
// the panel family's code, which only a panel downloads (the CDN core holds none of it:
// `NOT_IN_CORE`). Without a panel nothing could read them, and nothing is filed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startStats } from './startStats.ts'
import { collectStats, type StatsSource } from './collect.ts'
import { families } from '../../session/host/families.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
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
