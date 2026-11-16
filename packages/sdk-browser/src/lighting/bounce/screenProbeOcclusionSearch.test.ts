// The short-range occlusion's horizon search (`occlusionWgsl.ts`): the noise its slices and steps are drawn by, and the depth it
// measures every sample by.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { screenProbeSettings } from '../../../../sdk-core/src/bounce/screenProbeOptions.fixture.ts'
import type { ScreenProbeOptions } from '../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { spCommon } from './screen/commonWgsl.ts'
import { kernelShapeOf, occlusionSource } from '../../modules/bounce/screen/kernels.ts'
import { occlusionTrianglesProgram } from '../../modules/bounce/screen/occlusionTrianglesWgsl.ts'

/** The occlusion's kernel at the level `high` (the occlusion at half the image's size) over its texel (5, 7), which stands this image
 *  for the pixel (11, 14) of its cell — not twice the texel —, at the frame 3: where it drew its blue noise (the coordinates and the
 *  frame) and its interleaved gradient noise. */
function noiseDrawn(options: ScreenProbeOptions = {}) {
  const blue: number[][] = []
  const gradient: number[][] = []
  const shape = kernelShapeOf(screenProbeSettings({ screenProbes: 'high', ...options }))
  const { occlusion } = shaderRun<{ occlusion: (id: number[]) => void }>(
    occlusionSource(shape).code,
    ['occlusion'],
    {
      sp: {
        size: [64, 64, 32, 0],
        occlusion: [2, 3, 0.3, 1],
        frames: [3, 0, 0, 0],
        trace: [1, 0, 0, 0],
        projection: [1, 0, 0, 0],
      },
      occlusionOut: {},
      spOcclusionPixel: () => [11, 14],
      spSurfaceAt: () => ({ lit: true, P: [0, 0, 0], N: [0, 0, 1], z: 0.5 }),
      spDepthOf: () => 10,
      viewToEye: () => [0, 0, 1],
      worldAt: (at: number[]) => [at[0], -at[1]!, 0],
      blueNoiseVec2: (at: number[], frame: number) => (blue.push([...at, frame]), [0.5, 0.5]),
      spSliceArcs: () => ({ arcs: [0.25, 0.5], bent: [0, 0, 0.25], light: [0, 0, 0] }),
      // The stochastic hemisphere's rays, where the horizon search is off: none meets a surface.
      sceneFlags: {},
      textureLoad: () => [0, 0, 0, 0],
      screenTraceDepthThresholdScale: () => 1,
      spFixedWide: () => 1,
      spFixedRay: () => ({}),
      frameAround: () => [],
      outOfFrame: (d: number[]) => d,
      sampleCosineHemisphere: () => [0, 0, 1],
      interleavedGradientNoise: (at: number[]) => (gradient.push([...at]), 0.5),
      ssCast: () => ({ found: false, uncertain: false }),
      textureStore: () => {},
    },
  )
  occlusion([5, 7, 0])
  return { blue, gradient, rays: shape.occlusion.rays }
}

test('the search draws its slices and steps by the texel’s own noise, not the pixel’s it stands for, which moves every image', () => {
  // Read at the pixel, the mask was taken two pixels apart and at another of the cell's four each image: neither blue across the
  // texels nor in time. Mutant: the noise drawn at the pixel, (11, 14).
  assert.deepEqual(noiseDrawn().blue, [[5, 7, 3]], 'one draw, at the texel and the frame')
  // Without the horizon search, the hemisphere's rays and their steps: the texel's too.
  const { blue, gradient, rays } = noiseDrawn({ screenProbeOcclusionHorizonSearch: false })
  assert.ok(rays > 0, `rays cast: ${rays}`)
  const each = Array.from({ length: rays }, (_, n) => n)
  assert.deepEqual(
    blue,
    each.map((n) => [5, 7, 3 * rays + n]),
  )
  assert.deepEqual(
    gradient,
    each.map((n) => [5 * rays + n + 0.5, 7.5]),
  )
  // The rays through the scene's triangles: the texel's noise as well.
  const settings = screenProbeSettings({
    screenProbes: 'high',
    screenProbeShortRangeAOHardwareRayTracing: true,
  })
  const { occlusion, samples } = kernelShapeOf(settings)
  const triangles = occlusionTrianglesProgram(occlusion, samples, 4, 0.001)
  assert.match(triangles, /blueNoiseVec2\(id\.xy,sp\.frames\.x\*SP_RAYS\+n\)/)
  assert.doesNotMatch(triangles, /blueNoiseVec2\(pixel,/)
})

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
