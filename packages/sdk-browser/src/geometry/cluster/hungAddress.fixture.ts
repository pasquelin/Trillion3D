import type { TestContext } from 'node:test'

/** A network on which `url` (and every address under it) hangs until its request is aborted,
 *  failing then as a lost fetch, while every other address answers at once: a dropped address
 *  under an origin that answers. Returns the abort signals of the requests it holds. */
export function hungAddress(t: TestContext, url: string) {
  const held: AbortSignal[] = []
  t.mock.method(globalThis, 'fetch', (asked: string, init: RequestInit = {}) => {
    if (!String(asked).startsWith(url)) return Promise.resolve(new Response(null))
    if (init.signal) held.push(init.signal)
    return new Promise((_, reject) =>
      init.signal?.addEventListener('abort', () => reject(new TypeError('Failed to fetch'))),
    )
  })
  return held
}
