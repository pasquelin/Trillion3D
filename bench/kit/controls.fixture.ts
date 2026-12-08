// What the tests of the page's panel share (`controls.test.ts`, the charts' tests): the registry of
// panels emptied for a test.
import type { TestContext } from 'node:test'
import { restoredAfter } from './restored.fixture.ts'

/** The page's panels (`benchControls`, `controls.ts`) emptied for the test, given back after it as
 *  the test found them (`restoredAfter`), however often it empties them. */
export function freshPanels(t: TestContext) {
  const page = globalThis as unknown as Record<string, unknown>
  restoredAfter(t, page, 'benchControls')
  delete page.benchControls
}
