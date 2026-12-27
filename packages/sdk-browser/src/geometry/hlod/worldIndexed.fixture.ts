// The stated world of version 41 (`worldRootsHead.fixture.ts`) served to a session, as the proofs of a
// world opened on its index and of the actors that come with its cells share it.
import type { TestContext } from 'node:test'
import { createHash } from 'node:crypto'
import { headWorld } from '../../../../sdk-core/src/manifest/worldRootsHead.fixture.ts'
import type { ClusterManifest } from '../../../../sdk-core/src/contracts/geometry.ts'
import type { WorldRootsRange } from '../../../../sdk-core/src/manifest/worldRootsIndex.ts'
import { createPageCache } from '../streaming/pageCache.ts'
import { createPageStreamer } from '../streaming/pageStreamer.ts'
import { openWorldRoots } from './worldRoots.ts'

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
export const rangeOf = ({ offset, bytes }: Pick<WorldRootsRange, 'offset' | 'bytes'>) =>
  `bytes=${offset}-${offset + bytes - 1}`

/** The stated world served, the ranges asked of its binary, which `hold` may delay. */
export async function servedWorld(t: TestContext) {
  const { table, bin, entries, slots, header } = headWorld(),
    ranges: string[] = [],
    serving = { bin: bin.slice(), hold: undefined as Promise<void> | undefined }
  t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (String(input).endsWith('.table')) return new Response(table.slice())
    const range = new Headers(init?.headers).get('Range')!
    ranges.push(range)
    await serving.hold
    const [from, to] = range.match(/\d+/g)!.map(Number)
    return new Response(serving.bin.slice(from, to + 1), { status: 206 })
  })
  const manifest = {
    files: { 'world-roots.table': { bytes: table.byteLength, sha256: sha(table) } },
  } as unknown as ClusterManifest
  const session = () => {
    const queue = createPageStreamer([], 'http://world/', {
      cache: createPageCache(),
      numRetries: () => 0,
    })
    t.after(() => queue.dispose())
    return queue
  }
  const queue = session(),
    roots = (await openWorldRoots(manifest, 'http://world/', queue))!
  const lower =
    entries.find(({ parent, rootBundles, rows }) => parent >= 0 && rootBundles > 0 && rows > 0) ??
    entries.find(({ parent, rootBundles }) => parent >= 0 && rootBundles > 0)!
  return { roots, queue, session, ranges, serving, entries, slots, header, lower }
}
