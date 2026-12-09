import type { TestContext } from 'node:test'

/** `console.warn` silenced for the test `t`: what it is told from now on, in order, each read
 *  (`said()`) as text — those that hold `word` alone, where one is given. */
export function warningsAbout(t: TestContext, word = '') {
  const warned = t.mock.method(console, 'warn', () => {})
  return () =>
    warned.mock.calls
      .map(({ arguments: [text] }) => String(text))
      .filter((text) => text.includes(word))
}
