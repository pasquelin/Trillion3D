// What the tests of the page's panel share (`controls.test.ts`, the charts' tests): the registry of
// panels emptied for a test.
import type { TestContext } from 'node:test'

/** The page's panels (`benchControls`, `controls.ts`) emptied for the test, given back after it. */
export function freshPanels(t: TestContext) {
  const page = globalThis as { benchControls?: unknown }
  const kept = page.benchControls
  delete page.benchControls
  t.after(() => (page.benchControls = kept))
}
