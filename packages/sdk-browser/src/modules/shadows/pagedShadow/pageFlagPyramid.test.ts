// The page flag pyramid (`pageManagementWgsl.ts`): a map of one page — a distant light's, its last
// mip alone — records its page in the allocated and uncached rects and builds no hierarchy: the
// cull reads that page at the table's own level (`pagedShadowRectMarks`, `pagedShadowTouchesMappedPixels`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { pagedShadowPageManagementKernels } from './pageManagementWgsl.ts'
import { pagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'

const CODE = pagedShadowPageManagementKernels(
  pagedShadowLayout({
    coverMode: 'suns',
    fullMapCapacity: 7,
  }),
).pageFlagPyramid.code

test('a one-page map returns after the rects, before the flag and receiver-cover levels', () => {
  const at = (text: string) => {
    const found = CODE.indexOf(text)
    assert.ok(found >= 0, text)
    return found
  }
  const single = at('if(projectionData.distant){return;}')
  // Its page stays in the rects of the cull and of the raster, both layers.
  assert.ok(at('atomicMax(&pagedShadowMappedRects[b+3u]') < single)
  assert.ok(at('atomicMax(&pagedShadowStaleRects[s+3u]') < single)
  // The hierarchical flag levels and the cover pyramid are past it.
  assert.ok(single < at('pmOrMarkAtLevel(flag,tableAt,level+1u)'))
  assert.ok(single < at('pagedShadowReceiverCoverOr(pagedShadowCoverIndex(coverCell,1u)'))
})
