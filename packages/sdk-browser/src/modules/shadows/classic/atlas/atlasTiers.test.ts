// The tiers of a classic frame's raster calls (`atlasRaster.ts`): the atlas draws the one-sided and two-sided
// families, the pool raster the voxel rows', each list made once for a list of tiers drawn (`pagedShadowRenderTiersDrawn`,
// held), never at each call.
import test from 'node:test'
import assert from 'node:assert/strict'
import { atlasTiers, poolTiers } from './atlasRaster.ts'
import {
  PAGED_SHADOW_RENDER_FAMILY,
  pagedShadowRenderTierFamily,
  pagedShadowRenderTiersDrawn,
} from '../../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'

test('the atlas’s tiers and the pool raster’s are made once a list of tiers drawn, its tiers split by family', () => {
  const increasing = (tiers: readonly number[]) => [...tiers].sort((a, b) => a - b)
  for (const twoSided of [false, true])
    for (const voxels of [false, true]) {
      const drawn = pagedShadowRenderTiersDrawn({ twoSided, voxels })
      const [atlas, pool] = [atlasTiers(drawn), poolTiers(drawn)]
      assert.equal(atlasTiers(drawn), atlas, 'the same list at the next call')
      assert.equal(poolTiers(drawn), pool, 'the same list at the next call')
      assert.deepEqual(increasing([...atlas, ...pool]), increasing(drawn))
      const voxel = (t: number) =>
        pagedShadowRenderTierFamily(t) === PAGED_SHADOW_RENDER_FAMILY.voxel
      assert.ok(atlas.every((t) => !voxel(t)) && pool.every(voxel))
      assert.equal(pool.length > 0, voxels)
    }
})
