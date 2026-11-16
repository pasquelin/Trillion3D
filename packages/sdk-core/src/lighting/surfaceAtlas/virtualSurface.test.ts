// The pages of the virtual surface (`virtualSurface.ts`): a capture confirmed after its page left.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SURFACE_ATLAS_RULES } from '../../contracts/surfaceAtlasOptions.ts'
import { resolveSettingsInto, type SettingValues } from '../../contracts/settingRules.ts'
import { createSurfaceAtlas, newPage } from './state.ts'
import { confirmPages } from './virtualSurface.ts'

const defaults = {} as SettingValues<typeof SURFACE_ATLAS_RULES>
resolveSettingsInto(SURFACE_ATLAS_RULES, {}, defaults)

test('a capture whose page left before it was confirmed confirms nothing: the image’s eviction can empty the mip it was planned in', () => {
  const cache = createSurfaceAtlas(defaults)
  const first = cache.pages.addSpan(2, () => ({ ...newPage(), pending: true }))
  cache.pages.removeSpan(first, 2)
  assert.doesNotThrow(() => confirmPages(cache, [first, first + 1]))
  assert.equal(cache.changes.pages.count, 0)
  assert.equal(cache.changes.imprints.count, 0)
})
