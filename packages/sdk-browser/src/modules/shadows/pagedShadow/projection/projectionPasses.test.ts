// The projection is two passes: the suns' (every sun a layer of the suns' mask, every lane tracing
// its own ray count) and the local lights' (each pixel walks its cell of the light grid, packs up
// to the configured number of lights in four bits each).
// The trace inside the passes is `projectionPassesTrace.test.ts`'s.
import test from 'node:test'
import assert from 'node:assert/strict'
import { functionsOf } from '../../../../materials/texture/shaderRule.fixture.ts'
import { wgslSource } from '../../../../../../math/src/wgsl/source.fixture.ts'
import { commandArgs } from '../../../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { pagedShadowPerLightProjectionWgsl } from './perLightProjectionWgsl.ts'
import {
  PAGED_SHADOW_PROJECTION_MAX_PASS_LIGHTS,
  PAGED_SHADOW_PROJECTION_VIEW_BYTES,
} from '../../../../lighting/shadows/pagedShadow/projection/projectionView.ts'
import {
  writePagedShadowProjectionFrame,
  type PagedShadowProjectionLight,
} from './projectionPass.ts'
import { camera, sun } from './projectionScene.fixture.ts'
import { pipelinesSettled } from '../../../../lighting/deferred/compileLedger.ts'
import {
  PAGED_SHADOW_PROJECTION_HEADER_WORDS,
  PAGED_SHADOW_PROJECTION_VIEW_WORD,
} from '../../../../lighting/shadows/pagedShadow/projection/projectionView.ts'
import { projectionKit } from './projectionKit.fixture.ts'
import { PAGED_SHADOW_PROJECTION_BINDING } from './projectionWgsl.ts'
import { sunTilesFor } from '../denoise/denoisePass.ts'
import { onePassMaskFormat } from '../../../../lighting/shadows/pagedShadow/projection/maskFormat.ts'
import { LAYOUT, LOCALS, SUNS } from './projectionPasses.fixture.ts'

test('the suns’ pass stores a layer a sun under the uniform sun count, and its occluder’s distance past them', () => {
  const entry = functionsOf(SUNS, ['pagedShadowProjectSuns'])
  // The share, and the occluder's distance in the layer the uniform's count of suns past it, where the mask holds one.
  assert.equal(entry.match(/textureStore\(/g)?.length, 2)
  assert.match(
    entry,
    /if\(pagedShadowView\.sunCount\+k<textureNumLayers\(pagedShadowSunMask\)\)\{\n {3}textureStore\(pagedShadowSunMask,pixel\.pos,pagedShadowView\.sunCount\+k,vec4f\(select\(-1\.0,r\.occluderDistance,r\.rayCount>0u&&r\.shadowFactor<1\.0\)\)\);/,
  )
  assert.match(entry, /for\(var k=0u;k<pagedShadowView\.sunCount;k\+\+\)\{/)
  // A lane out of the rect stores nothing (every store is under `pixel.inRect`); a pixel in the rect that no sun shades still stores its 1.
  assert.match(entry, /let pixel=[^\n]*;\n if\(pixel\.inRect\)\{/)
  assert.match(entry, /let held=select\(1\.0,r\.shadowFactor,r\.rayCount>0u\);/)
  assert.match(entry, /textureStore\(pagedShadowSunMask,pixel\.pos,k,vec4f\(held\)\);/)
  // The share and the occluder the mask took are noted for the tile; its words are written once every lane is done, out of the
  // rect's too, by one barrier past the lights, where the frame draws a penumbra (`tiled`): no lane waits for another between two of them.
  assert.match(
    entry,
    /if\(r\.rayCount>0u&&r\.shadowFactor<1\.0\)\{reach=pagedShadowPenumbraReach\(k,r\.occluderDistance,pixel\.shifted,pixel\.info\.worldNormal\);\}\n {3}pagedShadowTileNote\(k,held,reach\);\n {2}\}\n \}\n \}\n/,
  )
  assert.match(entry, /\}\n if\(tiled\)\{pagedShadowTileStore\(groupId\.xy,groupIndex\);\}\n\}$/)
  assert.doesNotMatch(entry, /return;/, 'every lane reaches the barrier')
  assert.equal(SUNS.match(/workgroupBarrier/g)?.length, 1)
  assert.match(SUNS, /texture_storage_2d_array<r32float,write>/)
  assert.match(SUNS, /lights:array<PagedShadowProjectionLight,1024>/)
  assert.equal(PAGED_SHADOW_PROJECTION_MAX_PASS_LIGHTS, 1024)
  // The classic shadows' block (twenty vec4s) and the toon profiles' extinctions (a float a profile row, 256 of them) close the view, after the lights; the header and the records lie where they did.
  assert.equal(PAGED_SHADOW_PROJECTION_VIEW_BYTES, 416 + 1024 * 48 + 320 + 1024)
})

test('the local lights’ pass walks its pixel’s shadowed lights and packs four bits a light', () => {
  const entry = functionsOf(LOCALS, ['pagedShadowProjectLocals', 'pagedShadowMaskPack'])
  // The mask is stored once on each path out: a group with no light to walk leaves at once, else after the walk.
  assert.equal(entry.match(/textureStore\(/g)?.length, 2)
  assert.equal(entry.match(/textureStore\(pagedShadowLocalMask,pixel\.pos,mask\);/g)?.length, 2)
  assert.match(entry, /list=pagedMapShadowedList\(pixelCell\(/)
  assert.match(
    entry,
    /if\(list\.y>pagedShadow\.onePassMaxLights\)\{pagedShadowStatsOr\(PAGED_SHADOW_OVERFLOW_FLAGS,/,
  )
  assert.match(entry, /let own=min\(list\.y,pagedShadow\.onePassMaxLights\);/)
  assert.doesNotMatch(LOCALS, /fn pagedShadowPruneLightGrid\(/, 'the marking prunes the grid')
  assert.match(entry, /\(\*mask\)\[lane\/ONE_PASS_MASK_LANES\]\|=/)
  assert.match(LOCALS, /const ONE_PASS_MASK_BITS:u32=4u;/)
  assert.match(LOCALS, /texture_storage_2d<rg32uint,write>/)
  // The mask holds as many words as the number of lights asks.
  assert.deepEqual([1, 8, 9, 16, 17, 32].map(onePassMaskFormat), [
    'r32uint',
    'r32uint',
    'rg32uint',
    'rg32uint',
    'rgba32uint',
    'rgba32uint',
  ])
})

test('the local lights’ pass walks its own list, no vote and no barrier tying its lanes', () => {
  const entry = functionsOf(LOCALS, ['pagedShadowProjectLocals'])
  // A lane with no light stores its zero mask and leaves alone; the light loop runs to its own count.
  assert.equal(entry.match(/return;/g)?.length, 1)
  assert.match(
    entry,
    /if\(own==0u\)\{\n\s*if\(pixel\.inRect\)\{textureStore\(pagedShadowLocalMask,pixel\.pos,mask\);\}\n\s*return;/,
  )
  assert.match(entry, /for\(var lane=0u;lane<own;lane\+\+\)\{/)
  // A pixel past its list traces as a no-op.
  assert.match(
    entry,
    /let inLight=listed&&pagedShadowLightParticipates\(k,pixel\.info,pixel\.shifted\);/,
  )
  assert.match(
    entry,
    /pagedShadowTraceLight\(pagedShadowView\.lights\[k\],pixel,receiver,inLight\)/,
  )
  for (const module of [SUNS, LOCALS, pagedShadowPerLightProjectionWgsl(LAYOUT)])
    assert.doesNotMatch(
      wgslSource(module),
      /pagedShadowVote|Voted|pagedShadowLane|workgroupUniformLoad|subgroup|halfStops|pagedShadowListMost/,
    )
  // The suns' one barrier lies past their lights, where the tile's words are written (the test above).
  for (const module of [LOCALS, pagedShadowPerLightProjectionWgsl(LAYOUT)])
    assert.doesNotMatch(wgslSource(module), /workgroupBarrier/)
})

test('nine lights: one pagedShadow.projection pass, each light at its offset of the view', async () => {
  const { project, res, computePasses, upload: uploaded, device } = projectionKit()
  const lights: PagedShadowProjectionLight[] = Array.from({ length: 9 }, (_, k) => ({
    type: 'point',
    mapId: 8192 + 6 * k,
    direction: [0, -1, 0],
    position: [k, 2, 3],
    radius: 10,
  }))
  // The first frame asks the pipelines; the pass is counted once they are compiled.
  project(lights)
  await pipelinesSettled(device)
  project(lights)
  assert.deepEqual(
    computePasses.map(({ label }) => label),
    ['pagedShadow.projection'],
  )
  // The header and the nine records: the shader reads no record past the count.
  const upload = uploaded()
  assert.ok(upload)
  assert.equal(upload.size, 416 + 9 * 48, 'the view uniform, up to its last light')
  const u = new Uint32Array(upload.data.buffer, upload.data.byteOffset, upload.size! / 4)
  const f = new Float32Array(u.buffer, u.byteOffset, u.length)
  assert.equal(u[75], 9, 'the count')
  for (let k = 0; k < 9; k++) {
    const o = PAGED_SHADOW_PROJECTION_HEADER_WORDS + 12 * k
    assert.equal(u[o + 9], 8192 + 6 * k, `light ${k}'s map`)
    assert.equal(f[o] + 0, k, `light ${k}'s position, the eye at the origin`)
  }
  assert.equal(u[PAGED_SHADOW_PROJECTION_VIEW_WORD.sunCount], 0, 'no sun among them')
  const tooMany = Array.from(
    { length: PAGED_SHADOW_PROJECTION_MAX_PASS_LIGHTS + 1 },
    () => lights[0],
  )
  assert.throws(() => writePagedShadowProjectionFrame(res, { lights: tooMany } as never))
})

test('a pass is encoded for the kind of light the frame holds: suns, local lights, or both', async () => {
  const { project, computePasses, device } = projectionKit()
  const point: PagedShadowProjectionLight = {
    type: 'point',
    mapId: 8192,
    direction: [0, -1, 0],
    position: [0, 2, 3],
    radius: 10,
  }
  const dispatches = () =>
    computePasses.reduce(
      (n, { commands }) => n + commandArgs(commands, 'dispatchWorkgroups').length,
      0,
    )
  // The first frames ask the pipelines of each kind; the passes are counted once they are compiled.
  for (const pass of [[sun], [point]])
    project(pass as PagedShadowProjectionLight[], { width: 8, height: 8, camera, frameIndex: 0 })
  await pipelinesSettled(device)
  for (const [at, [pass, expected]] of [
    // The local lights' pass over the grid the marking pruned.
    [[sun], 1],
    [[point], 1],
    [[sun, point], 2],
  ].entries()) {
    const before = dispatches()
    project(pass as PagedShadowProjectionLight[], {
      width: 8,
      height: 8,
      camera,
      frameIndex: 2 + at,
    })
    assert.equal(dispatches() - before, expected)
  }
})

test('the view’s sun count is the suns at the head of its records', () => {
  const { project, upload } = projectionKit()
  const point: PagedShadowProjectionLight = {
    type: 'point',
    mapId: 8192,
    direction: [0, -1, 0],
    position: [0, 2, 3],
    radius: 10,
  }
  project([sun, sun, point])
  const data = upload()!.data
  const u = new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4)
  assert.equal(u[PAGED_SHADOW_PROJECTION_VIEW_WORD.sunCount], 2)
})

test('the suns’ pass writes its tiles’ words where the penumbra lists them from, a stand-in of one tile where there is none', async () => {
  const { project, bindGroups, device } = projectionKit()
  project([sun])
  await pipelinesSettled(device)
  const bound = () =>
    [...bindGroups.at(-1)!.entries].find(
      ({ binding }) => binding === PAGED_SHADOW_PROJECTION_BINDING.sunTiles,
    )?.resource as { buffer: GPUBuffer }
  project([sun])
  assert.equal(bound().buffer.size, 8)
  const sunTiles = sunTilesFor(device, {}, 64, 32)
  assert.ok(sunTiles.size >= 8 * 4 * 8, 'two words a tile of 8 × 8 pixels')
  project([sun], {}, { sunTiles })
  assert.equal(bound().buffer, sunTiles)
})
