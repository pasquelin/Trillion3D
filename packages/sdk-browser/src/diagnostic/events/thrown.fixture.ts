// What the engine said on the console and reported as an uncaught error is (`thrown.ts`), in the
// test's hands: the global scope's watcher put back after the test.
import type { TestContext } from 'node:test'

export function reportsIn(t: TestContext) {
  const scope = globalThis as { reportError?: (error: unknown) => void }
  const saved = scope.reportError,
    reported: unknown[] = []
  scope.reportError = (error) => void reported.push(error)
  t.after(() => void (scope.reportError = saved))
  const said = t.mock.method(console, 'error', () => {})
  return {
    reported,
    said: () => said.mock.callCount(),
    lines: () => said.mock.calls.map((call) => String(call.arguments[0])),
  }
}
