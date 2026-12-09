import type { TestContext } from 'node:test'
import { sha256Hex } from './sha256Hex.ts'
import type { StreamPage } from './types.ts'

/** A catalogue of `urls`, each a verified 12-byte page, served by a `fetch` that records every
 *  url it is asked. */
export async function servedPages(urls: readonly string[]) {
  const bytes = new Uint8Array([1, 0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0])
  const sha = await sha256Hex(bytes.buffer)
  const fetched: string[] = []
  globalThis.fetch = async (url) => {
    fetched.push(String(url))
    return new Response(bytes, { status: 200 })
  }
  const pages: StreamPage[] = urls.map((url) => ({ url, bytes: bytes.byteLength, sha256: sha }))
  return { pages, fetched }
}

/** `file` served by HTTP Range through `t`'s `fetch`, each answer once `gate` settles where one is
 *  given: the ranges asked, in order. */
export function servedRanges(t: TestContext, file: Uint8Array<ArrayBuffer>, gate?: Promise<void>) {
  const asked: string[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init?: RequestInit) => {
    const range = (init?.headers as Record<string, string>).Range
    asked.push(range)
    if (gate) await gate
    return rangeAnswer(file, range)
  })
  return asked
}

/** What a server that honours Range answers for `range` of `file`: its bytes, or the whole file
 *  where none is asked. */
export function rangeAnswer(file: Uint8Array<ArrayBuffer>, range: string | null) {
  if (!range) return new Response(file)
  const [from, to] = range.slice('bytes='.length).split('-').map(Number)
  return new Response(file.slice(from, to + 1), { status: 206 })
}
