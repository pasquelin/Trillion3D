// A grouped bin of the per-page dispatcher launches `dim`² groups a map; its maps, past one
// dimension's 65,535 groups, run along z in rows up y (`pagedShadowDispatchPerPageBin`). The shipped walk
// (`pagedShadowMapWalkOf`) runs over every thread of the dispatch: each map's page walk is visited once,
// a map of a single row as before the rows, and a thread past the bin's maps walks none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import {
  PAGED_SHADOW_PER_PAGE_DISPATCH_WGSL,
  PAGED_SHADOW_PER_PAGE_GROUP_XY,
} from '../../../lighting/shadows/pagedShadow/markingWgsl.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { uniformSlots } from '../../../session/memory/pools.ts'
import {
  PAGED_SHADOW_PER_PAGE_BIN_WORDS,
  pagedShadowDispatchPerPageBin,
  pagedShadowWritePerPageSlots,
} from './markingPass.ts'
import { PAGED_SHADOW_PER_PAGE_BIN_COUNT } from '../../../lighting/shadows/pagedShadow/bytes/passStateBytes.ts'

type Walk = { valid: boolean; handle: { id: number }; walkStart: number[] }

/** Bin `b`'s dispatch of `count` maps, as `[x, y, z]` groups. */
function grid(b: number, count: number) {
  let groups: number[] = []
  const pass = { dispatchWorkgroups: (...xyz: number[]) => (groups = xyz) }
  pagedShadowDispatchPerPageBin(pass as unknown as GPUComputePassEncoder, { offset: 0, count }, b)
  return groups
}

/** The walk of every thread of bin `b`'s dispatch of `count` maps, its first `xs` along x. */
function walks(b: number, count: number, xs: number) {
  const idStart = 5
  const slots = uniformSlots(
    fakeDevice().device.limits,
    PAGED_SHADOW_PER_PAGE_BIN_COUNT,
    PAGED_SHADOW_PER_PAGE_BIN_WORDS,
  )
  const bins = Array.from({ length: PAGED_SHADOW_PER_PAGE_BIN_COUNT }, () => ({ offset: 0, count: 0 }))
  bins[b] = { offset: idStart, count }
  const params = new Uint32Array(slots.bytes / 4)
  pagedShadowWritePerPageSlots(params, slots, [bins])
  const at = b * slots.strideWords
  const slot = params.subarray(at, at + PAGED_SHADOW_PER_PAGE_BIN_WORDS)
  const [idStartWord, idCount, gridWidth, threadPerId] = slot
  const { pagedShadowMapWalkOf } = shaderRun<{ pagedShadowMapWalkOf: (id: number[], n: number[]) => Walk }>(
    PAGED_SHADOW_PER_PAGE_DISPATCH_WGSL,
    ['pagedShadowMapWalkOf', 'flatIndex'],
    {
      pagedShadowPerPage: { idStart: idStartWord, idCount, gridWidth, threadPerId },
      pagedShadowPerPageIds: Array.from({ length: idStart + count }, (_, i) => i - idStart),
      pagedShadowHandleFromId: (id: number) => ({ id }),
      pagedShadowHandleInvalid: () => ({ id: -1 }),
      // Every map's projection: its mips from the finest, a local light's whole chain.
      pagedShadowProjectionData: new Proxy({}, { get: () => ({ finestMip: 0, lightKind: 1 }) }),
      PAGED_SHADOW_MIPS: 8,
    },
  )
  const n = grid(b, count),
    out: { id: number[]; walk: Walk }[] = []
  for (let z = 0; z < n[2]; z++)
    for (let y = 0; y < n[1] * PAGED_SHADOW_PER_PAGE_GROUP_XY; y++)
      for (let x = 0; x < xs; x++) out.push({ id: [x, y, z], walk: pagedShadowMapWalkOf([x, y, z], n) })
  return { out, gridWidth }
}

test('a grouped bin past 65,535 maps runs them in rows along z, no dimension past the limit', () => {
  for (const [b, dim] of [
    [0, 8],
    [1, 4],
    [2, 1],
  ]) {
    assert.deepEqual(grid(b, 300), [dim, dim, 300], 'one row: the dispatch of before')
    assert.deepEqual(grid(b, 65_535), [dim, dim, 65_535])
    assert.deepEqual(grid(b, 65_537), [dim, dim * 2, 65_535])
  }
})

test('a single row walks map z from its thread, as before the rows', () => {
  for (const b of [0, 1, 2]) {
    const { out } = walks(b, 3, grid(b, 3)[0] * PAGED_SHADOW_PER_PAGE_GROUP_XY)
    for (const { id, walk } of out) {
      assert.ok(walk.valid)
      assert.equal(walk.handle.id, id[2])
      assert.deepEqual(walk.walkStart, [id[0], id[1]])
    }
  }
})

test("past one row, every map's walk is visited once and a padding thread walks none", () => {
  const count = 65_537,
    { out, gridWidth } = walks(2, count, 1),
    seen = new Uint8Array(count * gridWidth)
  let padding = 0
  for (const { id, walk } of out) {
    if (!walk.valid) {
      padding++
      continue
    }
    assert.equal(walk.walkStart[0], id[0])
    const at = walk.handle.id * gridWidth + walk.walkStart[1]
    assert.equal(seen[at]++, 0, `map ${walk.handle.id} row ${walk.walkStart[1]} walked twice`)
  }
  assert.ok(
    seen.every((hit) => hit === 1),
    'every map walked over its whole side',
  )
  assert.equal(padding, (2 * 65_535 - count) * gridWidth)
})

test('the thread-per-id bin ranks its threads by flatIndex', () => {
  const b = 3
  for (const count of [100, 64 * 3 + 1]) {
    const n = grid(b, count),
      { out } = walks(b, count, n[0] * PAGED_SHADOW_PER_PAGE_GROUP_XY),
      seen = new Uint8Array(count)
    for (const { id, walk } of out) {
      const rank = id[0] + id[1] * n[0] * PAGED_SHADOW_PER_PAGE_GROUP_XY
      assert.equal(walk.valid, rank < count)
      if (walk.valid) {
        assert.equal(walk.handle.id, rank)
        seen[rank]++
      }
    }
    assert.ok(seen.every((hit) => hit === 1))
  }
})
