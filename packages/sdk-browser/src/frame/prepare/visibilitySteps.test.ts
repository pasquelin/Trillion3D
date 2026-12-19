// A session opens before its scene's cuts land (#1677): the transparent pass's programs — its blend
// programs, its front stage, its transmission — are built at prepare over its items and over the
// surfaces the scene declares that blend, as a session opened on their pages builds them, so the image
// a pane or a glass joins builds none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { blendItemsAtPrepare } from './visibilitySteps.ts'
import { createShadeCensus } from '../../visibility/passes/shadeCensus.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'

const geometry = { hasUv: true, hasNormal: true, hasTangent: false, hasColor: false }
const pane = { transmission: 0 } as PageSurface,
  glass = { transmission: 1 } as PageSurface

/** A runtime whose census counts the surfaces `declared`, beside the transparent `items`. */
function runtime(declared: { surface: PageSurface; blended: boolean }[], items: object[] = []) {
  const layers = { mapLayer: new Map(), dataLayer: new Map() }
  const surfaces = declared.map((one) => ({ ...one, geometry, deforms: false }))
  const shadeCensus = createShadeCensus([], new Map(), layers, undefined, {
    revision: 0,
    surfaces,
  })
  return { blendState: { blendGpu: items }, vis: { shadeCensus } } as unknown as Parameters<
    typeof blendItemsAtPrepare
  >[0]
}

test('prepare builds the transparent pass over its items and the blended surfaces the scene declares', () => {
  const item = { surface: pane, transmissive: false }
  const rt = runtime(
    [
      { surface: pane, blended: true },
      { surface: glass, blended: true },
    ],
    [item],
  )
  assert.deepEqual(blendItemsAtPrepare(rt), [
    item,
    { surface: pane, transmissive: false },
    { surface: glass, transmissive: true },
  ])
})

test('with none declared, prepare builds over its items alone, the same list', () => {
  const items = [{ surface: pane, transmissive: false }],
    rt = runtime([], items)
  assert.equal(blendItemsAtPrepare(rt), items)
})
