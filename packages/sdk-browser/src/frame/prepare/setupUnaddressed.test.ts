// The open goes on past a source with a page no visibility identifier addresses: the source left
// out by name (`collectClusterPages`, `unaddressedPage`), its refusal reported on the diagnostic
// channel (`setupPages`), never thrown out of the setup — what cannot load is said and left out.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dagFixture } from '../../geometry/selection/dag.fixture.ts'
import { VIS_MAX_PAGE_TRIANGLES } from '../../visibility/visWords.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import type { WebgpuDiagnostics } from './setup.ts'
import { setupPages } from './setupCatalogue.ts'

test('the open goes on past a source with a page no visibility identifier addresses: left out, its refusal reported by name', () => {
  const fixture = dagFixture(),
    wide = 3 * (VIS_MAX_PAGE_TRIANGLES + 1)
  const root = fixture.metadata.primitives[0].pages.find((page) => page.url === 'root')!
  ;(root as { count: number }).count = wide
  fixture.indices.set('root', new Uint32Array(wide))
  const reported: string[][] = []
  const diag = {
    diagnosticFailure: (phase: string, error: Error) => void reported.push([phase, error.message]),
    traceDiagnostic() {},
  } as unknown as WebgpuDiagnostics
  const { allPages, roots } = setupPages({ ...fixture } as unknown as EngineContext, diag)
  assert.deepEqual(reported, [
    [
      'unaddressed-page-refused',
      `a page wider than a visibility identifier addresses (root: ${wide} corners, ${wide - 3} at most)`,
    ],
  ])
  assert.deepEqual(
    [allPages.length, roots.length],
    [0, 0],
    'its records and its placement left out',
  )
})
