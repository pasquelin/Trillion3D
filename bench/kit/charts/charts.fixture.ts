// What the charts' tests share (`charts.test.ts`, `isolation.test.ts`): a headless world, its ticks
// standing for its frames, bare or dressed by a chart with the families a page imports.
import type { TestContext } from 'node:test'
import { headless } from '../../../packages/sdk-browser/src/api/headlessFamily.ts'
import { object } from '../../../packages/sdk-browser/src/api/objectFamily.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import type { Chart, ChartEngine } from './chart.ts'

const ENGINE: ChartEngine = { geometry, light, material, math, object }
/** The step a headless world ticks by, ms: 12 images a second. */
export const STEP_MS = 1000 / 12

/** The page's panels (`benchControls`, `../controls.ts`) emptied for the test, given back after it. */
export function freshPanels(t: TestContext) {
  const page = globalThis as { benchControls?: unknown }
  const kept = page.benchControls
  delete page.benchControls
  t.after(() => (page.benchControls = kept))
}

/** A headless world at its quality preset, nothing in it, let go after the test. */
export async function headlessWorld(t: TestContext) {
  const world = (await headless()).createWorld(null, {
    fixedTimeStep: STEP_MS,
    interactive: false,
  })
  t.after(() => world.dispose())
  return world
}

/** A headless world dressed by `chart` (`Dressed`), let go after the test. */
export async function dressed(t: TestContext, chart: Chart) {
  const world = await headlessWorld(t)
  return { world, dressed: chart.dress(world, ENGINE) }
}
