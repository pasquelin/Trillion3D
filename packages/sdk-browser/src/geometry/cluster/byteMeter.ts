import { clamp } from '../../../../math/src/scalar/reals.ts'

/** Counts the bytes a load reads, against the lengths its manifest declares. */
export interface ByteMeter {
  /** The files the load reads, address to declared length: their sum joins the total at once,
   *  but for a file already read, counted as it arrived. An empty plan is none: the load is then
   *  heard once, whole, when it settles. */
  plan(files: ReadonlyMap<string, number>): void
  /** Hands back `response` (read from `url`) with its body counted as it arrives. */
  read(response: Response, url: string): Response
  /** Counts `bytes` of `url` the load holds already, read with no request — a range of the
   *  engine's store (`rangeStore.ts`) —, as `read` counts a body that arrives whole at once. */
  held(url: string, bytes: number): void
  /** Drops the planned files never read, so the last event has `loaded === total`. */
  settle(): void
}

/** The meter of a read nobody watches: the response itself. */
export const unmetered: ByteMeter = {
  plan() {},
  read: (response) => response,
  held() {},
  settle() {},
}

/**
 * One count over every response a load reads, `report(loaded, total)` at each chunk once the plan
 * is known — never before, so the share never starts full. A planned file counts against the
 * length the manifest declares, whatever its `Content-Length` or `Content-Encoding` says: the
 * stream hands over decoded bytes, which is what the manifest measured. A byte outside the plan
 * (a file read before it, an image the manifest does not list, a planned file read twice or past
 * its length) joins `loaded` and `total` together, so the share `loaded / total` never goes down.
 * The body is streamed, never read twice: the caller reads the returned response as it read the
 * original.
 */
export function byteMeter(report: (loaded: number, total: number) => void): ByteMeter {
  const count: Count = { loaded: 0, total: 0 }
  let planned: Map<string, number> | null = null
  const read = new Set<string>()
  const tell = () => {
    if (planned) report(count.loaded, count.total)
  }
  /** `url` read from now on: the length the plan declared for it, its share of the plan. */
  const begin = (url: string) => {
    read.add(url)
    const expected = planned?.get(url) ?? 0
    planned?.delete(url)
    return expected
  }
  return {
    plan(files) {
      // Nothing declared (an older cache): no share to report until the load settles.
      if (!files.size) return
      planned = new Map([...files].filter(([url]) => !read.has(url)))
      for (const bytes of planned.values()) count.total += bytes
      tell()
    },
    read(response, url) {
      if (!response.body) return response
      const counted = countedBody(response.body, begin(url), count, tell)
      const { status, statusText, headers } = response
      return new Response(counted, { status, statusText, headers })
    },
    held(url, bytes) {
      // Whole at once: its declared length swapped for its own, a shortfall given back as a body's.
      count.loaded += bytes
      count.total += bytes - begin(url)
      tell()
    },
    settle() {
      for (const bytes of planned?.values() ?? []) count.total -= bytes
      planned = new Map()
      tell()
    },
  }
}

/** The bytes a meter read (`loaded`) and the ones it waits for (`total`). */
type Count = { loaded: number; total: number }

/** `body` counted into `count` as each chunk arrives, `tell` at each: the bytes past the `expected`
 *  length join `loaded` and `total` together. */
function countedBody(
  body: ReadableStream<Uint8Array>,
  expected: number,
  count: Count,
  tell: () => void,
) {
  let seen = 0
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        const within = clamp(expected - seen, 0, chunk.byteLength)
        seen += chunk.byteLength
        count.loaded += chunk.byteLength
        count.total += chunk.byteLength - within
        tell()
        controller.enqueue(chunk)
      },
      flush() {
        // A body shorter than declared gives its shortfall back: the share only rises.
        if (seen >= expected) return
        count.total -= expected - seen
        tell()
      },
    }),
  )
}
