// A classic frame draws its casters into the atlas only once every pipeline the atlas's passes bind is compiled
// (`atlasRaster.ts`, `beginAtlas`): the copies, the second sort and each tier the frame draws. Until then the
// pool raster draws every row, as while the copies compile. Before, the atlas drew without a tier still compiling
// (that tier's rows drawn by neither: a surface turned two-sided cast no shadow for the frames its atlas tier
// compiled, and a still one that frame missed was cached without it) and without its sort (the draws reading the
// last frame's arguments).
import test from 'node:test'
import assert from 'node:assert/strict'
import { sunSet } from '../../vsm/traversal/traversal.fixture.ts'
import { encodeVsmRender } from '../../vsm/render/renderPass.ts'
import { vsmRenderTiersDrawn } from '../../vsm/render/renderParamsWgsl.ts'
import { pipelinesSettled } from '../../../deferred/compileLedger.ts'
import { planAtlas } from './atlasPlan.ts'
import {
  ATLAS_BIN_COUNT_ENTRY,
  ATLAS_BIN_OFFSETS_ENTRY,
  ATLAS_BIN_SCATTER_ENTRY,
} from './atlasBinWgsl.ts'
import type { AtlasFrame } from './atlasRaster.ts'

/** The casters' pipelines of the pool raster (`vsm.render.raster<t>`) and of the atlas (`vsm.render.atlas.raster.<t>`). */
const TIER_LABEL = /^vsm\.render\.(raster|atlas\.raster\.)\d+$/
const ATLAS = 'vsm.render.atlas.'
/** The second sort's kernels, which every frame drawing into the atlas runs before its draws. */
const SORT = [ATLAS_BIN_COUNT_ENTRY, ATLAS_BIN_OFFSETS_ENTRY, ATLAS_BIN_SCATTER_ENTRY]

test('a classic frame whose atlas compiles draws every row by the pool raster', async () => {
  const { fake, res, raster, lights } = sunSet()
  const plan = planAtlas([{ mapId: 0, mip: 0, side: 128 }], 17, 1024)
  const buffer = fake.device.createBuffer({
    size: plan.words.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const atlas: AtlasFrame = { plan, buffer, mapCount: 17, cached: false }
  /** One frame of a table holding a two-sided row or not: the casters' pipelines it drew with, and whether it sorted. */
  const frame = (twoSided: boolean) => {
    fake.draws.splice(0)
    fake.dispatches.splice(0)
    const scene = { ...raster.scene, tiers: { twoSided, voxels: false } }
    encodeVsmRender(raster.encoder, res, { device: fake.device, lights, atlas }, scene)
    const labels = fake.draws.map(({ pipeline }) => pipeline.label ?? '')
    const entries = new Set(fake.dispatches.map(({ entryPoint }) => entryPoint))
    return {
      tiers: [...new Set(labels.filter((label) => TIER_LABEL.test(label)))].sort(),
      sorted: SORT.every((entry) => entries.has(entry)),
    }
  }
  /** Frames until every pipeline they ask is compiled, each that drew into the atlas sorted first. */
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
  const pool = (tiers: readonly number[]) => tiers.map((t) => `vsm.render.raster${t}`)
  const inAtlas = (tiers: readonly number[]) => tiers.map((t) => `${ATLAS}raster.${t}`)
  const oneSided = vsmRenderTiersDrawn({ twoSided: false, voxels: false })
  const both = vsmRenderTiersDrawn({ twoSided: true, voxels: false })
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
