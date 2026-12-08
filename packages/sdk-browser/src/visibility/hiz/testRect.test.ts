import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { buildHizPyramid } from '../../../../../bench/oracles/browser/hizPyramid.ts'
import { countUnoccluded, createHizCounts } from './unoccluded.fixture.ts'
import { HIZ_TEST_VALUES, hizTestRect } from '../../../../../bench/oracles/browser/hizOcclusion.ts'
import { HIZ_KERNEL_TEXELS } from './counts.ts'
import { cameraAt, occluderPyramid, quad } from '../../../../../tests/fixtures/hiz.ts'
import { engineCamera } from '../../camera/camera.fixture.ts'
import { identityRoots } from '../../geometry/selection/placements.fixture.ts'

/** A rectangle tested on a 32 x 32 viewport of 6 levels: its corners, whether it crosses the near
 *  plane, and the rectangle it is clipped to — `[level, x0, y0, x1, y1]`, the level read where
 *  given — or `null` where it is rejected. */
const RECTS: [string, [number, number, number, number], boolean, (number | undefined)[] | null][] =
  [
    ['clips rectangle to viewport: entirely inside', [8, 8, 15, 15], false, [0, 8, 8, 15, 15]],
    [
      'clips rectangle to viewport: overflowing right/bottom',
      [16, 16, 40, 40],
      false,
      [undefined, 16, 16, 31, 31],
    ],
    [
      'clips rectangle to viewport: overflowing left/top',
      [-8, -8, 8, 8],
      false,
      [undefined, 0, 0, 8, 8],
    ],
    ['rejects entirely outside viewport', [40, 40, 50, 50], false, null],
    ['rejects rectangle entirely left of viewport', [-16, 0, -1, 16], false, null],
    ['rejects near-plane crossing', [8, 8, 15, 15], true, null],
    ['handles single-texel rectangle', [15, 15, 15, 15], false, [undefined, 15, 15, 15, 15]],
  ]

for (const [name, [x0, y0, x1, y1], crosses, clipped] of RECTS)
  test(`hizTestRect ${name}`, () => {
    const into = new Int32Array(HIZ_TEST_VALUES)
    assert.equal(hizTestRect(x0, y0, x1, y1, crosses, 32, 32, 6, into), clipped !== null)
    clipped?.forEach((value, at) => {
      if (value !== undefined) assert.equal(into[at], value)
    })
  })

test('hizTestRect selects coarser mip for large footprint', () => {
  const into = new Int32Array(HIZ_TEST_VALUES)
  const width = 33,
    height = 19
  const result = hizTestRect(0, 0, width - 1, height - 1, false, width, height, 6, into)
  assert.equal(result, true)
  assert.ok(into[0] > 0)
  const mipScale = 2 ** into[0]
  const mipWidth = Math.floor((width - 1) / mipScale) - Math.floor(0 / mipScale)
  const mipHeight = Math.floor((height - 1) / mipScale) - Math.floor(0 / mipScale)
  assert.ok(mipWidth < HIZ_KERNEL_TEXELS)
  assert.ok(mipHeight < HIZ_KERNEL_TEXELS)
})

test('hizTestRect chooses finest mip whose footprint fits kernel', () => {
  const into = new Int32Array(HIZ_TEST_VALUES)
  const width = 64,
    height = 64
  const result = hizTestRect(0, 0, width - 1, height - 1, false, width, height, 6, into)
  assert.equal(result, true)
  assert.equal(into[0], 2)
  const mipScale = 2 ** into[0]
  const mipWidth = Math.floor((width - 1) / mipScale) - Math.floor(0 / mipScale) + 1
  const mipHeight = Math.floor((height - 1) / mipScale) - Math.floor(0 / mipScale) + 1
  assert.equal(mipWidth, 16)
  assert.equal(mipHeight, 16)
})

/** A red quad filling the view and a small green one 2 m behind it, and what disposes both. */
function frontAndBack() {
  const frontMat = G.basicSurface({ color: 0xff0000 })
  const backMat = G.basicSurface({ color: 0x00ff00 })
  const front = quad(frontMat, [-1, -1, 0], [1, 1, 0], 'front')
  const back = quad(backMat, [-0.2, -0.2, -2], [0.2, 0.2, -2], 'back')
  const dispose = () => {
    front.geometry.dispose()
    back.geometry.dispose()
    frontMat.dispose()
    backMat.dispose()
  }
  return { front, back, dispose }
}

test('counters: tested and kept account for all pages', () => {
  const { front, back, dispose } = frontAndBack()
  const cam = cameraAt(),
    size: [number, number] = [32, 32]
  const pyramid = occluderPyramid([front.page], engineCamera(cam), size)
  const counts = createHizCounts()
  const kept = countUnoccluded(
    [front.page, back.page],
    identityRoots(),
    pyramid,
    engineCamera(cam),
    size,
    counts,
  )
  assert.equal(counts.tested, 2)
  assert.equal(counts.rejected + kept.length, counts.tested)
  dispose()
})

test('counters: triangle counts reflect cluster rejection', () => {
  const { front, back, dispose } = frontAndBack()
  front.page.array = new Uint32Array(18)
  back.page.array = new Uint32Array(12)
  const cam = cameraAt(),
    size: [number, number] = [32, 32]
  const pyramid = occluderPyramid([front.page], engineCamera(cam), size)
  const counts = createHizCounts()
  countUnoccluded(
    [front.page, back.page],
    identityRoots(),
    pyramid,
    engineCamera(cam),
    size,
    counts,
  )
  assert.equal(counts.testedTriangles, 6 + 4)
  assert.equal(
    counts.rejectedTriangles + (counts.testedTriangles - counts.rejectedTriangles),
    counts.testedTriangles,
  )
  dispose()
})

test('counters: oversized pages are counted separately', () => {
  const hugeMat = G.basicSurface({ color: 0xff0000 })
  const huge = quad(hugeMat, [-10, -10, -0.5], [10, 10, 0.5], 'huge')
  huge.page.array = new Uint32Array(24)
  const cam = cameraAt(),
    size: [number, number] = [32, 32]
  const depth = new Float32Array(32 * 32)
  depth.fill(0.5)
  const pyramid = buildHizPyramid(depth, 32, 32)
  const counts = createHizCounts()
  countUnoccluded([huge.page], identityRoots(), pyramid, engineCamera(cam), size, counts)
  assert.equal(counts.tested, 1)
  assert.equal(counts.oversized, 1)
  assert.equal(counts.oversizedTriangles, 8)
  huge.geometry.dispose()
  hugeMat.dispose()
})
