// The strands' marked depth, read from the shipped text: only a pixel the strands cover to the rule, whose first sample renders marked depth, writes its depth.
import test from 'node:test'
import assert from 'node:assert/strict'
import { unresolvedNames } from '../../gpu/core/wgslNames.fixture.ts'
import { HAIR_MARKED_DEPTH_WGSL } from './markedDepthWgsl.ts'
import { HAIR_FLAG } from './materialMath.ts'
import { hairFlagsOf } from './visibilityBlocks.ts'

test('a pixel writes the depth of its first sample only where the coverage and the sample flag allow', () => {
  assert.match(
    HAIR_MARKED_DEPTH_WGSL,
    /textureLoad\(coverage,pixel,0\)\.r<rule\.coverage\)\{discard;\}/,
  )
  assert.match(
    HAIR_MARKED_DEPTH_WGSL,
    new RegExp(`&${HAIR_FLAG.renderMarkedDepth}u\\)==0u\\)\\{discard;\\}`),
  )
  assert.match(HAIR_MARKED_DEPTH_WGSL, /return bitcast<f32>\(nodeData\[at\]\);/)
})

test('the program names everything it uses', () => {
  assert.deepEqual(unresolvedNames(HAIR_MARKED_DEPTH_WGSL), [])
})

test('the strands render marked depth through one flag bit, none of the others', () => {
  assert.equal(hairFlagsOf(false, false, false, true), HAIR_FLAG.renderMarkedDepth)
  assert.equal(hairFlagsOf(false, false, true, false), HAIR_FLAG.castContactShadow)
})
