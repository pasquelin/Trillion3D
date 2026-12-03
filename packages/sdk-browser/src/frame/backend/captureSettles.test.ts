// A capture's shadow settle leaves with its view (`releaseWebgpuView` → `PagedShadowViewSettles.drop`),
// whether a plan of the maps ran since or not: its images read the settle (the hold, wherever the
// scene has lights), which makes it, and with no light shadowed and the set kept no frame end runs.
// Red where the settle left only at a frame end that held a plan: one settle kept for each capture,
// every one walked at every frame (`idle`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnQuad } from './drawnQuad.fixture.ts'
import { captureAside } from '../io/captureAside.ts'
import { PagedShadowCacheManager } from '../../modules/shadows/kit.fixture.ts'
import {
  createPagedShadowViewSettles,
  settleKeyOf,
  type PagedShadowSettle,
} from './state/pagedShadowSettle.ts'

test('a hundred captures drawn aside with no plan of the maps leave no shadow settle behind', async () => {
  const { rt } = await drawnQuad()
  const settles = createPagedShadowViewSettles(() => settleKeyOf(rt.views.active))
  rt.lights.pagedShadow = { state: { cache: new PagedShadowCacheManager() }, settles } as never
  const main = settles.current
  // Each capture's image reads its own settle, as the hold does; no plan, no frame end.
  const read: PagedShadowSettle[] = []
  for (let k = 0; k < 100; k++)
    await captureAside(rt, { width: 16, height: 16 }, async () => void read.push(settles.current))
  assert.equal(new Set(read).size, 100, 'each capture read a settle of its own')
  // A count landing reaches every settle held: those of the captures left behind among them.
  settles.land({} as GPUBuffer, 1)
  const kept = read.filter((settle) => settle.renderedTotal > 0).length
  assert.deepEqual([kept, main.renderedTotal], [0, 1], 'the main view’s alone is held')
})
