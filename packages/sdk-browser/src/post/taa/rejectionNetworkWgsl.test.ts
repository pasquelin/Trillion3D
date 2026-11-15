// The texels a lane of the shading rejection holds, by what the device grants a workgroup, and the
// workgroup's vote as its lanes run it together.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { inLockstep, LANES, PROGRAM } from './rejectionNetwork.fixture.ts'
import { laneRowsOf, rejectShadingLanes } from './rejectionNetworkWgsl.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'

test('a lane holds two texels where the device grants 512 invocations along x, else four', () => {
  assert.equal(
    laneRowsOf({ maxComputeInvocationsPerWorkgroup: 512, maxComputeWorkgroupSizeX: 512 }),
    2,
  )
  assert.equal(
    laneRowsOf({ maxComputeInvocationsPerWorkgroup: 256, maxComputeWorkgroupSizeX: 1024 }),
    4,
  )
  assert.equal(
    laneRowsOf({ maxComputeInvocationsPerWorkgroup: 1024, maxComputeWorkgroupSizeX: 256 }),
    4,
  )
})

test('the shading rejection of two texels a lane runs 512 invocations over columns of two, the guaranteed one 256 over four', () => {
  assert.equal(rejectShadingLanes(2), 512)
  assert.equal(rejectShadingLanes(4), 256)
  for (const rows of [2, 4] as const) {
    const text = wgslSource(rejectShadingShader('rgba8unorm', false, undefined, false, rows))
    assert.match(text, new RegExp(`@workgroup_size\\(${rejectShadingLanes(rows)}\\)`))
    assert.match(text, new RegExp(`alias Px=array<vec4f,${rows}>;`))
    assert.match(text, new RegExp(`alias Column=array<vec4f,${rows + 2}>;`))
  }
})

// A lane reads the vote by a uniform load, which waits for the workgroup as a barrier does: every
// lane's vote is cast before any lane reads it, so one lane's vote is every lane's answer.
test('the workgroup vote, its lanes run together, answers every lane alike: whether any lane holds it', () => {
  // None, the lane that clears the vote, one inside, the last.
  for (const holder of [undefined, LANES[0], LANES[137], LANES.at(-1)]) {
    const answers = inLockstep<{ anyThread: (x: boolean) => boolean }, boolean>(
      PROGRAM,
      ['anyThread'],
      {},
      (run, x, row) => run.anyThread(x === holder?.x && row === holder?.row),
    )
    assert.deepEqual(
      answers,
      LANES.map(() => holder !== undefined),
      `held by ${holder ? `the lane at (${holder.x}, ${holder.row})` : 'none'}`,
    )
  }
})
