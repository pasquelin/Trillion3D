import test from 'node:test'
import assert from 'node:assert/strict'
import { pagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { pagedShadowAtlasCopyInWgsl, pagedShadowAtlasCopyOutWgsl } from './atlasCopyWgsl.ts'
import {
  ATLAS_BIN_TIERS,
  atlasBinCountWords,
  atlasBinDrawOffset,
  pagedShadowAtlasBinWgsl,
} from './atlasBinWgsl.ts'
import { pagedShadowAtlasRasterWgsl } from './atlasRasterWgsl.ts'
import { pagedShadowRenderRasterWgsl } from '../../pagedShadow/render/renderRasterWgsl.ts'
import { pagedShadowRenderVoxelWgsl } from '../../pagedShadow/render/renderVoxelWgsl.ts'

const layout = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 63, poolPages: 256 })

// The programs are assembled from blocks: a missing block, or one declared twice, throws here.
test("the atlas raster has the pool raster's entries, placed on the tile", () => {
  const code = pagedShadowAtlasRasterWgsl(layout)
  for (const text of [
    'fn pagedShadowRenderVs',
    'fn pagedShadowRenderFs',
    'fn pagedShadowAtlasPosition',
    '@builtin(frag_depth)',
  ])
    assert.ok(code.includes(text), text)
  assert.ok(
    !code.includes('pagedShadowPoolAtomicMax'),
    'the atlas raster joins nothing to the pool',
  )
  assert.ok(!code.includes('pagedShadowRenderPageOrigin(first'), 'and reads no page table')
  assert.equal(code.split('fn pagedShadowAtlasTileOf').length, 2)
  assert.ok(
    !code.includes('pagedShadowAtlasSkip') && !code.includes('ATLAS_PAGE'),
    'a pass is given its own records',
  )
})

test('the copies read and join the pool through the page table', () => {
  const into = pagedShadowAtlasCopyInWgsl(layout)
  assert.ok(into.includes('fn pagedShadowAtlasCopyFs') && into.includes('pagedShadowPoolLoad('))
  const out = pagedShadowAtlasCopyOutWgsl(layout)
  assert.ok(out.includes('fn pagedShadowAtlasCopyOut') && out.includes('pagedShadowPoolAtomicMax('))
})

test('the pool raster and its voxel rows lower the depth by the map’s draw bias, from the same words and formula as the atlas raster', () => {
  const functionsOnce = (code: string, name: string) => code.split(`fn ${name}`).length - 1
  const raster = pagedShadowRenderRasterWgsl(layout)
  assert.ok(raster.includes('pagedShadowAtlasBiasedClip(rawClip,record,raw,page,h,id)'))
  assert.equal(functionsOnce(raster, 'pagedShadowAtlasBiasedClip'), 1)
  const voxel = pagedShadowRenderVoxelWgsl(layout)
  for (const text of [
    'pagedShadowDrawBiasOf(pagedShadowRecordMap(record))',
    'pagedShadowDrawNormal(cells[0].xyz,cells[1].xyz,cells[2].xyz,face)',
    'voxelDepth(in.depth,hit.t)-in.bias/(w*w)',
  ])
    assert.ok(voxel.includes(text), text)
  for (const code of [raster, voxel, pagedShadowAtlasRasterWgsl(layout)]) {
    assert.equal(functionsOnce(code, 'pagedShadowDrawLift'), 1)
    assert.ok(code.includes('@group(1) @binding(6) var<storage,read> pagedShadowAtlas'))
  }
})

test('the second sort counts, lays out and scatters the records by tier and texture layer, and drops those no pass draws', () => {
  const code = pagedShadowAtlasBinWgsl()
  for (const entry of [
    'pagedShadowAtlasBinCount',
    'pagedShadowAtlasBinOffsets',
    'pagedShadowAtlasBinScatter',
  ])
    assert.ok(code.includes(`fn ${entry}`), entry)
  assert.ok(code.includes('tile.page*ATLAS_LAYERS+layer'))
  assert.ok(code.includes('!tile.valid||pagedShadowRecordMip(r)!=tile.mip'))
  assert.equal(atlasBinCountWords(3), 2 * ATLAS_BIN_TIERS.length * 3, 'counts then cursors')
  assert.equal(atlasBinDrawOffset(2, 1, 3), (2 * 3 + 1) * 16, 'four words a slot')
  // The voxel tiers are the pool raster's: the atlas tiers are the first of the list, so a tier's number is its place.
  assert.deepEqual(
    ATLAS_BIN_TIERS,
    ATLAS_BIN_TIERS.map((_, i) => i),
  )
})
