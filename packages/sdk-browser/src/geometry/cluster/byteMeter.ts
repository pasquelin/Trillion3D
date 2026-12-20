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
  let loaded = 0,
    total = 0,
    planned: Map<string, number> | null = null
  const read = new Set<string>()
  const tell = () => {
    if (planned) report(loaded, total)
  }
  /** `url` read from now on: the length the plan declared for it, its share of the plan. */
  const begin = (url: string) => {
    read.add(url)
    const expected = planned?.get(url) ?? 0
    planned?.delete(url)
    return expected
  }
  /** `bytes` of `url` counted, `seen` before them, against its `expected` length. */
  const count = (expected: number, seen: number, bytes: number) => {
    loaded += bytes
    total += bytes - clamp(expected - seen, 0, bytes)
  }
  return {
    plan(files) {
      // Nothing declared (an older cache): no share to report until the load settles.
      if (!files.size) return
      planned = new Map([...files].filter(([url]) => !read.has(url)))
      for (const bytes of planned.values()) total += bytes
      tell()
    },
    read(response, url) {
      if (!response.body) return response
      const expected = begin(url)
      let seen = 0
      const counted = response.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            count(expected, seen, chunk.byteLength)
            seen += chunk.byteLength
            tell()
            controller.enqueue(chunk)
          },
          flush() {
            // A body shorter than declared gives its shortfall back: the share only rises.
            if (seen >= expected) return
            total -= expected - seen
            tell()
          },
        }),
      )
      const { status, statusText, headers } = response
      return new Response(counted, { status, statusText, headers })
    },
    held(url, bytes) {
      const expected = begin(url)
      count(expected, 0, bytes)
      // Shorter than declared, its shortfall is given back, as a body's.
      if (bytes < expected) total -= expected - bytes
      tell()
    },
    settle() {
      for (const bytes of planned?.values() ?? []) total -= bytes
      planned = new Map()
      tell()
    },
  }
}
