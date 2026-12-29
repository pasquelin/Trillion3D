// A set's raster makes nothing a frame (`renderPass.ts`, `renderEncode.ts`): what it said (`PagedShadowRenderStats`,
// kept by the set until its next frame) and what it works with (`PagedShadowRasterWork`) are one object each on its
// context, written again at each frame — the new values in place, read while that frame is encoded.
import test from 'node:test'
import assert from 'node:assert/strict'
import { encodePagedShadowRender, type PagedShadowRenderScene } from './renderPass.ts'
import { pagedShadowRenderTiersDrawn } from '../../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'
import { sunSet } from '../traversal/traversal.fixture.ts'
import type { PagedShadowBoundLight } from '../../../../lighting/shadows/pagedShadow/mapViews.ts'

test('a set’s raster writes its stats and its work again at each frame, the same objects', () => {
  const { fake, res, raster, lights } = sunSet()
  const encode = (
    scene: PagedShadowRenderScene,
    frameLights: readonly PagedShadowBoundLight[] = lights,
  ) =>
    encodePagedShadowRender(
      raster.encoder,
      res,
      { device: fake.device, lights: frameLights, lightCount: frameLights.length },
      scene,
    )!
  const first = encode(raster.scene)
  const ctx = res.render!
  const work = ctx.work!
  const { groups, descent } = work
  assert.equal(first, ctx.stats, 'the stats the set holds')
  assert.deepEqual(
    [first.passes, first.records, first.roomLimited, first.empty],
    [1, raster.scene.recordCapacity, false, false],
  )
  assert.deepEqual([work.lights, work.passes], [1, 1])
  assert.equal(work.res, res)
  assert.equal(work.scene, raster.scene)
  // A frame of other records, another scene object and a second light: the same objects, its values.
  const scene = { ...raster.scene, recordCapacity: 4096 }
  const both = [...lights, { kind: 'point' as const, firstId: 17, count: 6 }]
  const next = encode(scene, both)
  assert.equal(next, first, 'the stats written again')
  assert.deepEqual([next.passes, next.records, next.empty], [1, 4096, false])
  assert.equal(ctx.work, work, 'the work written again')
  assert.deepEqual([work.lights, work.empty], [2, false])
  assert.equal(work.scene, scene)
  assert.equal(work.groups, groups, 'its groups written again')
  assert.equal(work.groups.lists, ctx.groups)
  assert.equal(work.descent, descent, 'the set’s descent')
  assert.equal(work.args, ctx.buffers.args)
  assert.equal(work.info, scene.descent.info)
  // What a frame that draws derives: the culls with no throttle, the tiers its families draw, the pool
  // raster's group over the frame set's tables, no classic atlas, one cull a view pass.
  assert.equal(work.culls, ctx)
  assert.equal(work.drawn, pagedShadowRenderTiersDrawn(scene.tiers))
  assert.equal(work.poolBias, work.groups.tables.raster1)
  assert.deepEqual([work.atlas, work.atlasPasses, work.twoPass], [undefined, undefined, false])
  // A frame with no caster: the candidates alone, said empty, in the same objects.
  const none = encode({ ...scene, rowCount: 0 })
  assert.equal(none, first)
  assert.deepEqual([none.passes, none.empty, work.empty], [0, true, true])
})

test('a frame’s raster reads its lights to their count: the held list, never shortened, its entries past it let go, is read no further', () => {
  const { fake, res, raster, lights } = sunSet()
  const point = { kind: 'point' as const, firstId: 17, count: 6 }
  // As the frame's held list stands after a frame of three lights, then the frame's end let go of them.
  const held = [...lights, point, undefined] as unknown as PagedShadowBoundLight[]
  const encode = (lightCount: number) =>
    encodePagedShadowRender(
      raster.encoder,
      res,
      { device: fake.device, lights: held, lightCount },
      raster.scene,
    )!
  const both = encode(2)
  assert.deepEqual([both.passes, res.render!.work!.lights], [1, 2])
  const one = encode(1)
  assert.deepEqual([one.passes, res.render!.work!.lights], [1, 1], 'the sun alone')
})

// A world of thousands of placements of dense meshes packs hundreds of millions of pages (#1606):
// a list of each held 1.8 GB beside the cut's own.
test('the descent’s list of pages holds no more than the clusters the cut lists at most', () => {
  const candidates = 2 ** 20
  const flagsOf = (packedPages: number) => {
    const { fake, res, raster, lights } = sunSet()
    raster.scene.descent.info.caps = { nodes: 1024, candidates, visible: 1024 }
    encodePagedShadowRender(
      raster.encoder,
      res,
      { device: fake.device, lights, lightCount: lights.length },
      { ...raster.scene, packedPages },
    )
    return res.render!.work!.descent!.flags!.bytes
  }
  assert.ok(flagsOf(candidates / 4) < flagsOf(candidates), 'a small world holds its pages')
  assert.equal(flagsOf(64 * candidates), flagsOf(candidates), 'a large one the cut’s cap')
})
