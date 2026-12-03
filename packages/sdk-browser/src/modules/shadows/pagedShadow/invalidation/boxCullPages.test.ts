// The page tests of the shared cull (`boxCullWgsl.ts`) in the cache invalidation and the render
// cull, held to goldens of their every bit: the flag mask test, the overlap of a rect with valid
// pages, the allocated page rect, the clip-space radius of a sphere and the detail geometry, over
// seeded inputs with their edges and stand-in page tables. The goldens were taken when the shared
// tests were proved, case for case, the ones each module had of its own. Retaken when the maps
// became one kind: the handle draws no single-page flag, and names one of the maps the tables hold
// rects for (`boxCullTables.fixture.ts`); with the flag's draw kept, the kernels gave the goldens of
// before, bit for bit. Retaken when the coarse-page thresholds became two
// (static, dynamic clusters) and a non-cluster caster may join the coarse pages: the tables draw one
// threshold less, which moves every case after it, and `pagedShadowIsFineCaster` reads both.
import test from 'node:test'
import assert from 'node:assert/strict'
import { builtins } from '../../../../materials/texture/shaderRunBuiltins.fixture.ts'
import {
  type Draw,
  INVALIDATION,
  RENDER,
  handle,
  pageRect,
  run,
  tables,
  use,
} from './boxCullTables.fixture.ts'
import { bitsDigest, inputs } from '../../../../lighting/shadows/pagedShadow/bitsDigest.fixture.ts'

const CASES = 12000
/** The digests of the runs below (`bitsDigest`). */
const GOLDEN = {
  marks: '69b0bab5a35ba7df64034ab02d428cb11628478c4e7583d6539cab9742b0bbd4',
  pixels: 'e49803dd271dc586e2695a89b199c42735db19440e8c61a5bc567737e62ed6ea',
  pages: '198725573047f53a7628cd7487e6cb6fd3ebf9bbe9be3b07b0a3b6ef5f745891',
}
/** Case `k`'s draw, its tables in use. */
const at = (k: number) => {
  const d = inputs(k)
  return { d, t: use(tables(k, d)) }
}

type Run = Record<string, (...args: unknown[]) => unknown>
/** Every case from `first` on, what `is` answers to the arguments `argsOf` draws, as a digest
 *  (with what `argsOf` adds to it); about one case in two touches a page (a test that never hits
 *  proves nothing). */
function touches(
  is: Run,
  first: number,
  argsOf: (d: Draw, digest: ReturnType<typeof bitsDigest>) => unknown[],
  name = 'pagedShadowTouchesMappedPage',
) {
  let overlaps = 0
  const digest = bitsDigest()
  for (let k = 0; k < CASES; k++) {
    const result = is[name](...argsOf(at(first + k).d, digest))
    digest.add(result)
    overlaps += Number(result)
  }
  assert.ok(overlaps > CASES / 10 && overlaps < CASES * 0.9, `${overlaps}`)
  return digest.hex()
}

test("the flag mask test and the overlap of a page rect keep the invalidation's golden bits", () => {
  const names = [
    'pagedShadowTouchesMappedPage',
    'pagedShadowMarksMatch',
    'pagedShadowLevelHoldingRect',
    'floorLog2',
  ]
  const is = run(INVALIDATION, [...names, 'pagedShadowRectMarks'])
  const hex = touches(is, 0, (d, digest) => {
    const flags = d.int(0, 1) ? d.int(0, 2 ** 32 - 1) : d.pick([0, 1, 7, 8, 9, 15])
    const mask = d.pick([1, 2, 4, 6, 7, 9, 15, d.int(0, 255)])
    digest.add(is.pagedShadowMarksMatch(flags, mask))
    return [handle(d), d.int(0, 7), pageRect(d, 128), mask, d.bool()]
  })
  assert.equal(hex, GOLDEN.marks)
})

test("the overlap of a pixel rect with valid pages keeps the render cull's golden, receiver cover and all", () => {
  const names = ['pagedShadowTouchesMappedPage', 'pagedShadowMaskRectHits', 'pagedShadowBitRun']
  const shared = ['pagedShadowMarksMatch', 'pagedShadowLevelHoldingRect', 'floorLog2']
  const is = run(RENDER, [
    ...names,
    'pagedShadowTouchesMappedPixels',
    ...shared,
    'pagedShadowRectMarks',
  ])
  const hex = touches(
    is,
    10 ** 5,
    (d) => [handle(d), d.int(0, 7), pageRect(d, 16383), d.int(0, 15), d.bool(), d.bool()],
    'pagedShadowTouchesMappedPixels',
  )
  assert.equal(hex, GOLDEN.pixels)
})

test('the allocated rect, the radius and the detail geometry keep their golden bits, the detail the same in both modules', () => {
  const names = ['pagedShadowMappedRectPages', 'pagedShadowClipRadius', 'pagedShadowIsFineCaster']
  const is = run(INVALIDATION, names),
    render = run(RENDER, ['pagedShadowIsFineCaster'])
  // Both read the one fine-caster test, the object's whole footprint handed to it: the invalidation
  // the box's, the render cull the object's ball (never a cluster's).
  assert.ok(INVALIDATION.includes('pagedShadowIsFineCaster(staleStatic,pixelRadius)'))
  assert.ok(
    RENDER.includes(
      'pagedShadowIsFineCaster(staticLayer,pagedShadowClipRadius(isOrtho,cand.inst.w,objectCentre,viewToClip)',
    ),
  )
  const digest = bitsDigest()
  for (let k = 0; k < CASES; k++) {
    const { d, t } = at(2 * 10 ** 5 + k)
    const pixels = pageRect(d, 16383).map((x) => (x === 0xffffffff ? d.int(0, 99) : x)),
      map = [handle(d), d.int(0, 7)]
    digest.add(is.pagedShadowMappedRectPages(pixels, ...map))
    // The invalidation hands the shared estimate its instance's radius and shifted centre (none
    // for a sun's orthographic view, which reads none).
    const inst = { boxExtent: d.vec(3), boxCentre: d.vec(3) }
    const [scale, toShifted, viewToClip, ortho] = [d.vec(3), d.mat(), d.mat(), d.bool()]
    const radius = builtins.length(builtins.$b('*', inst.boxExtent, scale))
    const centre = builtins.$b('*', toShifted, [...inst.boxCentre, 1]) as number[]
    const shifted = ortho ? [0, 0, 0] : centre.slice(0, 3)
    digest.add(is.pagedShadowClipRadius(ortho, radius, shifted, viewToClip))
    // A radius now and then on a threshold.
    const r = d.int(0, 3) ? d.f() : d.pick(Object.values(t.pagedShadow)),
      cached = d.bool()
    const detail = is.pagedShadowIsFineCaster(cached, r)
    digest.add(detail)
    assert.equal(render.pagedShadowIsFineCaster(cached, r), detail, `case ${k}`)
  }
  assert.equal(digest.hex(), GOLDEN.pages)
})

test('with the casters left out of the coarse pages, no caster is fine, whatever its footprint, in both modules', () => {
  const isFine = (source: string, includeInCoarsePages: number) =>
    run(source, ['pagedShadowIsFineCaster'], {
      pagedShadow: { detailPixelsStatic: 1, detailPixelsDynamicClusters: 4, includeInCoarsePages },
    }).pagedShadowIsFineCaster
  for (const source of [INVALIDATION, RENDER]) {
    const [on, off] = [isFine(source, 1), isFine(source, 0)]
    // A tiny caster is fine in either layer with the casters left to the thresholds, in none without.
    for (const cached of [true, false]) {
      assert.equal(on(cached, 0.25), true)
      assert.equal(off(cached, 0.25), false)
      assert.equal(on(cached, 100), false)
      assert.equal(off(cached, 100), false)
    }
  }
})

test('the level offset of a span is its exact base-2 logarithm, as the device log2 rounded it', () => {
  // `pagedShadowLevelHoldingRect` once truncated `log2(f32(spanTexels))`, now takes `floorLog2`: the same
  // integer for every span an f32 holds exactly, the shipped 2 among them, in the log2 the runs
  // above emulate.
  for (let span = 1; span <= 2 ** 24; span++)
    if (Math.trunc(Math.log2(Math.fround(span))) !== 31 - Math.clz32(span)) assert.fail(`${span}`)
  assert.ok(INVALIDATION.includes('let mipOffset=i32(floorLog2(u32(spanTexels)))-1;'))
})
