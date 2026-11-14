// The short-range occlusion's horizon search (`occlusionWgsl.ts`): the depth it measures every sample by.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { spCommon } from './screen/commonWgsl.ts'

test('the depth the search measures each sample by computes the projection’s own measure alone, the other never', () => {
  // The horizon search asks it of every sample. Mutant: both measures computed and one selected — the one never read throws here.
  const depthOf = (perspective: boolean) => {
    const { spDepthOf } = shaderRun<{ spDepthOf: (p: number[]) => number }>(
      wgslModule(spCommon([4, 2])),
      ['spDepthOf'],
      {
        reflectionView: { slab: [1, 0, 0, 1] },
        slabPerspective: () => perspective,
        surfaceLinearDepth: () => {
          if (!perspective) throw new Error('the clip depth computed under an orthographic camera')
          return 7
        },
        viewEyeDistance: () => {
          if (perspective)
            throw new Error('the distance along the view computed under a perspective')
          return 3
        },
      },
    )
    return spDepthOf([0, 0, 0])
  }
  assert.deepEqual([depthOf(true), depthOf(false)], [7, 3])
})
