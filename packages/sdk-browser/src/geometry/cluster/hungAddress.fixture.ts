import type { TestContext } from 'node:test'

/** A network on which `url` (and every address under it) hangs until its request is aborted,
 *  failing then as a lost fetch, while every other address answers at once: a dropped address
 *  under an origin that answers. */
export function hungAddress(t: TestContext, url: string) {
  t.mock.method(globalThis, 'fetch', (asked: string, init: RequestInit = {}) =>
    String(asked).startsWith(url)
      ? new Promise((_, reject) =>
          init.signal?.addEventListener('abort', () => reject(new TypeError('Failed to fetch'))),
        )
      : Promise.resolve(new Response(null)),
  )
}
