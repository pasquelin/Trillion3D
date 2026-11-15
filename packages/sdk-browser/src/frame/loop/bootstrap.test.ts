// The opening's cover (`createWebgpuBootstrap`): a page whose load fails for good is left out and
// said; one the pool found no place for is no failure (`forWantOfPlace`) — it stays in the cover,
// missing, loaded as room comes (`lack`), never given up for good.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from '../../geometry/selection/types.ts'
import type { GpuPageCache } from '../../geometry/pages/pool/pages.ts'
import { createWebgpuBootstrap } from './bootstrap.ts'

test('a cover page the pool found no place for at open stays in the cover; one whose load fails for good is left out', async () => {
  const pages = ['a', 'b', 'c'].map((url) => ({ url }) as unknown as PageRec)
  const cache = {
    load: async (address: string) => {
      if (address === 'b') throw new Error('POOL_FULL')
      if (address === 'c') throw new Error('PAGE_STREAM_FAILED: c')
    },
  } as unknown as GpuPageCache
  const left: string[][] = [],
    lacking: string[][] = [],
    said: string[] = []
  const urls = (list: readonly PageRec[]) => list.map((page) => page.url)
  const bootstrap = createWebgpuBootstrap({
    ...{ pages, getSlots: () => 3, tracking: {} as never, acceptPage() {} },
    ...{ getCache: () => cache, getFrame: () => 0, isLost: () => false, hasBytes: () => true },
    leaveOut: (gone) => void left.push(urls(gone)),
    lack: (placeless) => void lacking.push(urls(placeless)),
    ...{ engineDiagnostic() {}, traceDiagnostic() {} },
    diagnosticFailure: (phase: string) => void said.push(phase),
  })
  await bootstrap.ensure()
  assert.equal(bootstrap.ready, true, 'the opening goes on')
  assert.deepEqual(left, [['c']], 'the page whose load failed for good, left out')
  assert.deepEqual(lacking, [['b']], 'the page with no place: kept in the cover, missing')
  assert.deepEqual(said, ['coverage-bootstrap-failed'], 'said once, for the failure alone')
})
