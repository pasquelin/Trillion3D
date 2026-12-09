import type { TestContext } from 'node:test'

/** `value` stands as the page's `document` for the test `t`, the one before given back after it. */
export function documentFor(t: Pick<TestContext, 'after'>, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', { configurable: true, value })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else Reflect.deleteProperty(globalThis, 'document')
  })
}
