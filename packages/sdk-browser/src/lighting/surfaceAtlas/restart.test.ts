// The surface atlas begun again as a reference's hold starts (`restartSurfaceAtlas`, #1573): which image a page was captured at, and lit
// at, is forgotten, so two drawings light the same pages in the same order; what is compiled and allocated is kept.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { SURFACE_ATLAS_RULES } from '../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import { createSurfaceAtlas } from '../../../../sdk-core/src/lighting/surfaceAtlas/state.ts'
import { restartSurfaceAtlas, type SurfaceAtlasFrameState } from './frame.ts'
import { createSurfaceLighting } from './lighting/surfaceLighting.ts'

test('an atlas begun again holds no page and no light, its textures and its kernels kept', () => {
  const settings = resolveSettings(SURFACE_ATLAS_RULES, {}),
    cache = createSurfaceAtlas(settings),
    told: string[] = []
  const lighting = createSurfaceLighting(),
    fresh = { ...lighting }
  Object.assign(lighting, { begun: true, begunAt: 12, begunFeedback: 5, historyLost: false })
  Object.assign(lighting, { settle: 9, lightSettled: 3, epoch: 4, atlasContent: 7 })
  const atlases = { cleared: true },
    kernels = {}
  const state = {
    ...{ settings, cache, atlases, kernels, lighting, busy: true, imprintsOwedAt: 40 },
    source: { meshImprints: [] },
    tables: { dispose: () => told.push('tables') },
    feedback: { reset: () => told.push('feedback') },
    placements: { dispose: () => told.push('placements') },
  }
  cache.frame = 41
  restartSurfaceAtlas({ surfaceAtlas: state as unknown as SurfaceAtlasFrameState })
  assert.deepEqual(told.sort(), ['feedback', 'placements', 'tables'])
  assert.notEqual(state.cache, cache)
  assert.equal(state.cache.frame, createSurfaceAtlas(settings).frame, 'its clock at its start')
  assert.equal(atlases.cleared, false, 'its textures cleared by the next capture')
  assert.deepEqual([state.atlases, state.kernels], [atlases, kernels], 'neither made again')
  assert.deepEqual({ ...lighting }, { ...fresh, begunAt: undefined, begunFeedback: undefined })
})

test('a session with no atlas has none to begin again', () => {
  restartSurfaceAtlas({ surfaceAtlas: undefined })
})
