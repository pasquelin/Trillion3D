// A classic frame draws its casters into the atlas only once every pipeline the atlas's passes bind is compiled
// (`atlasRaster.ts`, `beginAtlas`): the copies, the second sort and each tier the frame draws. Until then the
// pool raster draws every row, as while the copies compile. Before, the atlas drew without a tier still compiling
// (that tier's rows drawn by neither: a surface turned two-sided cast no shadow for the frames its atlas tier
// compiled, and a still one that frame missed was cached without it) and without its sort (the draws reading the
// last frame's arguments). And a classic frame makes nothing: the atlas's passes are one object written again, its
// groups and the pool raster's held until what they bind moves, its passes' descriptors made once a layer.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sunSet } from '../../pagedShadow/traversal/traversal.fixture.ts'
import { encodePagedShadowRender } from '../../pagedShadow/render/renderPass.ts'
import { pagedShadowRenderTiersDrawn } from '../../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'
import { pipelinesSettled } from '../../../../lighting/deferred/compileLedger.ts'
import { planAtlas } from '../../../../lighting/shadows/classic/atlas/atlasPlan.fixture.ts'
import {
  ATLAS_BIN_COUNT_ENTRY,
  ATLAS_BIN_OFFSETS_ENTRY,
  ATLAS_BIN_SCATTER_ENTRY,
} from './atlasBinWgsl.ts'
import { atlasStages, atlasTiers, createAtlasRaster, type AtlasFrame } from './atlasRaster.ts'
import { pagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { shadowPageLayout } from '../../../../lighting/shadows/casters/pageGroup.ts'
import { NO_RASTERS } from '../../../../materials/graph/graphRasters.ts'

/** The casters' pipelines of the pool raster (`pagedShadow.render.raster<t>`) and of the atlas (`pagedShadow.render.atlas.raster.<t>`). */
const TIER_LABEL = /^pagedShadow\.render\.(raster|atlas\.raster\.)\d+$/
const ATLAS = 'pagedShadow.render.atlas.'
/** The second sort's kernels, which every frame drawing into the atlas runs before its draws. */
const SORT = [ATLAS_BIN_COUNT_ENTRY, ATLAS_BIN_OFFSETS_ENTRY, ATLAS_BIN_SCATTER_ENTRY]

/** A sun's set on the fake device whose frames are classic ones of one tile, 128 texels a side (`grown`: 256, the same
 *  buffer). `frame` draws one — its table holding a two-sided row or not — and answers the casters' pipelines it drew
 *  with and whether it sorted; `settle` draws until every pipeline they ask is compiled, each frame that drew into the
 *  atlas sorted first. */
function classicSet() {
  const { fake, res, raster, lights } = sunSet()
  const planOf = (side: number) => planAtlas([{ mapId: 0, mip: 0, side }], 17, 1024)
  const plan = planOf(128)
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
  const buffer = fake.device.createBuffer({ size: plan.words.byteLength, usage })
  const small: AtlasFrame = { plan, buffer, mapCount: 17, cached: false }
  const grown: AtlasFrame = { ...small, plan: planOf(256) }
  const frame = (twoSided: boolean, atlas = small) => {
    fake.draws.splice(0)
    fake.dispatches.splice(0)
    const scene = { ...raster.scene, tiers: { twoSided, voxels: false } }
    encodePagedShadowRender(
      raster.encoder,
      res,
      { device: fake.device, lights, lightCount: lights.length, atlas },
      scene,
    )
    const labels = fake.draws.map(({ pipeline }) => pipeline.label ?? '')
    const entries = new Set(fake.dispatches.map(({ entryPoint }) => entryPoint))
    return {
      tiers: [...new Set(labels.filter((label) => TIER_LABEL.test(label)))].sort(),
      sorted: SORT.every((entry) => entries.has(entry)),
    }
  }
  const settle = async (twoSided: boolean) => {
    for (;;) {
      const { tiers, sorted } = frame(twoSided)
      if (tiers.some((label) => label.startsWith(ATLAS)))
        assert.ok(sorted, 'a frame drew into the atlas before its sort was compiled')
      const pending = pipelinesSettled(fake.device)
      if (!pending) return
      await pending
    }
  }
  return { fake, res, frame, settle, small, grown }
}

test('a classic frame whose atlas compiles draws every row by the pool raster', async () => {
  const { fake, res, frame, settle } = classicSet()
  const pool = (tiers: readonly number[]) => tiers.map((t) => `pagedShadow.render.raster${t}`)
  const inAtlas = (tiers: readonly number[]) => tiers.map((t) => `${ATLAS}raster.${t}`)
  const oneSided = pagedShadowRenderTiersDrawn({ twoSided: false, voxels: false })
  const both = pagedShadowRenderTiersDrawn({ twoSided: true, voxels: false })
  await settle(false)
  assert.deepEqual(frame(false).tiers, inAtlas(oneSided), 'all compiled: the atlas draws')
  // The pool raster's two-sided tiers are compiled ahead, as the frame compiles them (`framePipelinesCompiled`).
  for (const t of both) res.render!.raster.tiers[t]!.get()
  await pipelinesSettled(fake.device)
  // A table that now holds a two-sided row: the atlas's two-sided tiers are asked this frame.
  assert.deepEqual(
    frame(true).tiers,
    pool(both),
    'the rows the atlas cannot draw yet, drawn by the pool raster',
  )
  assert.equal(res.render!.work!.atlasPasses, undefined)
  await settle(true)
  assert.deepEqual(frame(true).tiers, inAtlas(both), 'once compiled, the atlas draws both families')
})

test('a classic frame planned while its dense marking compiles asks the atlas’s pipelines: the first marked frame draws into the atlas', async () => {
  const { fake, frame, small } = classicSet()
  const oneSided = pagedShadowRenderTiersDrawn({ twoSided: false, voxels: false })
  const unmarked = { ...small, buffer: undefined }
  // Its frames drawn till what they ask has landed, as the dense marking's compile lands meanwhile.
  for (;;) {
    const { tiers } = frame(false, unmarked)
    assert.ok(!tiers.some((label) => label.startsWith(ATLAS)), 'no buffer: no tile drawn')
    const pending = pipelinesSettled(fake.device)
    if (!pending) break
    await pending
  }
  assert.deepEqual(
    frame(false).tiers,
    oneSided.map((t) => `${ATLAS}raster.${t}`),
    'one step, where the marked frame asked them a compile later',
  )
})

test('a classic frame makes no group, no pass descriptor and no passes’ object', async () => {
  const { fake, res, frame, settle, grown } = classicSet()
  await settle(false)
  const ctx = res.render!,
    atlas = ctx.atlas!,
    passes = atlas.passes!
  const { groups } = passes
  const poolBias = ctx.work!.poolBias
  const descriptors = [...atlas.descriptors.clear, ...atlas.descriptors.first]
  let made = 0
  const make = fake.device.createBindGroup.bind(fake.device)
  fake.device.createBindGroup = (descriptor) => {
    if (descriptor.layout === ctx.raster.layout1 || descriptor.label?.startsWith(ATLAS)) made++
    return make(descriptor)
  }
  frame(false)
  frame(false)
  assert.equal(made, 0, 'a group of the atlas or of the pool raster made at a frame')
  assert.deepEqual([atlas.passes, ctx.work!.atlasPasses], [passes, passes], 'the atlas’s passes')
  assert.equal(passes.groups, groups, 'its groups')
  assert.equal(ctx.work!.poolBias, poolBias, 'the pool raster’s group over the atlas buffer')
  const now = [...atlas.descriptors.clear, ...atlas.descriptors.first]
  assert.ok(now.length > 0 && now.every((held, at) => held === descriptors[at]), 'its passes')
  // A frame whose atlas grows: its texture made again, the groups over it too.
  frame(false, grown)
  assert.ok(made > 0, 'the groups over the grown texture')
  assert.notEqual(passes.groups, groups)
  assert.equal(atlas.passes, passes)
})

// A set made again for a written setting — the classic maps turned on, the pages kept or not — has its plan swap in every
// pipeline its first frame binds, the atlas's among them, at once (`atlasStages`, `framePipelinesCompiled`): the rest grid's row
// `shadows.shadowVirtualEnable = false` (`restGridSettings4.test.ts`), whose views drawn after the main one were held a frame
// on each pipeline its frames asked, one group an image (`pagedShadow.render.atlas.raster.3` the last), the main one's 9 images past 7.
// That holds only where the atlas the frame makes binds the pipelines the plan asked: the device's, never an atlas's own.
test('every atlas of a layout binds the pipelines its plan swaps in ahead of its first frame', () => {
  const { fake } = sunSet()
  const layout = pagedShadowLayout({
    ...{ coverMode: 'suns' as const, fullMapCapacity: 63, poolPages: 256 },
    ...{ classic: true, cacheEnabled: true },
  })
  const pageLayout = shadowPageLayout(fake.device)
  const tiers = atlasTiers(pagedShadowRenderTiersDrawn({ twoSided: true, voxels: false }))
  const asked = { layers: 2, buckets: 2, tiers }
  const stages = atlasStages(fake.device, layout, pageLayout, NO_RASTERS, asked)
  const [first, again] = [0, 1].map(() => createAtlasRaster(fake.device, layout, pageLayout))
  assert.equal(again.tiers, first.tiers, 'the tiers of a set made again: the device’s')
  assert.equal(again.copyIn, first.copyIn, 'its copies in')
  const drawn = [...first.copyIn, ...tiers.map((t) => first.tiers[t]!)]
  assert.ok(
    drawn.every((pipeline) => stages.includes(pipeline)),
    'every copy in and tier the frame binds, asked ahead',
  )
})
