// The hit shading's view of a closure past the first (`litSideOf`) follows the side's grids: the
// traced reflections module's stop gives them back (`ClosureSide.releaseGrids`) and the start makes
// them again, the hit shading then lighting the new grids, never the retired ones.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { closureSidesRig } from '../../../lighting/reflections/closureSides.fixture.ts'
import { litSideOf } from './traceEncode.ts'

installGpuGlobals()

test("a closure side's hit shading lights the grids made after a stop and a start, never the retired ones", () => {
  const { side } = closureSidesRig()
  const inputs = { closureNormals: [{} as GPUTextureView] }
  const before = litSideOf(side, inputs)
  assert.equal(before.grids, side.grids)
  assert.equal(litSideOf(side, inputs), before, 'kept while the grids stay')
  side.releaseGrids(() => {})
  const after = litSideOf(side, inputs)
  assert.notEqual(after.grids, before.grids, 'the retired grids no longer lit')
  assert.equal(after.grids, side.grids, 'the grids made again')
})
