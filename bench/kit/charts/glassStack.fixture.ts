// What the glass chart's tests share (`glass-stack.test.ts`, `glass-stack-tour.test.ts`): its
// world dressed in a headless world, its panel told.
import type { TestContext } from 'node:test'
import { controls } from '../controls.ts'
import { dressed, freshPanels } from './charts.fixture.ts'
import { glassStack } from './glass-stack.ts'

/** The glass chart dressed in a headless world, its panel told, at the load a page opens at. */
export async function dressedGlass(t: TestContext) {
  freshPanels(t)
  const { world, dressed: chart } = await dressed(t, glassStack)
  controls(glassStack.controls!, chart.onChange)
  return world
}
