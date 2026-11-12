// A classic frame draws its casters into the atlas only once every pipeline the atlas's passes bind is compiled
// (`atlasRaster.ts`, `beginAtlas`): the copies, the second sort and each tier the frame draws. Until then the
// pool raster draws every row, as while the copies compile — where the atlas once drew without the tier still
// compiling and that tier's rows were drawn by neither: a surface turned two-sided cast no shadow for the
// frames its atlas tier compiled, and a still one that frame missed was cached without it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sunSet } from '../../vsm/traversal/traversal.fixture.ts'
import { compiled } from '../../vsm/recordingRaster.fixture.ts'
import { encodeVsmRender } from '../../vsm/render/renderPass.ts'
import { vsmRenderTiersDrawn } from '../../vsm/render/renderParamsWgsl.ts'
import { pipelinesSettled } from '../../../deferred/compileLedger.ts'
import { planAtlas } from './atlasPlan.ts'
import type { AtlasFrame } from './atlasRaster.ts'

/** The casters' pipelines of the pool raster (`vsm.render.raster<t>`) and of the atlas (`vsm.render.atlas.raster.<t>`). */
const TIER_LABEL = /^vsm\.render\.(raster|atlas\.raster\.)\d+$/

test('a classic frame whose atlas tier still compiles draws every row by the pool raster', async () => {
  const { fake, res, raster, lights } = sunSet()
  const plan = planAtlas([{ mapId: 0, mip: 0, side: 128 }], 17, 1024)
  const buffer = fake.device.createBuffer({
    size: plan.words.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const atlas: AtlasFrame = { plan, buffer, mapCount: 17, cached: false }
  const encode = (twoSided: boolean) =>
    encodeVsmRender(
      raster.encoder,
      res,
      { device: fake.device, lights, atlas },
      { ...raster.scene, tiers: { twoSided, voxels: false } },
    )
  /** The casters' pipelines one frame of `twoSided` draws with. */
  const bound = (twoSided: boolean) => {
    fake.draws.splice(0)
    encode(twoSided)
    const labels = fake.draws.map(({ pipeline }) => pipeline.label ?? '')
    return [...new Set(labels.filter((label) => TIER_LABEL.test(label)))].sort()
  }
  const pool = (tiers: readonly number[]) => tiers.map((t) => `vsm.render.raster${t}`)
  const inAtlas = (tiers: readonly number[]) => tiers.map((t) => `vsm.render.atlas.raster.${t}`)
  const oneSided = vsmRenderTiersDrawn({ twoSided: false, voxels: false })
  const both = vsmRenderTiersDrawn({ twoSided: true, voxels: false })
  await compiled(fake, () => encode(false))
  assert.deepEqual(bound(false), inAtlas(oneSided), 'every pipeline compiled: the atlas draws')
  // The pool raster's two-sided tiers are compiled ahead, as the frame compiles them (`framePipelinesCompiled`).
  for (const t of both) res.render!.raster.tiers[t]!.get()
  await pipelinesSettled(fake.device)
  // A table that now holds a two-sided row: the atlas's two-sided tiers are asked this frame.
  assert.deepEqual(
    bound(true),
    pool(both),
    'the rows the atlas cannot draw yet, drawn by the pool raster',
  )
  assert.equal(res.render!.work!.atlasPasses, undefined)
  await compiled(fake, () => encode(true))
  assert.deepEqual(bound(true), inAtlas(both), 'once compiled, the atlas draws both families')
})
